"""PostgreSQL, Supabase Storage and Vercel Blob acquisition, read-only."""
import json
import re
import subprocess
import time
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlsplit
from urllib.request import HTTPRedirectHandler, Request, build_opener

from common import DOMAIN, MAIN, digest, encode, require, secret, Problem


class NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def request(url, headers, data=None):
    # Keep credentials scoped to the exact supplied HTTPS origin on every retry.
    for attempt in range(4):
        try:
            req = Request(url, headers=headers, data=data)
            with build_opener(NoRedirects()).open(req, timeout=120) as response:
                return response.read(), response.headers
        except (HTTPError, URLError) as exc:
            status = getattr(exc, 'code', None)
            if attempt == 3 or (status is not None and status not in (408, 429, 500, 502, 503, 504)):
                raise Problem(f'HTTPS request failed (status {status or "network"})') from None
            time.sleep(2 ** attempt)


def db_snapshot(conn, variant):
    mapping = MAIN if variant == 'prisma' else {k: k for k in DOMAIN}
    snap = {'mode': variant, 'tables': {}, 'catalog': {}}
    with conn.transaction(), conn.cursor() as cur:
        cur.execute('SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY')
        cur.execute("SET LOCAL TIME ZONE 'UTC'")
        cur.execute('SET LOCAL row_security=off')
        cur.execute('SELECT current_database(),transaction_timestamp()::text,txid_current_snapshot()::text')
        snap['database'], snap['as_of'], snap['pg_snapshot'] = cur.fetchone()
        require(snap['database'] == secret('MATCHA_SOURCE_DATABASE'), 'source database name differs from configured identity')
        # Identifiers below are static; row_to_json retains timestamps and JSON from PostgreSQL.
        def rows(sql, args=()):
            cur.execute(sql, args)
            return [r[0] for r in cur]
        snap['catalog']['columns'] = rows("SELECT to_jsonb(c) FROM information_schema.columns c WHERE table_schema IN ('public','auth','storage') ORDER BY table_schema,table_name,ordinal_position")
        snap['catalog']['constraints'] = rows("SELECT jsonb_build_object('table',conrelid::regclass::text,'name',conname,'definition',pg_get_constraintdef(oid)) FROM pg_constraint WHERE connamespace='public'::regnamespace")
        snap['catalog']['indexes'] = rows("SELECT to_jsonb(p) FROM pg_indexes p WHERE schemaname='public'")
        snap['catalog']['policies'] = rows("SELECT to_jsonb(p) FROM pg_policies p WHERE schemaname='public'")
        snap['catalog']['triggers'] = rows("SELECT jsonb_build_object('table',tgrelid::regclass::text,'definition',pg_get_triggerdef(t.oid)) FROM pg_trigger t JOIN pg_class c ON c.oid=t.tgrelid WHERE c.relnamespace='public'::regnamespace AND NOT tgisinternal")
        snap['catalog']['functions'] = rows("SELECT jsonb_build_object('name',p.proname,'definition',pg_get_functiondef(p.oid)) FROM pg_proc p WHERE p.pronamespace='public'::regnamespace AND p.prokind IN ('f','p') AND NOT EXISTS (SELECT 1 FROM pg_depend d WHERE d.classid='pg_proc'::regclass AND d.objid=p.oid AND d.deptype='e')")
        snap['catalog']['tables'] = rows("SELECT jsonb_build_object('name',relname,'rls',relrowsecurity) FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind IN ('r','p')")
        extra = {t['name'] for t in snap['catalog']['tables']} - set(mapping.values()) - {'_prisma_migrations', 'spatial_ref_sys'}
        require(not extra, 'unmapped public tables found; review source catalog before migration')
        for dest, src in mapping.items():
            with conn.cursor(name='matcha_snapshot_' + dest) as stream:
                stream.execute(f'SELECT row_to_json(t) FROM public."{src}" t ORDER BY id')
                snap['tables'][dest] = [row[0] for row in stream]
        if variant == 'supabase':
            snap['auth'] = rows('SELECT row_to_json(t) FROM auth.users t ORDER BY id')
            snap['identities'] = rows('SELECT row_to_json(t) FROM auth.identities t ORDER BY id')
            snap['factors'] = rows('SELECT row_to_json(t) FROM auth.mfa_factors t ORDER BY id')
            snap['buckets'] = rows('SELECT row_to_json(t) FROM storage.buckets t ORDER BY id')
            snap['storage'] = rows('SELECT row_to_json(t) FROM storage.objects t ORDER BY bucket_id,name')
    return snap


