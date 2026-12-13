"""Local rehearsal and fixed-identity staging and production D1/R2 adapters."""
import json
import os
import re
import sqlite3
from pathlib import Path

from common import ROOT, Problem, digest, encode, private_dir, require, secret
from source import request

DB_NAME = 'matcha-log-staging'
BUCKET = 'matcha-log-media-staging'


class SQLite:
    def __init__(self, filename=':memory:'):
        self.db = sqlite3.connect(filename, isolation_level=None)
        self.db.row_factory = sqlite3.Row
        self.db.execute('PRAGMA foreign_keys=ON')
        self.db.execute('PRAGMA secure_delete=ON')

    def install(self, migrations=None):
        if migrations is None:
            migrations = sorted((ROOT/'migrations').glob('*.sql'))
        for path in migrations:
            self.db.executescript(path.read_text())

    def query(self, sql, params=()):
        return [dict(r) for r in self.db.execute(sql, params)]


class Local(SQLite):
    def __init__(self, path, initialize):
        self.path = private_dir(path, initialize)
        self.identifier = 'local:' + str(self.path)
        filename = self.path / 'stage.sqlite'
        fresh = not filename.exists()
        if fresh:
            require(initialize and not any(self.path.iterdir()), 'new rehearsal target must be an empty, dedicated directory')
        super().__init__(filename)
        if fresh:
            self.install()
        self.object_dir = self.path / 'objects'
        if fresh:
            self.object_dir.mkdir(mode=0o700)

    def keys(self):
        return {f.read_text() for f in self.object_dir.glob('*.key')}

    def get(self, key):
        base = self.object_dir / digest(key.encode())
        if not base.with_suffix('.key').exists():
            return None
        return base.read_bytes(), base.with_suffix('.type').read_text()

    def put(self, key, data, mime):
        base = self.object_dir / digest(key.encode())
        base.write_bytes(data)
        base.with_suffix('.type').write_text(mime)
        base.with_suffix('.key').write_text(key)


class Remote:
    bucket = BUCKET
    db_name = DB_NAME
    environment = 'staging'

    def __init__(self):
        account = os.environ.get('MATCHA_STAGING_ACCOUNT_ID') or secret('MATCHA_CF_ACCOUNT_ID')
        database = secret('MATCHA_STAGING_D1_ID')
        token = os.environ.get('MATCHA_STAGING_D1_TOKEN') or secret('CLOUDFLARE_API_TOKEN')
        self.connect_database(account,database,token)
        self.connect_store(account,secret('MATCHA_STAGING_R2_ACCESS_KEY_ID'),secret('MATCHA_STAGING_R2_SECRET_ACCESS_KEY'))

    def connect_database(self, account, database, token):
        require(re.fullmatch(r'[a-f0-9]{32}',account) and re.fullmatch(
            r'[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}',database), 'invalid target account or database ID')
        self.account_url=f'https://api.cloudflare.com/client/v4/accounts/{account}'
        self.url=f'{self.account_url}/d1/database/{database}'
        self.headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'}
        info=self.api(self.url)
        require(info.get('name')==self.db_name and info.get('uuid')==database,'D1 target identity check failed')
        self.identifier=f'{self.environment}:{account}:{database}:{self.bucket}'

    def connect_store(self, account, key, credential):
        import boto3
        from botocore.config import Config
        self.store=boto3.client('s3', endpoint_url=f'https://{account}.r2.cloudflarestorage.com',
                                region_name='auto', aws_access_key_id=key, aws_secret_access_key=credential,
                                config=Config(retries={'mode':'standard','max_attempts':4}))
        self.store.head_bucket(Bucket=self.bucket)

    def api(self, url, body=None, *, bearer=None):
        headers=self.headers if bearer is None else {**self.headers, 'Authorization':'Bearer '+bearer}
        data,_=request(url,headers,None if body is None else encode(body))
        reply=json.loads(data)
        require(reply.get('success'),'Cloudflare API rejected the request')
        return reply['result']

    def query(self, sql, params=()):
        result = self.api(self.url + '/query', {'sql':sql, 'params':list(params)})
        require(len(result) == 1 and result[0]['success'], 'D1 query failed')
        return result[0]['results']

    def keys(self):
        pages = self.store.get_paginator('list_objects_v2').paginate(Bucket=self.bucket)
        return {o['Key'] for p in pages for o in p.get('Contents',[])}

    def get(self, key):
        from botocore.exceptions import ClientError
        try:
            obj = self.store.get_object(Bucket=self.bucket, Key=key)
        except ClientError as e:
            if e.response['Error']['Code'] in ('NoSuchKey','404','NotFound'):
                return None
            raise
        with obj['Body'] as body:
            return body.read(), obj['ContentType']

    def put(self, key, data, mime):
        from botocore.exceptions import ClientError
        try:
            self.store.put_object(Bucket=self.bucket, Key=key, Body=data, ContentType=mime,
                                  CacheControl='private, no-store' if key.startswith('archive/') else 'public, max-age=31536000, immutable',
                                  IfNoneMatch='*')
        except ClientError as exc:
            # A previous upload can succeed even if the client lost the response.
            if exc.response['Error']['Code'] not in ('PreconditionFailed','412'):
                raise


