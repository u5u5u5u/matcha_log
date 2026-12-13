import base64
import contextlib
import io
import os
import subprocess
import sys
from unittest.mock import patch
from pathlib import Path
import tempfile
import unittest
from cryptography.exceptions import InvalidTag

from common import Problem, Vault, digest, encode
from source import fetch_object, inventory
from target import Local, apply, rehearse, verify
from transform import plan


# Generated fixture: a one-pixel PNG. The synthetic bcrypt-shaped value never belongs to a real account.
PNG = base64.b64decode('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGNIbtICAAJbARCe1EXrAAAAAElFTkSuQmCC')
DATE = '2024-09-15T12:00:00.123456'
HASH = '$2b$10$' + 'A'*53
ICON = 'https://test.public.blob.vercel-storage.com/icon.png'
ARCHIVE = 'https://test.public.blob.vercel-storage.com/unused.bin'


def fixture(vault):
    users = [dict(id=i,email=i.upper()+'@example.test', name=name, createdAt=DATE,updatedAt=DATE,
                  iconUrl=ICON if name else None,activeTitleId='award' if name else None,
                  resetToken=None, resetTokenExpiry=None,password=HASH if name else None)
             for i,name in [('one','ゆう'),('two',None)]]
    tables = {
        'shops':[dict(id='shop',name='抹茶',address=None,lat=33.60,lng=130.40)],
        'titles':[dict(id='award',name='一杯',description=None,type='POST_COUNT',condition={'minPosts':1},rarity='COMMON',createdAt=DATE)],
        'users':users,
        'posts':[dict(id='post',title='お抹茶',category='DRINK',comment=None,bitterness=7,richness=8,sweetness=3,
                      userId='one',shopId='shop',createdAt=DATE,updatedAt=DATE)],
        'images':[dict(id='image',url=ICON,postId='post')],
        'likes':[dict(id='like',userId='two',postId='post',createdAt=DATE)],
        'follows':[dict(id='follow',followerId='two',followingId='one',createdAt=DATE)],
        'user_titles':[dict(id='ut',userId='one',titleId='award',unlockedAt=DATE)],
    }
    objects = []
    for url,data,mime in [(ICON,PNG,'image/png'),(ARCHIVE,b'private legacy object','application/octet-stream')]:
        name = digest(url.encode()) + '.enc'
        vault.write(name,data)
        objects.append({'identity':url,'url':url,'public':True,'sha':digest(data),'size':len(data),'mime':mime,'file':name})
    snap = {'format':1,'mode':'prisma','tables':tables,'objects':objects}
    vault.write_json('manifest.enc',snap)
    return snap


class MigrationTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        base = Path(self.temp.name)
        self.key = os.urandom(32)
        self.vault = Vault(base/'backup', self.key,True)
        self.snap = fixture(self.vault)
        self.target = Local(base/'target',True)
        self.addCleanup(self.target.db.close)

    def run_apply(self):
        rows, copies, stats = plan(self.snap,self.vault)
        rehearse(rows)
        with contextlib.redirect_stdout(io.StringIO()) as output:
            result = apply(self.vault,self.target,rows,copies,digest(encode(self.snap)))
        self.assertNotIn(HASH,output.getvalue())
        return result,rows,copies,stats

    def test_round_trip_replay_and_all_tables(self):
        result,rows,copies,stats = self.run_apply()
        self.assertEqual(result['status'],'PASS')
        self.assertEqual(len(result['tables']),10)
        self.assertEqual(stats['password_reset_required'],1)
        self.assertEqual(stats['credential_hashes_compatible'],1)
        self.assertEqual(rows['auth_user'][0]['email_verified'],0)
        self.assertEqual(rows['auth_user'][0]['email'],'one@example.test')
        self.assertTrue(rows['posts'][0]['created_at'].endswith('.123456Z'))
        self.assertEqual(rows['users'][0]['icon_url'],rows['images'][0]['url'])
        self.assertEqual(sum(k.startswith('archive/') for k in copies),1)
        self.assertEqual(result,self.run_apply()[0])

    def test_row_set_fields_and_r2_metadata_and_bytes(self):
        _,rows,copies,_ = self.run_apply()
        self.target.query("UPDATE posts SET title='different' WHERE id='post'")
        self.target.query("DELETE FROM follows WHERE id='follow'")
        self.target.query("INSERT INTO shops(id,name,name_search) VALUES ('extra','extra','extra')")
        image = next(k for k in copies if k.startswith('imported/'))
        self.target.put(image,b'x'*len(PNG),'image/png')
        result=verify(self.target,rows,copies)
        self.assertEqual(result['status'],'FAIL')
        self.assertEqual(result['tables']['posts']['different'],1)
        self.assertEqual(result['tables']['follows']['missing'],1)
        self.assertEqual(result['tables']['shops']['unexpected'],1)
        self.assertEqual(result['storage']['sha_size_or_type_mismatches'],1)
        self.target.put(image,PNG,'image/jpeg')
        self.assertEqual(verify(self.target,rows,copies)['storage']['sha_size_or_type_mismatches'],1)

    def test_existing_unclaimed_target_rejected(self):
        self.target.query("INSERT INTO shops(id,name,name_search) VALUES ('unrelated','x','x')")
        with self.assertRaisesRegex(Problem,'not empty'):
            self.run_apply()

    def test_resume_after_partial_write(self):
        real = self.target.put
        count = 0
        def transient(*args):
            nonlocal count
            count+=1
            if count == 2:
                raise TimeoutError()
            real(*args)
        self.target.put=transient
        with self.assertRaises(TimeoutError):
            self.run_apply()
        self.target.put=real
        self.assertEqual(self.run_apply()[0]['status'],'PASS')

    def test_private_and_missing_images_block_before_write(self):
        self.snap['objects'][0]['public']=False
        with self.assertRaisesRegex(Problem,'private object'):
            self.run_apply()
        self.snap['objects'].pop(0)
        with self.assertRaisesRegex(Problem,'missing'):
            self.run_apply()
        self.assertFalse(self.target.keys())

    def test_tamper_or_mismatch_blocks_before_publication(self):
        item=self.snap['objects'][0]
        self.vault.write(item['file'],b'not the source content')
        with self.assertRaisesRegex(Problem,'inventory'):
            self.run_apply()
        self.assertFalse(self.target.keys())
        self.assertNotIn(HASH.encode(),(self.vault.path/'manifest.enc').read_bytes())
        wrong = Vault(self.vault.path,os.urandom(32))
        with self.assertRaises(InvalidTag):
            wrong.read_json('manifest.enc')

    def test_duplicates_and_unknown_fields(self):
        self.snap['tables']['users'][1]['email'] = 'one@example.test'
        with self.assertRaisesRegex(Problem,'duplicate'):
            self.run_apply()
        self.snap['tables']['users'][1]['email'] = 'two@example.test'
        self.snap['tables']['posts'][0]['unexpected'] = 'new'
        with self.assertRaisesRegex(Problem,'unmapped'):
            self.run_apply()

    def test_cli_dry_run_apply_verify(self):
        cli = Path(__file__).with_name('migrate.py')
        env = {**os.environ, 'MATCHA_BACKUP_KEY':base64.b64encode(self.key).decode()}
        dest = Path(self.temp.name)/'cli-local'
        for command in ('dry-run','apply','verify'):
            args = [sys.executable,cli,command,'--vault',self.vault.path]
            if command != 'dry-run':
                args += ['--local',dest]
            run = subprocess.run(args,env=env,capture_output=True,text=True)
            self.assertEqual(run.returncode,0,run.stderr)
            self.assertNotIn(HASH,run.stdout)
            self.assertNotIn('example.test',run.stdout)
            self.assertIn('PASS',run.stdout)
            if command=='dry-run':
                self.assertFalse(dest.exists())

    def test_supabase_timezones_identity_flags(self):
        import re
        snake = lambda name: re.sub(r'([A-Z])',lambda m:'_'+m.group(1).lower(),name)
        self.snap['mode']='supabase'
        self.snap['identities']=[{'provider':'email','user_id':x} for x in ('one','two')]
        self.snap['factors']=[]
        for table, rows in self.snap['tables'].items():
            self.snap['tables'][table]=[{snake(k):v.replace(DATE,DATE+'+09:00') if v == DATE else v for k,v in row.items()} for row in rows]
        self.snap['auth']=[{'id':u['id'],'email':u['email'],'email_confirmed_at':DATE+'Z','encrypted_password':u['password']}
                           for u in self.snap['tables']['users']]
        self.snap['auth'][0]['email']='auth-login@example.test'
        result,rows,_,stats=self.run_apply()
        self.assertEqual(result['status'],'PASS')
        self.assertEqual(rows['auth_user'][0]['email_verified'],1)
        self.assertEqual(stats['profile_auth_email_differences'],1)
        self.assertEqual(rows['users'][0]['email'],'ONE@example.test')
        self.assertEqual(rows['auth_user'][0]['email'],'auth-login@example.test')
        self.assertIn('T03:00:00.123456Z',rows['posts'][0]['created_at'])
        self.snap['factors']=[{'user_id':'one','status':'verified'}]
        with self.assertRaisesRegex(Problem,'MFA'):
            self.run_apply()

    def test_snapshot_storage_and_changed_source_detection(self):
        snap={'mode':'supabase','buckets':[{'id':'test','public':False}],
              'storage':[{'bucket_id':'test','name':'folder/a b.png','updated_at':DATE,'metadata':{'size':len(PNG),'mimetype':'image/png','eTag':'first'}}]}
        with patch.dict(os.environ,{'MATCHA_SUPABASE_ORIGIN':'https://test.supabase.co','MATCHA_SUPABASE_STORAGE_KEY':'fake'}):
            obj=inventory(snap,False)[0]
            self.assertFalse(obj['public'])
            self.assertIn('folder/a%20b.png',obj['url'])
            with patch('source.request',return_value=(PNG,{'Content-Type':'image/png','ETag':'second'})):
                with self.assertRaisesRegex(Problem,'version changed'):
                    fetch_object(obj)

    def test_ambiguous_legacy_title_threshold_blocks_before_copy(self):
        self.snap['tables']['titles'][0]['condition']={'minPosts':'2'}
        with self.assertRaisesRegex(Problem,'non-numeric award threshold'):
            self.run_apply()
        self.assertFalse(self.target.keys())

    def test_orphan_and_fk_integrity(self):
        self.snap['tables']['likes'][0]['userId']='missing'
        with self.assertRaisesRegex(Problem,'constraint'):
            self.run_apply()
        self.assertFalse(self.target.keys())


if __name__=='__main__':
    unittest.main()
