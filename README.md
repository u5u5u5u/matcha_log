# まちゃろぐ

抹茶スイーツ・ドリンクの記録を共有する Next.js アプリ。投稿・画像、味の評価、店舗地図、検索、いいね・フォロー、プロフィール、称号を扱う。

このブランチは Cloudflare 移行用。実データの移行状況と検証範囲は [検証記録](docs/verification.md) に記載した。

## ローカルで動かす

Node.js 22.13 以降の22系または24以上、pnpm 10.26.0 を使用する。検証には Node.js 24 系を使用した。

```sh
corepack enable
pnpm install --frozen-lockfile
cp .dev.vars.example .dev.vars
```

`.dev.vars` の `BETTER_AUTH_SECRET` にランダムな32バイト以上の値を設定する。開発用とステージング用に別々に生成する。ローカルデータは Wrangler の `.wrangler/state` に保存される。

```sh
pnpm db:local
pnpm seed
pnpm build:worker
pnpm preview
```

`http://localhost:8787` を開いてテストアカウントを登録する。実データ移行先は空である必要があるため、`pnpm seed` はサンプル環境でだけ実行する。HMR を使うときは `BETTER_AUTH_URL=http://localhost:3000` にして `pnpm dev` を起動する。

## 主な経路

| 経路 | 機能 |
| --- | --- |
| `/posts`, `/post/[id]`, `/search` | 一覧、詳細、複合条件検索 |
| `/post/new`, `/post/[id]/edit` | 認証済み投稿、所有者の編集・削除 |
| `/me`, `/me/edit`, `/user/[id]`, `/titles` | プロフィール、フォロー、称号 |
| `/login`, `/signup`, `/reset-password`, `/reset-password/confirm` | 登録、ログイン、パスワード再設定 |
| `/api/auth/[...all]` | Better Auth のセッション・認証 API |
| `/media/[...key]` | DB の参照状態を照合した R2 配信 |

## ディレクトリ

| 場所 | 役割 |
| --- | --- |
| `src/app/(main)`, `src/components` | App Router と既存 Sass Modules の画面 |
| `src/app/actions`, `src/lib/data` | 認可付き更新、一覧・プロフィールの読み取り |
| `src/lib/db`, `src/lib/auth`, `migrations` | Drizzle スキーマ、認証、D1 の順序付き SQL |
| `src/lib/media*`, `worker.ts` | 画像の検証・配信、ステージング保護、孤立画像回収 |
| `scripts/migration` | 移行元の読み取り、暗号化バックアップ、投入、全件検証 |
| `tests`, `tests/e2e` | スキーマ・データ・認証・画像・ブラウザの回帰テスト |

## 検証

```sh
pnpm lint
pnpm typecheck
pnpm test
python -m venv /tmp/matcha-migration-venv
/tmp/matcha-migration-venv/bin/pip install -r scripts/migration/requirements.txt
/tmp/matcha-migration-venv/bin/python -m unittest discover -s scripts/migration
pnpm build:worker
pnpm exec playwright install chromium
pnpm test:e2e
```

Playwright は専用の空のローカル D1・R2 を作成する。既に Chromium がある場合は `PLAYWRIGHT_CHROMIUM_EXECUTABLE` に実行ファイルを指定できる。

[インフラ・運用・切替手順](docs/operations.md) ／ [認証とアカウント移行](docs/auth.md) ／ [データ移行 CLI](scripts/migration/README.md) ／ [検証記録](docs/verification.md)