class ProductionRemote(Remote):
    db_name = 'matcha-log-production'
    bucket = 'matcha-log-media-production'
    environment = 'production'
    database_id = 'c680d197-55f7-4b60-a178-016f9498362b'

    def __init__(self):
        account=secret('MATCHA_PRODUCTION_ACCOUNT_ID')
        database=secret('MATCHA_PRODUCTION_D1_ID')
        token=secret('MATCHA_PRODUCTION_D1_TOKEN')
        require(database == self.database_id, 'production D1 UUID differs from its provisioned identity')
        self.connect_database(account,database,token)
        worker = self.api(f'{self.account_url}/workers/scripts/{self.db_name}/settings')
        bindings = {item['name']: item for item in worker.get('bindings', [])}
        for name, kind, prop, expected in (
            ('APP_ENV', 'plain_text', 'text', 'production'),
            ('CUTOVER_STATE', 'plain_text', 'text', 'verify'),
            ('DB', 'd1', 'id', database),
            ('MEDIA', 'r2_bucket', 'bucket_name', self.bucket),
        ):
            binding = bindings.get(name, {})
            require(binding.get('type') == kind and binding.get(prop) == expected,
                    'expected the provisioned production Worker with its protected bindings')
        endpoint=f'{self.account_url}/r2/buckets/{self.bucket}'
        require(self.api(endpoint).get('name')==self.bucket,'R2 production identity differs')
        require(self.api(endpoint+'/domains/managed').get('enabled') is False,'production R2 is accessible via r2.dev')
        domains=self.api(endpoint+'/domains/custom').get('domains')
        require(isinstance(domains,list) and all(d.get('enabled') is False for d in domains),
                'production R2 custom domain is not disabled')
        key=os.environ.get('MATCHA_PRODUCTION_R2_ACCESS_KEY_ID')
        credential=os.environ.get('MATCHA_PRODUCTION_R2_SECRET_ACCESS_KEY')
        r2_token=os.environ.get('MATCHA_PRODUCTION_R2_TOKEN')
        require(not credential or key,'R2 S3 secret requires its access key ID')
        if not credential:
            # An R2 API token signs S3 using its ID and SHA-256 of the token value.
            signing_token=r2_token or token
            if key:
                require(r2_token and re.fullmatch('[a-f0-9]{32}',key),'R2 ID without S3 secret requires its matching bucket token')
            else:
                for url in (self.account_url+'/tokens/verify','https://api.cloudflare.com/client/v4/user/tokens/verify'):
                    try:
                        info=self.api(url,bearer=signing_token)
                    except Problem:
                        continue
                    if info.get('status')=='active' and re.fullmatch('[a-f0-9]{32}',info.get('id','')):
                        key=info['id']
                        break
                require(key,'R2 token identity unavailable; use the access key ID from its creation screen')
            credential=digest(signing_token.encode())
        self.connect_store(account,key,credential)


