"""Plan every target value and record intentionally retired credentials and tokens."""
import re
from datetime import datetime, timedelta, timezone
from urllib.parse import unquote, urlsplit

from common import DOMAIN, digest, encode, require, utc


def source_column(column, mode):
    if mode == 'supabase':
        return column
    parts = column.split('_')
    return parts[0] + ''.join(p.capitalize() for p in parts[1:])


def image_extension(data, mime):
    signatures = {
        'image/png': ('png', data.startswith(b'\x89PNG\r\n\x1a\n')),
        'image/jpeg': ('jpg', data.startswith(b'\xff\xd8\xff')),
        'image/webp': ('webp', data[:4] == b'RIFF' and data[8:12] == b'WEBP'),
        'image/gif': ('gif', data.startswith((b'GIF87a', b'GIF89a'))),
    }
    box_size = int.from_bytes(data[:4], 'big')
    if data[4:8] == b'ftyp' and 16 <= box_size <= len(data):
        brands = {data[8:12], *(data[n:n+4] for n in range(16, box_size, 4))}
        for name, accepted in [('avif', {b'avif', b'avis'}), ('heic', {b'heic', b'heix', b'hevc', b'hevx'}),
                               ('heif', {b'mif1', b'msf1', b'heic', b'heix'})]:
            signatures['image/' + name] = (name, bool(brands & accepted))
    ext, valid = signatures.get(mime.split(';')[0].strip().lower(), (None, False))
    require(valid, 'linked media failed raster signature or original MIME validation')
    return ext


def reference(url):
    parts = urlsplit(url)
    require(parts.scheme == 'https' and not parts.username and not parts.password and not parts.fragment and not parts.query,
            'unmapped or signed image URL requires review')
    return parts.netloc.lower(), unquote(parts.path, errors='strict')


