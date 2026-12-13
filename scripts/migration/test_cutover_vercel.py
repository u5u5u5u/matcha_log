import os
import subprocess
from pathlib import Path
import tempfile
import unittest
from unittest.mock import MagicMock, patch

from common import Problem
import cutover_vercel as cv

PAUSED = (503, {'x-vercel-id': 'edge', 'x-vercel-error': 'DEPLOYMENT_PAUSED'}, b'')
PAUSED_BODY = (503, {'x-vercel-id': 'edge'}, b'{"error":{"code":"DEPLOYMENT_PAUSED"}}')
HEALTHY = (200, {'x-vercel-id': 'edge'}, b'')
SSO = (401, {'x-vercel-id': 'edge'}, b'')
FORWARD = (307, {'x-vercel-id': 'edge', 'location': 'https://' + cv.HOST + '/'}, b'')


class CliTests(unittest.TestCase):
    def test_explicit_credentials_precede_cli(self):
        with patch.dict(os.environ, {'VERCEL_TOKEN': 'env-fixture'}, clear=True):
            with patch('cutover_vercel.shutil.which', side_effect=AssertionError('no CLI discovery')):
                self.assertEqual(cv.credentials('file-fixture'), 'file-fixture')
                self.assertEqual(cv.credentials(), 'env-fixture')

    def test_already_paused_or_authenticated_and_identity_errors_do_not_start_login(self):
        for auth in (None, 'fixture'):
            with patch.object(cv, 'check_ready', return_value=True), patch.object(cv, '_device_login') as login:
                self.assertIs(cv.ensure_cli_login(auth), auth)
                login.assert_not_called()
        with patch.object(cv, 'check_ready', side_effect=Problem('incorrect project')), patch.object(cv, '_device_login') as login:
            with self.assertRaises(Problem):
                cv.ensure_cli_login('fixture')
            login.assert_not_called()

    def test_device_login_and_identity_recheck(self):
        session = cv.CliSession('fake-vercel', Path('/synthetic'))
        with patch.object(cv, 'check_ready', side_effect=[cv.LoginRequired('hidden'), None]) as check:
            with patch.object(cv, '_device_login', return_value=session):
                self.assertEqual(cv.ensure_cli_login(None), session)
                self.assertEqual([c.args for c in check.call_args_list], [(None,), (session,)])
        with patch.object(cv, 'check_ready', side_effect=[cv.LoginRequired('hidden'), Problem('wrong team')]):
            with patch.object(cv, '_device_login', return_value=session):
                with self.assertRaisesRegex(Problem, 'wrong team'):
                    cv.ensure_cli_login(None)

    def test_existing_mac_or_xdg_session_is_used_without_reading_auth_data(self):
        with tempfile.TemporaryDirectory() as tmp:
            home = Path(tmp)
            binary = home / 'vercel'
            binary.write_text('#!/usr/bin/env python3\nimport json, os, sys\n'
                              'print(json.dumps({"argv": sys.argv[1:], "env": list(os.environ)}))\n')
            binary.chmod(0o700)
            env = {'HOME': tmp, 'PATH': tmp + ':/bin:/usr/bin', 'MATCHA_SOURCE_DSN': 'source',
                   'VERCEL_API_URL': 'https://example.invalid', 'CLOUDFLARE_API_TOKEN': 'target'}
            with patch.dict(os.environ, env, clear=True), patch.object(cv.sys, 'platform', 'darwin'):
                self.assertIsNone(cv.credentials())
                config = home / 'Library/Application Support/com.vercel.cli'
                config.mkdir(parents=True)
                (config / 'auth.json').write_text('opaque fixture')
                session = cv.credentials()
                reply = cv._api('/v9/projects/' + cv.PROJECT, session)
                self.assertEqual(reply['argv'], ['api', '/v9/projects/' + cv.PROJECT, '--method', 'GET',
                                 '--scope', cv.TEAM_SLUG, '--global-config', str(config), '--non-interactive'])
                self.assertFalse(set(reply['env']) & {'CLOUDFLARE_API_TOKEN', 'MATCHA_SOURCE_DSN', 'VERCEL_API_URL'})
                with patch.dict(os.environ, {'XDG_DATA_HOME': str(home / 'xdg')}):
                    self.assertIsNone(cv.credentials())
                    xdg = home / 'xdg/com.vercel.cli'
                    xdg.mkdir(parents=True)
                    (xdg / 'auth.json').touch()
                    self.assertEqual(cv.credentials().config, xdg)
                binary.write_text('#!/bin/sh\necho synthetic-private-message >&2\nexit 2\n')
                with self.assertRaises(cv.CliRequestFailed) as caught:
                    cv._api('/v9/projects/' + cv.PROJECT, session)
                self.assertNotIn('synthetic-private-message', str(caught.exception))

    def test_empty_mutation_responses_use_http_or_cli_success_and_require_json_for_reads(self):
        session = cv.CliSession('synthetic', Path('/synthetic'))
        with patch.object(cv.subprocess, 'run') as run:
            run.return_value.stdout = b''
            self.assertEqual(session.request('/synthetic', 'POST'), {})
            self.assertIn('--silent', run.call_args.args[0])
            self.assertTrue(run.call_args.kwargs['check'])
            with self.assertRaises(cv.CliRequestFailed):
                session.request('/synthetic', 'GET')
            run.side_effect = subprocess.CalledProcessError(1, 'synthetic')
            with self.assertRaises(cv.CliRequestFailed):
                session.request('/synthetic', 'POST')
        response = MagicMock()
        response.status = 204
        response.read.return_value = b''
        with patch.object(cv, 'build_opener') as opener:
            opener.return_value.open.return_value.__enter__.return_value = response
            self.assertEqual(cv._api('/synthetic', 'token', 'POST'), {})
            with self.assertRaises(Problem):
                cv._api('/synthetic', 'token', 'GET')
            response.status = 503
            with self.assertRaisesRegex(Problem, 'HTTP 503'):
                cv._api('/synthetic', 'token', 'POST')

    def test_missing_cli_uses_isolated_pinned_install_and_official_login_without_extra_prompt(self):
        with tempfile.TemporaryDirectory() as tmp, patch.object(cv.sys.stdin, 'isatty', return_value=True):
            env = {'HOME': tmp, 'PATH': '/bin', 'MATCHA_SOURCE_DSN': 'source'}
            with patch.dict(os.environ, env, clear=True), patch.object(cv.shutil, 'which', side_effect=lambda s: '/bin/npm' if s == 'npm' else None):
                with patch.object(cv.subprocess, 'run') as run, patch('builtins.input', side_effect=AssertionError('extra prompt')):
                    session = cv._device_login()
                install, login = run.call_args_list
                self.assertEqual(install.args[0][-1], 'vercel@67.0.0')
                self.assertIn('--registry=https://registry.npmjs.org', install.args[0])
                self.assertIn('--ignore-scripts', install.args[0])
                self.assertEqual(install.kwargs['cwd'], cv._private_cli())
                self.assertEqual(login.args[0], [session.executable, 'login', '--global-config', str(session.config)])
                self.assertNotIn('MATCHA_SOURCE_DSN', install.kwargs['env'])
                self.assertNotIn('MATCHA_SOURCE_DSN', login.kwargs['env'])
                binary = Path(session.executable)
                binary.parent.mkdir(parents=True)
                binary.touch(mode=0o700)
                (session.config / 'auth.json').write_text('opaque fixture')
                self.assertEqual(cv.credentials(), session)


