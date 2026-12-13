"""Control and verify only the inspected active Vercel source deployment.

Historical deployments, previews and independent DB or Blob writers holding
production credentials must be quiesced separately. The Vercel pause API only
guarantees that it blocks the active production deployment.
"""
import http.client
import json
import os
from pathlib import Path
import secrets
import shutil
import socket
import ssl
import subprocess
import sys
import time
from contextlib import closing
from dataclasses import dataclass
from urllib.parse import urlsplit
from urllib.request import Request, build_opener

from common import Problem, require
from source import NoRedirects

HOST = 'matchalog.u5u5u5u.work'
ORIGIN = 'd27bd477f172dd91.vercel-dns-017.com'
TEAM = 'team_ge56SNCukaa7NUbbBZ6NsI2X'
TEAM_SLUG = 'u5s-projects'
PROJECT = 'prj_deitktKp4DE4xJRB6c9Z4dQIAxhM'
DEPLOYMENT = 'dpl_65BLXSvQiUqiX6pECikU3eVduhWk'
IMMUTABLE = 'matcha-78t29ddh3-u5s-projects.vercel.app'
FORWARD = 'matcha-log.vercel.app'
ALIASES = (HOST, FORWARD, 'matcha-log-u5s-projects.vercel.app', 'matcha-log-git-main-u5s-projects.vercel.app')
CLI_VERSION = '67.0.0'
DRAIN_SECONDS = 300  # Upper bound on an in-flight function for the pinned Hobby project.


class LoginRequired(Problem):
    """Deployment protection masks the identity of a source deployment."""


class CliRequestFailed(Problem):
    """An authenticated CLI API request failed."""


def _cli_env():
    # Neither npm nor Vercel CLI receives the migration's Cloudflare, DB or Blob secrets.
    names = ('HOME', 'PATH', 'TMPDIR', 'LANG', 'LC_ALL', 'XDG_DATA_HOME', 'NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE')
    return {**{k: os.environ[k] for k in names if k in os.environ}, 'VERCEL_TELEMETRY_DISABLED': '1'}


def _private_cli():
    return Path.home() / '.config/matcha-migration' / ('vercel-cli-' + CLI_VERSION)


def _private_session():
    return Path.home() / '.config/matcha-migration/vercel-session'


@dataclass(frozen=True)
class CliSession:
    executable: str
    config: Path

    def request(self, path, method):
        args = [self.executable, 'api', path, '--method', method, '--scope', TEAM_SLUG,
                '--global-config', str(self.config), '--non-interactive']
        if method == 'POST':
            # Pause/unpause return no data needed by the release. In silent mode
            # Vercel CLI reports API success or failure via its exit status.
            args.append('--silent')
        try:
            result = subprocess.run(args, cwd=Path.home(), env={**_cli_env(), 'CI': '1'},
                                    stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
                                    check=True, timeout=45)
            return {} if method == 'POST' else json.loads(result.stdout)
        except (OSError, subprocess.SubprocessError, ValueError):
            raise CliRequestFailed('Vercel CLI API call failed. Confirm vercel whoami and support for vercel api.') from None


def credentials(configured=None):
    explicit = configured or os.environ.get('VERCEL_TOKEN')
    if explicit:
        return explicit
    binary = _private_cli() / 'node_modules/.bin/vercel'
    downloaded = str(binary) if os.access(binary, os.X_OK) else None
    executable = shutil.which('vercel') or downloaded
    if not executable:
        return None
    if (_private_session() / 'auth.json').is_file():
        return CliSession(downloaded or executable, _private_session())
    default = 'Library/Application Support' if sys.platform == 'darwin' else '.local/share'
    base = Path(os.environ['XDG_DATA_HOME']) if os.environ.get('XDG_DATA_HOME') else Path.home() / default
    config = base / 'com.vercel.cli'
    if (config / 'auth.json').is_file():
        return CliSession(executable, config)
    return None


