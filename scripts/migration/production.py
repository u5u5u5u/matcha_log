"""Final snapshot import into one named, private production target."""
import fcntl
import os
import re
from contextlib import contextmanager
from uuid import uuid4

from common import ROOT, digest, require, secret
from target import SQLite, copy_and_verify, media_registry_mismatches, object_matches, table_check, verify

MARKER = 'matcha_production_migration'
TRANSIENT = ('auth_session', 'auth_rate_limit', 'auth_verification')
DDL = f"""CREATE TABLE IF NOT EXISTS {MARKER} (
    id INTEGER PRIMARY KEY CHECK(id=1), phase TEXT NOT NULL CHECK(phase IN ('copying','verified','sealed')),
    snapshot_hash TEXT NOT NULL, target_identity TEXT NOT NULL, claim TEXT NOT NULL
)"""


def check_source(snapshot):
    require(snapshot.get('format') == 1 and snapshot.get('mode') == 'prisma' and snapshot.get('blob_inventory') is True,
            'production requires a final Prisma database and Blob snapshot')
    require(snapshot.get('host') == secret('MATCHA_SOURCE_HOST') and
            snapshot.get('database') == secret('MATCHA_SOURCE_DATABASE'), 'production source database identity differs')
    require(snapshot.get('blob_host') == secret('MATCHA_BLOB_HOST').lower(), 'production Blob source identity differs')


@contextmanager
def locked_checkpoint(vault, target):
    stem = 'production-' + digest(target.identifier.encode())
    path = vault.path / (stem + '.lock')
    with open(path, 'a', opener=lambda path, flags: os.open(path, flags, 0o600)) as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        yield stem + '.enc'


def schema_objects(db):
    return db.query('SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE sql IS NOT NULL')


def sql_tokens(sql):
    # Wrangler may omit comments and reflow SQL as it transmits migration statements.
    return ' '.join(line.split('--', 1)[0] for line in sql.splitlines()).split()


def verify_schema(target, *, allow_partial=False):
    reference = SQLite()
    try:
        reference.install()
        reference.query(DDL)
        expected = {(row['type'], row['name']): row for row in schema_objects(reference)}
    finally:
        reference.db.close()
    seen = set()
    for row in schema_objects(target):
        if row['tbl_name'] == 'd1_migrations':
            require(row['type'] == 'table' and row['name'] == 'd1_migrations', 'custom SQL attached to migration history')
            continue
        if row['tbl_name'].startswith(('sqlite_', '_cf_')):
            continue
        key = (row['type'], row['name'])
        require(key in expected and sql_tokens(row['sql']) == sql_tokens(expected[key]['sql']),
                'production application schema differs')
        seen.add(key)
    if not allow_partial:
        require(seen | {('table', MARKER)} == expected.keys(), 'production application schema is incomplete')
    return seen


def pre_schema_install(target, probe_key=None):
    """Allow Wrangler to install missing migrations on an empty, known schema prefix."""
    seen = verify_schema(target, allow_partial=True)
    require(('table', MARKER) not in seen, 'production migration marker already exists; resume original cutover')
    for kind, name in seen:
        if kind == 'table':
            require(not target.query(f'SELECT 1 FROM "{name}" LIMIT 1'), 'production application data already exists')
    files = sorted((ROOT / 'migrations').glob('*.sql'))
    history = []
    if target.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='d1_migrations'"):
        history = [row['name'] for row in target.query('SELECT name FROM d1_migrations ORDER BY id')]
    prefix = files[:len(history)]
    require(history == [path.name for path in prefix], 'unexpected production migration history')
    reference = SQLite()
    try:
        for path in prefix:
            reference.db.executescript(path.read_text())
        wanted = {(row['type'], row['name']) for row in schema_objects(reference)
                  if not row['tbl_name'].startswith('sqlite_')}
    finally:
        reference.db.close()
    require(seen == wanted, 'production application schema and recorded migrations disagree')
    keys = target.keys()
    if keys:
        require(probe_key and re.fullmatch('cutover-probe/[a-f0-9]{48}', probe_key) and keys == {probe_key}
                and target.get(probe_key) == (probe_key.encode(), 'text/plain'), 'unrecognized production R2 content')


def read_marker(target):
    if not target.query("SELECT 1 FROM sqlite_schema WHERE type='table' AND name=?", (MARKER,)):
        return None
    rows = target.query(f'SELECT * FROM {MARKER} ORDER BY id LIMIT 2')
    require(len(rows) <= 1 and (not rows or rows[0]['id'] == 1), 'invalid production migration marker')
    return rows[0] if rows else None


def check_claim(marker, claim, snapshot_hash, target):
    require(claim and marker and marker['claim'] == claim and marker['snapshot_hash'] == snapshot_hash
            and marker['target_identity'] == target.identifier, 'production belongs to another vault or snapshot')