def insert(db, table, rows, production_claim=None):
    if not rows:
        return
    cols = list(rows[0])
    batch_size = max(1,(100 - int(production_claim is not None)) // len(cols))  # D1's per-statement bound parameter limit.
    for start in range(0,len(rows),batch_size):
        batch = rows[start:start+batch_size]
        placeholders = '(' + ','.join('?' for _ in cols) + ')'
        values='VALUES '+','.join(placeholders for _ in batch)
        params=[r[c] for r in batch for c in cols]
        if production_claim is not None:
            # A delayed HTTP retry cannot reinsert old data after the deployment starts accepting writes.
            values=(f'SELECT * FROM ({values}) WHERE EXISTS (SELECT 1 FROM matcha_production_migration '
                    "WHERE id=1 AND phase='copying' AND claim=?)")
            params.append(production_claim)
        db.query(f'INSERT INTO "{table}" ({",".join(cols)}) {values} ON CONFLICT(id) DO NOTHING',params)



def table_check(db, table, expected):
    wanted = {r['id']: r for r in expected}
    require(len(wanted) == len(expected), f'{table}: duplicate source primary key')
    cursor = None
    missing = set(wanted)
    count = differences = extra = 0
    while True:
        suffix = '' if cursor is None else ' WHERE id > ?'
        rows = db.query(f'SELECT * FROM "{table}"{suffix} ORDER BY id LIMIT 200', () if cursor is None else (cursor,))
        if not rows:
            break
        for row in rows:
            count += 1
            rid = row['id']
            if rid not in wanted:
                extra += 1
            else:
                missing.discard(rid)
                if table == 'titles':
                    row['condition'] = encode(json.loads(row['condition'])).decode()
                differences += int(row != wanted[rid])
        cursor = rows[-1]['id']
    mismatches = len(missing) + differences + extra
    return {'source':len(expected), 'target':count,'missing':len(missing),'unexpected':extra,'different':differences,
            'mismatches':mismatches, 'status':'FAIL' if mismatches else 'PASS'}


def object_matches(body, obj):
    if body is None:
        return False
    data, mime = body
    return mime == obj['mime'] and len(data) == obj['size'] and digest(data) == obj['sha']


def media_registry_mismatches(target):
    return target.query("""SELECT count(*) AS n FROM (
      SELECT m.url FROM media_objects m WHERE NOT EXISTS(SELECT 1 FROM images i WHERE i.url=m.url)
        AND NOT EXISTS(SELECT 1 FROM users u WHERE u.icon_url=m.url)
      UNION SELECT i.url FROM images i WHERE i.url<>'' AND NOT EXISTS(SELECT 1 FROM media_objects m WHERE m.url=i.url)
      UNION SELECT u.icon_url FROM users u WHERE u.icon_url IS NOT NULL AND u.icon_url<>''
        AND NOT EXISTS(SELECT 1 FROM media_objects m WHERE m.url=u.icon_url)
    )""")[0]['n']


def verify(target, rows, copies):
    checks = {table:table_check(target, table, expected) for table,expected in rows.items()}
    fk = len(target.query('PRAGMA foreign_key_check'))
    dest_keys = target.keys()
    bad = sum(not object_matches(target.get(k),v) for k,v in copies.items() if k in dest_keys)
    extra = len(dest_keys - copies.keys())
    missing = len(copies.keys() - dest_keys)
    # Compare URL references (all fields checked above) against the D1 live links and R2 inventory.
    tracked = target.query("SELECT COUNT(*) AS n FROM media_objects WHERE state='linked'")[0]['n']
    linked = sum(k.startswith('imported/') for k in copies)
    lifecycle = target.query("SELECT COUNT(*) AS n FROM media_objects WHERE state<>'linked'")[0]['n']
    broken_links = media_registry_mismatches(target)
    auth_transient = {t:target.query(f'SELECT COUNT(*) AS n FROM {t}')[0]['n']
                      for t in ('auth_session','auth_verification','auth_rate_limit')}
    passed = all(c['status']=='PASS' for c in checks.values()) and not (fk or bad or extra or missing or lifecycle or broken_links or any(auth_transient.values())) and tracked == linked
    return {'status':'PASS' if passed else 'FAIL', 'tables':checks,'foreign_key_errors':fk,
            'storage':{'source':len(copies), 'target':len(dest_keys),'sha_size_or_type_mismatches':bad,'unexpected':extra,'missing':missing,
                       'registry_reference_mismatches':broken_links, 'linked_objects':tracked, 'expected_linked':linked,'unexpected_lifecycle_states':lifecycle},
            'fresh_auth_state':auth_transient, 'browser_image_display':'NOT VERIFIED',
            'real_user_login':'NOT VERIFIED','historical_sessions':'SKIP'}


def rehearse(rows):
    db = SQLite()
    table = 'schema'
    try:
        db.install()
        for table, values in rows.items():
            insert(db,table,values)
            require(table_check(db,table,values)['status']=='PASS', f'{table}: local schema rehearsal mismatch')
        require(not db.query('PRAGMA foreign_key_check'), 'foreign key mismatch in source')
    except sqlite3.Error as err:
        raise Problem(f'{table}: local schema or constraint validation failed ({err.sqlite_errorname})') from None
    finally:
        db.db.close()


def apply(vault, target, rows, copies, snapshot_hash):
    require(not isinstance(target,ProductionRemote), 'production requires a dedicated checkpoint')
    checkpoint = 'checkpoint-' + digest(target.identifier.encode()) + '.enc'
    if (vault.path / checkpoint).exists():
        saved = vault.read_json(checkpoint)
        require(saved == {'source':snapshot_hash,'target':target.identifier}, 'target checkpoint belongs to another snapshot')
    else:
        require(not target.keys(), 'staging media bucket is not empty')
        for table in (*rows,'auth_verification','auth_session','auth_rate_limit','media_objects'):
            require(not target.query(f'SELECT 1 FROM "{table}" LIMIT 1'), f'{table}: staging target is not empty')
        vault.write_json(checkpoint, {'source':snapshot_hash,'target':target.identifier})
    return copy_and_verify(vault,target,rows,copies)


def copy_and_verify(vault, target, rows, copies, production_claim=None):
    require(not isinstance(target,ProductionRemote) or production_claim, 'cannot copy to an unclaimed production target')
    # Existing rows/objects are checkpoints. Never overwrite mismatches with source data.
    for index,(key,obj) in enumerate(copies.items(),1):
        existing = target.get(key)
        if existing is None:
            if production_claim:
                require(target.query("SELECT 1 FROM matcha_production_migration WHERE id=1 AND phase='copying' AND claim=?",
                                     (production_claim,)), 'production upload claim is closed')
            target.put(key,vault.read(obj['file']),obj['mime'])
            existing = target.get(key)
        require(object_matches(existing,obj), 'R2 read-back does not match the source bytes, size or original MIME')
        if index % 100 == 0:
            print(f'verified {index} objects',flush=True)
    for table, values in rows.items():
        insert(target,table,values,production_claim)
        require(table_check(target,table,values)['status']=='PASS', f'{table}: data differs after insert; preserved for review')
        print(f'{table}: verified {len(values)}',flush=True)
    return verify(target,rows,copies)