def blob_inventory():
    host = secret('MATCHA_BLOB_HOST').lower()
    require(re.fullmatch(r'[a-z0-9-]+\.(?:public|private)\.blob\.vercel-storage\.com', host), 'invalid pinned Blob store hostname')
    secret('MATCHA_BLOB_TOKEN')
    helper = Path(__file__).with_name('blob-inventory.mjs')
    run = subprocess.run(['node', helper], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)
    require(run.returncode == 0, 'Vercel Blob SDK listing failed')
    result = []
    for line in run.stdout.splitlines():
        obj = json.loads(line)
        url = urlsplit(obj['url'])
        require(url.scheme == 'https' and url.netloc == host and not url.query and not url.fragment, 'Blob inventory includes a different store')
        result.append({'identity': obj['url'], 'url': obj['url'], 'size': obj['size'],
                       'version': obj.get('etag') or obj['uploadedAt'], 'etag': obj.get('etag'), 'public': '.public.' in host, 'provider': 'blob'})
    return sorted(result, key=lambda r: r['identity'])


def inventory(snap, with_blob):
    result = []
    if snap['mode'] == 'supabase':
        origin = secret('MATCHA_SUPABASE_ORIGIN').rstrip('/')
        require(re.fullmatch(r'https://[a-z0-9-]+\.supabase\.co', origin), 'invalid pinned Supabase storage origin')
        buckets = {r['id']: r for r in snap['buckets']}
        for r in snap['storage']:
            storage_path = quote(r['bucket_id'], safe='') + '/' + quote(r['name'], safe='/')
            meta = r.get('metadata') or {}
            result.append({'identity': origin + '/storage/v1/object/public/' + storage_path,
                           'url': origin + '/storage/v1/object/authenticated/' + storage_path,
                           'size': int(meta['size']), 'version': r.get('version') or r['updated_at'],
                           'type': meta.get('mimetype'), 'etag': meta.get('eTag'), 'public': buckets[r['bucket_id']]['public'],
                           'provider': 'supabase'})
    if with_blob:
        result.extend(blob_inventory())
    return sorted(result, key=lambda r: r['identity'])


def fetch_object(obj):
    if obj['provider'] == 'supabase':
        token = secret('MATCHA_SUPABASE_STORAGE_KEY')
        headers = {'apikey': token, 'Authorization': 'Bearer ' + token}
    else:
        headers = {} if obj['public'] else {'Authorization': 'Bearer ' + secret('MATCHA_BLOB_TOKEN')}
    data, response = request(obj['url'], headers)
    mime = response['Content-Type']
    require(len(data) == obj['size'] and mime, 'source bytes or Content-Type disagree with inventory')
    if obj.get('etag') and response['ETag']:
        require(obj['etag'].strip('"') == response['ETag'].strip('"'), 'source object version changed between listing and retrieval')
    if obj.get('type'):
        require(mime.split(';')[0].lower() == obj['type'].split(';')[0].lower(), 'source object MIME mismatch')
    return data, mime


def export(vault, variant, with_blob):
    import psycopg
    from psycopg.conninfo import conninfo_to_dict
    dsn = secret('MATCHA_SOURCE_DSN')
    expected_host = secret('MATCHA_SOURCE_HOST')
    require(conninfo_to_dict(dsn).get('host') == expected_host, 'source host differs from pinned identity')
    require(not (vault.path / 'manifest.enc').exists(), 'snapshot already completed; use a fresh directory')
    with psycopg.connect(dsn, autocommit=True, sslmode='verify-full',
                         options='-c default_transaction_read_only=on') as conn:
        snap = db_snapshot(conn, variant)
        objects = inventory(snap, with_blob)
        manifest = []
        for index, obj in enumerate(objects):
            data, mime = fetch_object(obj)
            name = digest(obj['identity'].encode()) + '.enc'
            vault.write(name, data)
            require(digest(vault.read(name)) == digest(data), 'encrypted object backup failed verification')
            manifest.append({**obj, 'file': name, 'mime': mime, 'sha': digest(data)})
            if (index + 1) % 100 == 0:
                print(f'backed up {index + 1} objects', flush=True)
        # Detect source writes across the non-transactional DB / object storage boundary.
        after = db_snapshot(conn, variant)
        for section in ('tables', 'auth', 'identities', 'factors', 'storage', 'buckets'):
            require(snap.get(section) == after.get(section), f'{section} changed during backup; take a fresh snapshot')
        require(objects == inventory(after, with_blob), 'storage inventory changed during backup')
    snap.update({'host': expected_host, 'objects': manifest, 'blob_inventory': with_blob, 'format': 1})
    if with_blob:
        snap['blob_host'] = secret('MATCHA_BLOB_HOST').lower()
    vault.write_json('manifest.enc', snap)
    require(encode(vault.read_json('manifest.enc')) == encode(snap), 'encrypted manifest read-back failed')
    return {'source': variant, 'tables': {t: len(r) for t, r in snap['tables'].items()}, 'objects': len(manifest)}