def _device_login():
    require(sys.stdin.isatty(), 'Open an interactive Terminal for Vercel device login, then resume the same run.')
    env = _cli_env()
    executable = shutil.which('vercel')
    if executable:
        help_result = subprocess.run([executable, 'api', '--help'], env={**env, 'CI': '1'},
                                     stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        if help_result.returncode or b'--method' not in help_result.stdout:
            executable = None
    if not executable:
        prefix = _private_cli()
        binary = prefix / 'node_modules/.bin/vercel'
        if not os.access(binary, os.X_OK):
            npm = shutil.which('npm')
            require(npm, 'The Node.js npm command is required to install the isolated Vercel CLI.')
            print(f'移行用フォルダに公式 Vercel CLI {CLI_VERSION} を保存するよ。', flush=True)
            prefix.mkdir(parents=True, exist_ok=True, mode=0o700)
            subprocess.run([npm, 'install', '--prefix', str(prefix), '--registry=https://registry.npmjs.org',
                            '--no-save', '--no-package-lock', '--ignore-scripts', '--no-audit', '--no-fund',
                            'vercel@' + CLI_VERSION], cwd=prefix, env=env, check=True)
        executable = str(binary)
    config = _private_session()
    config.mkdir(parents=True, exist_ok=True, mode=0o700)
    print('Vercel の画面で対象チームのアカウントを選んで承認してね。', flush=True)
    subprocess.run([executable, 'login', '--global-config', str(config)], env=env, check=True)
    return CliSession(executable, config)


def ensure_cli_login(current_auth, *, after_route=False):
    """Use the release phase's evidence both before and after obtaining a new session."""
    def validate(auth):
        if after_route:
            check_frozen(after_route=True, token=auth)
            return
        origin_paused = check_ready(auth)
        if not auth and not origin_paused:
            raise LoginRequired('A source-team session is required to pause the live origin.')

    try:
        validate(current_auth)
        return current_auth
    except LoginRequired:
        pass
    except CliRequestFailed:
        if not isinstance(current_auth, CliSession):
            raise
        identity = subprocess.run([current_auth.executable, 'whoami', '--global-config', str(current_auth.config),
                                   '--non-interactive'], env={**_cli_env(), 'CI': '1'}, stdin=subprocess.DEVNULL,
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=30)
        if identity.returncode == 0:
            raise  # Valid login, but API permission or project resolution failed.
    session = _device_login()
    validate(session)
    return session


def _api(path, token, method='GET'):
    require(token, 'A source-team Vercel API session is required.')
    if isinstance(token, CliSession):
        return token.request(path, method)
    req = Request(f'https://api.vercel.com{path}?teamId={TEAM}', method=method,
                  headers={'Authorization': 'Bearer ' + token, 'Accept': 'application/json'})
    try:
        with build_opener(NoRedirects()).open(req, timeout=20) as response:
            require(200 <= response.status < 300, f'Vercel API returned HTTP {response.status}.')
            body = response.read()
            return {} if method == 'POST' and not body.strip() else json.loads(body)
    except (OSError, ValueError) as error:
        raise Problem(f'Vercel API request failed (HTTP {getattr(error, "code", "unavailable")}).') from None


def _identity(token):
    project = _api('/v9/projects/' + PROJECT, token)
    require((project.get('id'), project.get('accountId'), project.get('name')) == (PROJECT, TEAM, 'matcha-log'),
            'Vercel source project or team differs from the inspected source.')
    for host in ALIASES:
        alias = _api('/v4/aliases/' + host, token)
        require((alias.get('alias'), alias.get('projectId'), alias.get('deploymentId')) == (host, PROJECT, DEPLOYMENT),
                f'Vercel alias changed since source inspection: {host}.')
        target = alias.get('deployment') or {}
        require(not target or (target.get('id'), target.get('url')) == (DEPLOYMENT, IMMUTABLE),
                'The immutable Vercel source deployment differs.')


def _probe(host, via_origin=False):
    # A fixed legacy TCP destination with canonical Host AND TLS SNI keeps the
    # test meaningful after public DNS begins serving the Cloudflare Worker.
    address = ORIGIN if via_origin else host
    try:
        with socket.create_connection((address, 443), timeout=15) as tcp:
            with ssl.create_default_context().wrap_socket(tcp, server_hostname=host) as tls:
                with closing(http.client.HTTPSConnection(host, timeout=15)) as conn:
                    conn.sock = tls
                    conn.request('GET', '/?__cutover_probe=' + secrets.token_hex(8),
                                 headers={'Host': host, 'Cache-Control': 'no-cache', 'Accept': 'application/json'})
                    with conn.getresponse() as response:
                        headers = {k.lower(): v for k, v in response.getheaders()}
                        return response.status, headers, response.read(65536)
    except (OSError, http.client.HTTPException) as error:
        raise Problem(f'Vercel source HTTPS check failed at {host} ({type(error).__name__}).') from None


def _paused(reply):
    status, headers, body = reply
    return (status == 503 and bool(headers.get('x-vercel-id'))
            and (headers.get('x-vercel-error') == 'DEPLOYMENT_PAUSED' or b'DEPLOYMENT_PAUSED' in body))


def _redirects_to_canonical(status, headers):
    location = urlsplit(headers.get('location', ''))
    return (status in (301, 302, 307, 308) and location.scheme == 'https' and location.netloc == HOST
            and location.path in ('', '/'))


def _protected(status, headers):
    if status == 401:
        return True
    location = urlsplit(headers.get('location', ''))
    return (status in (302, 303, 307) and location.scheme == 'https' and location.netloc == 'vercel.com'
            and location.path in ('/login', '/sso-api'))


def check_ready(token=None):
    """Verify pre-route reachability and report whether the direct source is already paused."""
    origin_paused = False
    if token:
        _identity(token)
    checks = [(HOST, True)] + [(host, False) for host in (IMMUTABLE, *ALIASES)]
    for host, direct in checks:
        reply = _probe(host, via_origin=direct)
        if direct:
            origin_paused = _paused(reply)
        status, headers, _ = reply
        require(headers.get('x-vercel-id'), f'Vercel did not identify its response at {host}.')
        if host == FORWARD and _redirects_to_canonical(status, headers):
            continue
        if host != HOST and _protected(status, headers):
            if not token:
                raise LoginRequired(f'Vercel Authentication masks {host}. Use the release run for device login.')
            continue
        require(200 <= status < 300 or _paused(reply), f'Unexpected HTTP {status} from Vercel at {host}.')
    return origin_paused


def check_frozen(after_route=False, token=None):
    """Require real Vercel pause evidence, including when the public Worker is already live."""
    if token:
        _identity(token)
    require(_paused(_probe(HOST, via_origin=True)), 'Legacy Vercel origin has not confirmed 503 DEPLOYMENT_PAUSED.')
    if not after_route:
        require(_paused(_probe(HOST)), 'The public canonical hostname has not confirmed the Vercel pause.')
    for host in (IMMUTABLE, *ALIASES[1:]):
        reply = _probe(host)
        if _paused(reply):
            continue
        status, headers, _ = reply
        if headers.get('x-vercel-id'):
            if host == FORWARD and _redirects_to_canonical(status, headers):
                continue
            # Access protection may be evaluated before the deployment's pause.
            # Fresh authenticated alias mappings plus that deployment's confirmed
            # pause at the origin are both necessary to accept this barrier here.
            if _protected(status, headers):
                if not token:
                    raise LoginRequired(f'Vercel Authentication masks the paused deployment at {host}.')
                continue
        raise Problem(f'Legacy source freeze unproven for {host} (HTTP {status}).')


def _wait(check):
    for attempt in range(12):
        try:
            check()
            return
        except Problem:
            if attempt == 11:
                raise
            time.sleep(5)


def ensure_frozen(token=None):
    if token:
        _identity(token)
    reply = _probe(HOST, via_origin=True)
    if not _paused(reply):
        require(token, 'Pause matcha-log in the Vercel dashboard, or use a signed-in Vercel CLI, then rerun.')
        require(200 <= reply[0] < 300 and reply[1].get('x-vercel-id'), 'Unexpected response from the legacy origin.')
        _api(f'/v1/projects/{PROJECT}/pause', token, 'POST')
    _wait(lambda: check_frozen(token=token))
    print('Vercel pause verified. Waiting five minutes for existing Hobby functions to finish.', flush=True)
    time.sleep(DRAIN_SECONDS)
    check_frozen(token=token)


def unpause(token):
    """Called for a pre-publication abort; check both public canonical and direct legacy origin."""
    _identity(token)
    for direct in (False, True):
        require(_paused(_probe(HOST, via_origin=direct)), 'Vercel pause was not observed; inspect before resuming.')
    _api(f'/v1/projects/{PROJECT}/unpause', token, 'POST')

    def resumed():
        for direct in (True, False):
            status, headers, _ = _probe(HOST, via_origin=direct)
            require(200 <= status < 300 and headers.get('x-vercel-id'), 'Vercel resume has not been verified.')

    _wait(resumed)
