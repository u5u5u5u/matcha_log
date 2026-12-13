"""Shared serialization and encrypted, owner-only migration files."""
import base64
import hashlib
import json
import os
import tempfile
from datetime import datetime, timezone
from pathlib import Path

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

ROOT = Path(__file__).resolve().parents[2]
DOMAIN = {
    'shops': 'id name address lat lng',
    'titles': 'id name description type condition rarity created_at',
    'users': 'id email name icon_url created_at updated_at active_title_id',
    'posts': 'id title category comment bitterness richness sweetness user_id shop_id created_at updated_at',
    'images': 'id url post_id',
    'follows': 'id follower_id following_id created_at',
    'likes': 'id user_id post_id created_at',
    'user_titles': 'id user_id title_id unlocked_at',
}
MAIN = dict(zip(DOMAIN, ('Shop', 'Title', 'User', 'Post', 'Image', 'Follow', 'Like', 'UserTitle')))


class Problem(Exception):
    """A message that is safe to log. Never interpolate values from source rows."""


def require(condition, reason):
    if not condition:
        raise Problem(reason)


def secret(name):
    require(bool(os.environ.get(name)), f'{name} is required')
    return os.environ[name]


def encode(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':'), allow_nan=False).encode()


def digest(data):
    return hashlib.sha256(data).hexdigest()


def utc(value, naive_ok=False):
    date = datetime.fromisoformat(value.replace('Z', '+00:00'))
    require(date.tzinfo is not None or naive_ok, 'source timestamp lacks a timezone')
    return date.replace(tzinfo=date.tzinfo or timezone.utc).astimezone(timezone.utc)


def private_dir(path, create=False):
    path = Path(path).expanduser().resolve()
    require(not path.is_relative_to(ROOT) and not any((p / '.git').exists() for p in (path, *path.parents)), 'private files must be outside Git')
    if create:
        path.mkdir(parents=True, mode=0o700, exist_ok=True)
    require(path.is_dir() and path.stat().st_uid == os.getuid() and not (path.stat().st_mode & 0o077), 'private directory must be owner-only (0700)')
    return path


class Vault:
    def __init__(self, path, key, create=False):
        self.path = private_dir(path, create)
        self.cipher = AESGCM(key)
        require(len(key) == 32, 'backup key must decode to 32 bytes')

    @classmethod
    def from_env(cls, path, create=False):
        return cls(path, base64.b64decode(secret('MATCHA_BACKUP_KEY'), validate=True), create)

    def write(self, name, data):
        nonce = os.urandom(12)
        encrypted = nonce + self.cipher.encrypt(nonce, data, name.encode())
        with tempfile.NamedTemporaryFile(dir=self.path, delete=False) as f:
            f.write(encrypted)
            f.flush()
            os.fsync(f.fileno())
        os.replace(f.name, self.path / name)

    def read(self, name):
        data = (self.path / name).read_bytes()
        return self.cipher.decrypt(data[:12], data[12:], name.encode())

    def write_json(self, name, value):
        self.write(name, encode(value))

    def read_json(self, name):
        return json.loads(self.read(name))