def preflight(target, rows, copies, snapshot_hash, claim, *, allow_sealed=False):
    verify_schema(target)
    marker = read_marker(target)
    if marker:
        check_claim(marker, claim, snapshot_hash, target)
        require(marker['phase'] in ('copying', 'verified', 'sealed'), 'unknown production migration phase')
        require(allow_sealed or marker['phase'] != 'sealed', 'production was sealed for live traffic')
    for table in TRANSIENT:
        require(not target.query(f'SELECT 1 FROM {table} LIMIT 1'), 'production contains live authentication state')
    if marker is None:
        require(not target.keys(), 'unclaimed production R2 is not empty')
        for table in (*rows, 'media_objects'):
            require(not target.query(f'SELECT 1 FROM "{table}" LIMIT 1'), 'unclaimed production D1 is not empty')
        return 'empty'
    if marker['phase'] != 'copying':
        require(verify(target, rows, copies)['status'] == 'PASS', 'verified production target has drifted')
        return marker['phase']
    for table, expected in rows.items():
        check = table_check(target, table, expected)
        require(not (check['different'] or check['unexpected']), f'{table}: production rows changed since checkpoint')
    require(not target.query('PRAGMA foreign_key_check'), 'production foreign keys drifted')
    keys = target.keys()
    require(keys <= copies.keys() and all(object_matches(target.get(k), copies[k]) for k in keys),
            'unexpected or changed production R2 objects')
    require(not media_registry_mismatches(target)
            and not target.query("SELECT 1 FROM media_objects WHERE state<>'linked' LIMIT 1"),
            'production media state changed since checkpoint')
    return 'copying'


def claim_empty_target(vault, checkpoint, target, rows, copies, snapshot_hash, claim):
    if claim is None:
        claim = uuid4().hex
        vault.write_json(checkpoint, {'target': target.identifier, 'snapshot': snapshot_hash, 'claim': claim})
    target.query(DDL)
    # Keep the empty-D1 check and first ownership claim in one statement.
    empty_tables = ' AND '.join(f'NOT EXISTS(SELECT 1 FROM "{table}")'
                                for table in (*rows, *TRANSIENT, 'media_objects'))
    target.query(f"""INSERT INTO {MARKER}(id,phase,snapshot_hash,target_identity,claim)
                  SELECT 1,'copying',?,?,? WHERE {empty_tables} ON CONFLICT(id) DO NOTHING""",
                 (snapshot_hash, target.identifier, claim))
    require(preflight(target, rows, copies, snapshot_hash, claim) == 'copying',
            'failed to claim untouched production target')
    return claim


def operate(action, vault, target, rows, copies, snapshot_hash):
    with locked_checkpoint(vault, target) as checkpoint:
        claim = None
        if (vault.path / checkpoint).exists():
            saved = vault.read_json(checkpoint)
            require(saved.get('target') == target.identifier and saved.get('snapshot') == snapshot_hash,
                    'checkpoint identity differs')
            claim = saved['claim']
        if action == 'verify':
            verify_schema(target)
            marker = read_marker(target)
            check_claim(marker, claim, snapshot_hash, target)
            return {**verify(target, rows, copies), 'target_phase': marker['phase']}
        state = preflight(target, rows, copies, snapshot_hash, claim, allow_sealed=action == 'seal')
        if action == 'preflight':
            return {'status': 'PASS', 'target_phase': state, 'target_read_only': True}
        if action == 'seal':
            require(state in ('verified', 'sealed'), 'apply and verify the production migration before sealing')
            if state == 'verified':
                target.query(f"""UPDATE {MARKER} SET phase='sealed' WHERE id=1 AND phase='verified' AND claim=?
                             AND NOT EXISTS(SELECT 1 FROM auth_session) AND NOT EXISTS(SELECT 1 FROM auth_verification)
                             AND NOT EXISTS(SELECT 1 FROM auth_rate_limit)""", (claim,))
                marker = read_marker(target)
                require(marker and marker['phase'] == 'sealed' and marker['claim'] == claim, 'could not seal production')
            return {'status': 'PASS', 'target_phase': 'sealed', 'full_comparison': 'PASS'}
        require(action == 'apply', 'invalid production action')
        if state == 'verified':
            return {**verify(target, rows, copies), 'target_phase': state}
        if state == 'empty':
            claim = claim_empty_target(vault, checkpoint, target, rows, copies, snapshot_hash, claim)
        report = copy_and_verify(vault, target, rows, copies, production_claim=claim)
        if report['status'] == 'PASS':
            target.query(f"UPDATE {MARKER} SET phase='verified' WHERE id=1 AND phase='copying' AND claim=?", (claim,))
            marker = read_marker(target)
            require(marker and marker['phase'] == 'verified' and marker['claim'] == claim, 'could not mark production verified')
            report['target_phase'] = 'verified'
        return report
