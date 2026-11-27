import contextlib
import io
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from common import ROOT, Problem, Vault, digest, encode
from production import check_source, operate, pre_schema_install, read_marker
from target import Local, ProductionRemote, SQLite, insert
from test_migration import fixture
from transform import plan


class ProductionTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.vault = Vault(self.folder / 'snapshot', os.urandom(32), True)
        self.snap = fixture(self.vault)
        self.destination = Local(self.folder / 'destination', True)
        self.addCleanup(self.destination.db.close)
        self.destination.identifier = 'production:offline:database:bucket'
        self.rows, self.copies, _ = plan(self.snap, self.vault)
        self.snapshot_hash = digest(encode(self.snap))

    def action(self, name, vault=None):
        with contextlib.redirect_stdout(io.StringIO()):
            return operate(name, vault or self.vault, self.destination, self.rows, self.copies, self.snapshot_hash)

    def interrupt(self):
        with patch.object(self.destination, 'put', side_effect=TimeoutError):
            with self.assertRaises(TimeoutError):
                self.action('apply')
        self.assertEqual(read_marker(self.destination)['phase'], 'copying')

    def test_complete_resume_verify_then_seal(self):
        self.assertEqual(self.action('preflight')['target_phase'], 'empty')
        self.assertIsNone(read_marker(self.destination))
        with self.assertRaisesRegex(Problem, 'before sealing'):
            self.action('seal')
        self.assertEqual(self.action('apply')['status'], 'PASS')
        with patch.object(self.destination, 'put', side_effect=AssertionError('idempotent apply attempted a write')):
            self.assertEqual(self.action('apply')['target_phase'], 'verified')
        self.assertEqual(self.action('verify')['status'], 'PASS')
        self.assertEqual(self.action('seal')['target_phase'], 'sealed')
        self.assertEqual(self.action('seal')['target_phase'], 'sealed')
        with self.assertRaisesRegex(Problem, 'sealed'):
            self.action('apply')

    def test_resume_only_with_same_claim_and_snapshot(self):
        self.interrupt()
        other = Vault(self.folder / 'other', os.urandom(32), True)
        with self.assertRaisesRegex(Problem, 'another vault'):
            self.action('apply', vault=other)
        with self.assertRaisesRegex(Problem, 'vault'):
            self.action('verify', vault=other)
        original = self.snapshot_hash
        self.snapshot_hash = 'f'*64
        with self.assertRaisesRegex(Problem, 'identity differs'):
            self.action('apply')
        self.snapshot_hash = original
        self.assertEqual(self.action('apply')['target_phase'], 'verified')

    def test_occupied_or_different_schema_blocks_before_any_write(self):
        self.destination.query("INSERT INTO shops(id,name,name_search) VALUES('x','x','x')")
        with self.assertRaisesRegex(Problem, 'not empty'):
            self.action('apply')
        self.destination.query('DELETE FROM shops')
        self.destination.query('ALTER TABLE shops ADD COLUMN unexpected text')
        with self.assertRaisesRegex(Problem, 'schema differs'):
            self.action('apply')
        self.assertIsNone(read_marker(self.destination))
        self.assertFalse(self.destination.keys())

    def test_current_sessions_or_partial_drift_are_never_overwritten(self):
        self.interrupt()
        self.destination.query("INSERT INTO auth_rate_limit VALUES('x','x',1,10)")
        with self.assertRaisesRegex(Problem, 'live authentication'):
            self.action('apply')
        self.destination.query('DELETE FROM auth_rate_limit')
        self.destination.query("INSERT INTO shops(id,name,name_search) VALUES('other','x','x')")
        with self.assertRaisesRegex(Problem, 'changed since'):
            self.action('apply')
        self.assertFalse(self.destination.keys())
        self.destination.query('DELETE FROM shops')
        self.destination.put('unexpected', b'other', 'text/plain')
        with self.assertRaisesRegex(Problem, 'production R2'):
            self.action('apply')
        self.assertEqual(self.destination.keys(), {'unexpected'})

    def test_verified_target_cannot_silently_repopulate_data(self):
        self.action('apply')
        self.destination.query('DELETE FROM follows')
        for action in ('apply','seal'):
            with self.assertRaisesRegex(Problem,'drifted'):
                self.action(action)
        self.assertEqual(self.action('verify')['tables']['follows']['missing'], 1)
        self.assertFalse(self.destination.query('SELECT 1 FROM follows'))

    def test_replaced_registry_or_new_session_fails_full_comparison(self):
        self.action('apply')
        self.destination.query("INSERT INTO auth_session(id,user_id,token,created_at,updated_at,expires_at) VALUES('s','one','synthetic',1,1,2)")
        self.assertEqual(self.action('verify')['fresh_auth_state']['auth_session'], 1)
        with self.assertRaisesRegex(Problem,'live authentication'):
            self.action('seal')
        self.destination.query('DELETE FROM auth_session')
        self.destination.query("UPDATE media_objects SET url='/media/imported/fake'")
        result = self.action('verify')
        self.assertEqual(result['status'], 'FAIL')
        self.assertGreater(result['storage']['registry_reference_mismatches'], 0)

    def test_legacy_empty_image_url_has_no_media_registry_entry(self):
        self.snap['tables']['images'].append({'id':'empty-url','url':'','postId':'post'})
        self.rows, self.copies, _ = plan(self.snap, self.vault)
        self.snapshot_hash = digest(encode(self.snap))
        self.assertEqual(self.action('apply')['status'], 'PASS')
        self.assertEqual(self.action('verify')['tables']['images']['target'], 2)
        self.assertFalse(self.destination.query("SELECT 1 FROM media_objects WHERE url=''"))

    def test_delayed_batch_cannot_reinsert_after_seal(self):
        self.action('apply')
        self.action('seal')
        self.destination.query('DELETE FROM follows')
        claim = read_marker(self.destination)['claim']
        insert(self.destination, 'follows', self.rows['follows'], production_claim=claim)
        self.assertFalse(self.destination.query('SELECT 1 FROM follows'))

    def test_preschema_accepts_only_empty_recorded_migration_prefix(self):
        initial = SQLite()
        self.addCleanup(initial.db.close)
        initial.keys = self.destination.keys
        initial.get = self.destination.get
        pre_schema_install(initial)
        initial.query('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
        for path in sorted((ROOT/'migrations').glob('*.sql')):
            initial.db.executescript(path.read_text())
            with self.assertRaisesRegex(Problem,'recorded migrations disagree'):
                pre_schema_install(initial)
            initial.query('INSERT INTO d1_migrations(name) VALUES(?)',(path.name,))
            pre_schema_install(initial)
        key = 'cutover-probe/' + 'a'*48
        self.destination.put(key,key.encode(),'text/plain')
        pre_schema_install(initial,key)
        with self.assertRaisesRegex(Problem,'R2'):
            pre_schema_install(initial)
        initial.query("INSERT INTO shops(id,name,name_search) VALUES ('x','x','x')")
        with self.assertRaisesRegex(Problem,'data already exists'):
            pre_schema_install(initial,key)

    def test_claim_refuses_intervening_d1_write(self):
        original = self.destination.query
        def concurrent_write(sql, params=()):
            if sql.startswith('INSERT INTO matcha_production_migration'):
                original("INSERT INTO shops(id,name,name_search) VALUES('external','other','other')")
            return original(sql, params)
        with patch.object(self.destination, 'query', concurrent_write):
            with self.assertRaisesRegex(Problem, 'not empty'):
                self.action('apply')
        self.assertIsNone(read_marker(self.destination))
        self.assertEqual(self.destination.query('SELECT id FROM shops'), [{'id':'external'}])
        self.assertFalse(self.destination.keys())

    def test_preschema_refuses_foreign_code_and_wrong_probe_body(self):
        initial = SQLite()
        self.addCleanup(initial.db.close)
        initial.keys = self.destination.keys
        initial.get = self.destination.get
        key = 'cutover-probe/' + 'a'*48
        self.destination.put(key,b'not our checkpoint','text/plain')
        with self.assertRaisesRegex(Problem, 'R2'):
            pre_schema_install(initial,key)
        initial.query('CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY, name TEXT UNIQUE)')
        initial.query('CREATE TRIGGER unrelated AFTER INSERT ON d1_migrations BEGIN SELECT 1; END')
        with self.assertRaisesRegex(Problem, 'custom SQL'):
            pre_schema_install(initial,key)

    def test_source_identity_includes_database_and_store(self):
        env = {'MATCHA_SOURCE_HOST':'prod-db','MATCHA_SOURCE_DATABASE':'main','MATCHA_BLOB_HOST':'bucket.public.blob.vercel-storage.com'}
        snap = {**self.snap, 'host':'prod-db', 'database':'main', 'blob_inventory':True,'blob_host':env['MATCHA_BLOB_HOST']}
        with patch.dict(os.environ,env):
            check_source(snap)
            for field,value in [('format',2),('mode','supabase'),('host','dev'),('blob_host','other'),('blob_inventory',False)]:
                with self.assertRaises(Problem):
                    check_source({**snap,field:value})

    def test_deployment_token_and_r2_object_token_have_distinct_scopes(self):
        account,database='a'*32,ProductionRemote.database_id
        admin,r2='synthetic-account','synthetic-writer'
        env={'MATCHA_PRODUCTION_ACCOUNT_ID':account,'MATCHA_PRODUCTION_D1_ID':database,
             'MATCHA_PRODUCTION_D1_TOKEN':admin,'MATCHA_PRODUCTION_R2_TOKEN':r2}
        scopes=[]
        managed={'enabled':False}
        settings={'name':ProductionRemote.db_name,'uuid':database}
        worker_bindings = [
            {'name':'APP_ENV','type':'plain_text','text':'production'},
            {'name':'CUTOVER_STATE','type':'plain_text','text':'verify'},
            {'name':'DB','type':'d1','id':database},
            {'name':'MEDIA','type':'r2_bucket','bucket_name':ProductionRemote.bucket},
        ]
        def request(url,headers,_body):
            auth=headers['Authorization']
            if url.endswith('/tokens/verify'):
                self.assertEqual(auth,'Bearer '+r2)
                scopes.append('verify')
                if '/accounts/' in url: raise Problem('synthetic user token')
                result={'id':'b'*32,'status':'active'}
            else:
                self.assertEqual(auth,'Bearer '+admin)
                if url.endswith(database): result=settings
                elif url.endswith('/workers/scripts/matcha-log-production/settings'): result={'bindings':worker_bindings}
                elif url.endswith(ProductionRemote.bucket): result={'name':ProductionRemote.bucket}
                elif url.endswith('/domains/managed'): result=managed
                elif url.endswith('/domains/custom'): result={'domains':[]}
                else: raise AssertionError('unexpected endpoint')
            return encode({'success':True,'result':result}),{}
        with patch.dict(os.environ,env,clear=True), patch('target.request',request), patch.object(ProductionRemote,'connect_store') as store:
            remote=ProductionRemote()
            self.assertEqual(remote.identifier,f'production:{account}:{database}:matcha-log-media-production')
            store.assert_called_with(account,'b'*32,digest(r2.encode()))
            self.assertEqual(len(scopes),2)
            with patch.dict(os.environ,{'MATCHA_PRODUCTION_R2_ACCESS_KEY_ID':'c'*32}):
                ProductionRemote()
                store.assert_called_with(account,'c'*32,digest(r2.encode()))
            with patch.dict(os.environ,{'MATCHA_PRODUCTION_R2_ACCESS_KEY_ID':'d'*32,'MATCHA_PRODUCTION_R2_SECRET_ACCESS_KEY':'supplied'}):
                ProductionRemote()
                store.assert_called_with(account,'d'*32,'supplied')
            self.assertEqual(len(scopes),2)
            worker_bindings[1]['text']='live'
            with self.assertRaisesRegex(Problem,'protected bindings'):
                ProductionRemote()
            worker_bindings[1]['text']='verify'
            with patch.dict(os.environ,{'MATCHA_PRODUCTION_D1_ID':'aaaaaabb-bbbb-4ccc-8ddd-eeeeeeeeeeee'}):
                with self.assertRaisesRegex(Problem,'provisioned identity'):
                    ProductionRemote()
            managed['enabled']=True
            with self.assertRaisesRegex(Problem,'accessible'):
                ProductionRemote()
            managed['enabled']=False
            settings['name']='matcha-log-staging'
            with self.assertRaisesRegex(Problem,'identity'):
                ProductionRemote()


if __name__ == '__main__':
    unittest.main()
