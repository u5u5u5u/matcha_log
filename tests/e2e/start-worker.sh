#!/bin/sh
# Each suite starts with empty local D1 and R2 storage, even on a developer machine.
set -eu
state=$(mktemp -d "${TMPDIR:-/tmp}/matcha-e2e.XXXXXXXX")
worker_pid=
cleanup() {
  if [ -n "$worker_pid" ]; then
    kill "$worker_pid" 2>/dev/null || true
    wait "$worker_pid" 2>/dev/null || true
  fi
  rm -rf -- "$state"
}
trap cleanup EXIT
trap 'exit 0' INT TERM

# Keep developer secrets, remote bindings and previously saved sessions out of this run.
root=$(pwd)
cp wrangler.jsonc "$state/wrangler.jsonc"
for item in worker.ts .open-next src migrations node_modules tsconfig.json; do
  ln -s "$root/$item" "$state/$item"
done
cd "$state"
node -e 'const fs = require("node:fs"), crypto = require("node:crypto");
const secret = crypto.randomBytes(32).toString("hex");
fs.writeFileSync(".dev.vars", "BETTER_AUTH_SECRET=" + secret + "\nBETTER_AUTH_URL=http://127.0.0.1:8791\nAPP_ENV=development\n", { mode: 0o600 });'
node_modules/.bin/wrangler d1 migrations apply DB --local --persist-to "$state/storage"
node "$root/tests/e2e/seed-gallery.mjs"
node_modules/.bin/wrangler dev --local --ip 127.0.0.1 --port 8791 \
  --inspector-port 19291 --persist-to "$state/storage" &
worker_pid=$!
wait "$worker_pid"