class FreezeTests(unittest.TestCase):
    def setUp(self):
        self.probe = self.mock('_probe', return_value=PAUSED)
        self.api = self.mock('_api', side_effect=self.api_result)
        self.sleep = self.mock('time.sleep')

    def mock(self, name, **kwargs):
        p = patch('cutover_vercel.' + name, **kwargs)
        self.addCleanup(p.stop)
        return p.start()

    def api_result(self, path, token, method='GET'):
        if path == '/v9/projects/' + cv.PROJECT:
            return {'id': cv.PROJECT, 'name': 'matcha-log', 'accountId': cv.TEAM}
        if path.startswith('/v4/aliases/'):
            return {'alias': path.split('/')[-1], 'projectId': cv.PROJECT, 'deploymentId': cv.DEPLOYMENT,
                    'deployment': {'id': cv.DEPLOYMENT, 'url': cv.IMMUTABLE}}
        return {}

    def writes(self):
        return [c.args for c in self.api.call_args_list if len(c.args) == 3 and c.args[-1] == 'POST']

    def test_after_switch_probes_only_legacy_origin_and_known_legacy_urls(self):
        self.probe.side_effect = lambda host, via_origin=False: FORWARD if host == cv.FORWARD else PAUSED_BODY
        cv.check_frozen(after_route=True)
        calls = self.probe.call_args_list
        self.assertEqual(calls[0].args, (cv.HOST,))
        self.assertEqual(calls[0].kwargs, {'via_origin': True})
        self.assertEqual([c.args[0] for c in calls[1:]], [cv.IMMUTABLE, *cv.ALIASES[1:]])
        self.assertFalse(self.api.called)

    def test_provider_identity_and_pause_code_both_required(self):
        for reply in ((503, {}, b'DEPLOYMENT_PAUSED'), (503, {'x-vercel-id': 'edge'}, b''), SSO, HEALTHY):
            self.probe.return_value = reply
            with self.assertRaises(Problem):
                cv.check_frozen(after_route=True)

    def test_live_public_source_acquires_session_before_pause(self):
        self.probe.return_value = HEALTHY
        with patch.object(cv, '_device_login', return_value='fresh-fixture') as login:
            self.assertEqual(cv.ensure_cli_login(None), 'fresh-fixture')
        login.assert_called_once_with()
        self.assertFalse(self.writes())
        self.assertTrue(self.api.called)

    def test_resume_with_masked_alias_obtains_session_and_never_contacts_public_worker(self):
        def reply(host, via_origin=False):
            if host == cv.HOST and not via_origin:
                self.fail('contacted public Worker while verifying legacy freeze')
            return SSO if host == cv.IMMUTABLE else PAUSED
        self.probe.side_effect = reply
        with patch.object(cv, '_device_login', return_value='fresh-fixture') as login:
            self.assertEqual(cv.ensure_cli_login(None, after_route=True), 'fresh-fixture')
        login.assert_called_once_with()
        self.assertFalse(self.writes())

    def test_resume_renews_expired_cli_then_rechecks_the_origin(self):
        expired = cv.CliSession('fake-vercel', Path('/synthetic'))
        def api(path, token, method='GET'):
            if token == expired:
                raise cv.CliRequestFailed('expired')
            return self.api_result(path, token, method)
        self.api.side_effect = api
        with patch.object(cv.subprocess, 'run') as whoami, patch.object(cv, '_device_login', return_value='renewed') as login:
            whoami.return_value.returncode = 1
            self.assertEqual(cv.ensure_cli_login(expired, after_route=True), 'renewed')
        login.assert_called_once_with()
        self.assertTrue(all(c.kwargs.get('via_origin') for c in self.probe.call_args_list if c.args[0] == cv.HOST))
        self.assertFalse(self.writes())

    def test_resume_without_evidence_of_real_pause_does_not_login_or_pause(self):
        self.probe.return_value = HEALTHY
        with patch.object(cv, '_device_login') as login:
            with self.assertRaisesRegex(Problem, 'has not confirmed'):
                cv.ensure_cli_login(None, after_route=True)
            login.assert_not_called()
        self.assertFalse(self.api.called)

    def test_public_writable_or_external_redirect_fails_even_with_session(self):
        for unsafe in (HEALTHY, (307, {'x-vercel-id': 'edge', 'location': 'https://example.invalid/'}, b'')):
            self.probe.side_effect = lambda host, via_origin=False: unsafe if host == cv.FORWARD else PAUSED
            with self.assertRaises(Problem):
                cv.check_frozen(token='fixture')

    def test_sso_needs_verified_alias_maps_and_positive_origin_evidence(self):
        for barrier in (SSO, (307, {'x-vercel-id': 'edge', 'location': 'https://vercel.com/sso-api?sample=0'}, b'')):
            self.probe.side_effect = lambda host, via_origin=False: barrier if host == cv.IMMUTABLE else PAUSED
            with self.assertRaises(Problem):
                cv.check_frozen()
            cv.check_frozen(token='fixture')
        self.probe.side_effect = lambda host, via_origin=False: SSO
        with self.assertRaises(Problem):
            cv.check_frozen(token='fixture')

    def test_ready_reveals_protected_site_before_downtime(self):
        self.probe.side_effect = lambda host, via_origin=False: {cv.IMMUTABLE: SSO, cv.FORWARD: FORWARD}.get(host, HEALTHY)
        with self.assertRaises(cv.LoginRequired):
            cv.check_ready()
        cv.check_ready('fixture')
        self.assertFalse(self.writes())

    def test_wrong_project_or_alias_never_mutates(self):
        for mismatch in ('/v9/projects/' + cv.PROJECT, '/v4/aliases/' + cv.HOST):
            self.api.side_effect = lambda path, token, method='GET': {} if path == mismatch else self.api_result(path, token, method)
            for action in (cv.ensure_frozen, cv.unpause):
                with self.assertRaises(Problem):
                    action('fixture')
                self.assertFalse(self.writes())

    def test_manual_freeze_no_api_and_wait_before_export(self):
        self.probe.return_value = HEALTHY
        with self.assertRaisesRegex(Problem, 'dashboard'):
            cv.ensure_frozen()
        self.probe.return_value = PAUSED
        cv.ensure_frozen()
        self.assertFalse(self.api.called)
        self.sleep.assert_called_once_with(300)

    def test_only_one_pause_post_then_poll_and_drain(self):
        replies = iter((HEALTHY, HEALTHY))
        self.probe.side_effect = lambda host, via_origin=False: next(replies, PAUSED)
        cv.ensure_frozen('fixture')
        self.assertEqual(self.writes(), [(f'/v1/projects/{cv.PROJECT}/pause', 'fixture', 'POST')])
        self.assertEqual([c.args[0] for c in self.sleep.call_args_list], [5, 300])

    def test_requires_still_frozen_after_drain(self):
        def resume(seconds):
            if seconds == 300:
                self.probe.return_value = HEALTHY
        self.sleep.side_effect = resume
        with self.assertRaises(Problem):
            cv.ensure_frozen()

    def test_unpause_only_on_confirmed_prepublish_legacy_and_checks_recovery(self):
        self.probe.side_effect = [PAUSED, HEALTHY]
        with self.assertRaises(Problem):
            cv.unpause('fixture')
        self.assertFalse(self.writes())
        self.probe.side_effect = [PAUSED, PAUSED, HEALTHY, HEALTHY]
        cv.unpause('fixture')
        self.assertEqual(self.writes(), [(f'/v1/projects/{cv.PROJECT}/unpause', 'fixture', 'POST')])


if __name__ == '__main__':
    unittest.main()