def plan(snap, vault):
    require(snap['format'] == 1 and snap['mode'] in ('prisma','supabase'), 'unsupported source snapshot')
    mode = snap['mode']
    result = {}
    users = snap['tables']['users']
    media_refs = {r['url'] for r in snap['tables']['images'] if r['url']}
    media_refs.update(icon for r in users if (icon := r[source_column('icon_url', mode)]))
    lookup = {reference(url) for url in media_refs}
    url_map, copies = {}, {}
    for obj in snap['objects']:
        identity = obj['identity']
        obj_id = digest(identity.encode())
        require(obj['file'] == obj_id + '.enc', 'invalid protected object filename')
        data = vault.read(obj['file'])
        require(len(data) == obj['size'] and digest(data) == obj['sha'], 'object backup does not match the authenticated inventory')
        ref = reference(identity)
        if ref in lookup:
            require(obj['public'], 'private object is referenced as public media; review access')
            ext = image_extension(data, obj['mime'])
            key = 'imported/' + obj_id + '.' + ext
            require(ref not in url_map, 'ambiguous media mapping')
            url_map[ref] = '/media/' + key
        else:
            key = 'archive/' + obj_id
        require(key not in copies, 'duplicate object in inventory')
        copies[key] = obj
    require(lookup == set(url_map), 'referenced source object missing from full store inventory')
    for table, fields in DOMAIN.items():
        dest = []
        cols = fields.split()
        source = [source_column(c, mode) for c in cols]
        known = set(source)
        if table == 'users':
            known.update(source_column(c, mode) for c in ('reset_token','reset_token_expiry','password'))
        for original in snap['tables'][table]:
            require(set(source) <= original.keys() <= known, f'{table} has missing or unmapped columns')
            row = {k: original[s] for k,s in zip(cols,source)}
            for k in cols:
                if k.endswith('_at'):
                    row[k] = utc(row[k], mode == 'prisma').isoformat(timespec='microseconds').replace('+00:00','Z')
                if k in ('url','icon_url') and row[k]:
                    row[k] = url_map[reference(row[k])]
            if table == 'shops':
                row['name_search'] = row['name'].lower()
                row.update(prefecture=None, municipality=None, geoapify_id=None)
            if table == 'posts':
                row['title_search'] = row['title'].lower()
                # NULL keeps the legacy ratings active until the post is edited.
                row.update(bitterness_rating=None, richness_rating=None, sweetness_rating=None)
            if table == 'titles':
                condition = row['condition']
                rule = row['type']
                threshold = {'POST_COUNT': 'minPosts', 'TASTE_BITTER': 'minTotal',
                             'TASTE_RICH': 'minTotal', 'TASTE_SWEET': 'minTotal'}.get(rule)
                if threshold:
                    require(condition is not None, 'null award rule requires review')
                    if isinstance(condition, dict) and threshold in condition:
                        require(type(condition[threshold]) in (int, float),
                                'non-numeric award threshold requires review before migration')
                row['condition'] = encode(condition).decode()
            dest.append(row)
        result[table] = dest
    owns = {(r['user_id'], r['title_id']) for r in result['user_titles']}
    require(all(not u['active_title_id'] or (u['id'],u['active_title_id']) in owns for u in result['users']),
            'equipped title missing from source ownership records')
    source_users = {u['id']: u for u in users}
    auth_rows = snap.get('auth', []) if mode == 'supabase' else users
    require(len(source_users) == len(auth_rows) == len(users) and source_users.keys() == {a['id'] for a in auth_rows},
            'authentication IDs and application profile IDs differ')
    if mode == 'supabase':
        require(not snap.get('factors') and all(i['provider'] == 'email' for i in snap['identities']), 'MFA or non-password identities need manual migration')
    result['auth_user'], result['auth_account'] = [], []
    profile_by_id = {u['id']: u for u in result['users']}
    reset_required = 0
    divergent_emails = 0
    seen_emails = set()
    epoch = datetime(1970,1,1,tzinfo=timezone.utc)
    for a in auth_rows:
        u = profile_by_id[a['id']]
        email = a['email'].lower()
        require(email and email == email.strip() and email not in seen_emails,
                'duplicate email or mismatched auth identity')
        seen_emails.add(email)
        divergent_emails += int(email != u['email'].lower())
        verified = 0  # CredentialsProvider did not verify email ownership.
        if mode == 'supabase':
            require(a.get('email_confirmed_at') and not any(a.get(k) for k in ('deleted_at','banned_until','is_sso_user','is_anonymous','phone','is_super_admin','email_change')),
                    'restricted or pending auth identity needs reviewed mapping')
            require(a.get('raw_app_meta_data', {}).get('provider') in (None,'email'), 'unsupported auth provider')
            verified = 1
        password = a.get('encrypted_password' if mode == 'supabase' else 'password')
        if not isinstance(password,str) or not re.fullmatch(r'\$2[aby]\$(?:0[4-9]|1[0-2])\$[./A-Za-z0-9]{53}',password):
            password = None
            reset_required += 1
        dates = {k: (utc(a.get(k, u[k]), mode == 'prisma') - epoch) // timedelta(milliseconds=1)
                 for k in ('created_at','updated_at')}
        result['auth_user'].append({'id':u['id'], 'email':email, 'email_verified':verified, 'name':u['name'] or '',
                                    'image':u['icon_url'], **dates})
        result['auth_account'].append({'id':u['id'],'user_id':u['id'],'account_id':u['id'],'provider_id':'credential',
                                      'password':password, 'access_token':None, 'refresh_token':None,'id_token':None,
                                      'access_token_expires_at':None, 'refresh_token_expires_at':None,'scope':None, **dates})
    stats = {'credential_hashes_compatible': len(auth_rows)-reset_required, 'password_reset_required': reset_required, 'profile_auth_email_differences': divergent_emails,
             'auth_sessions': 'SKIP', 'retired_reset_tokens':sum(bool(u.get(source_column('reset_token',mode))) for u in users),
             'object_count':len(copies),'referenced_objects':len(lookup), 'archived_unreferenced':len(copies)-len(lookup)}
    return result, copies, stats
