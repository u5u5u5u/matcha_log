# インフラ・運用

## 調査した構成

GitHub の既定ブランチは develop。本番の Vercel プロジェクトは u5s-projects/matcha-log。Production は main の ea63deb、Preview は develop の e4cbd2f。比較時の固有コミットは main に2件、develop に24件。機能の新しい develop を実装の起点にし、データ移行元には指定された本番 main の形式を使用する。本番とプレビューのレコードは別々に扱う。

| 項目 | 本番 main | develop プレビュー | このブランチ |
| --- | --- | --- | --- |
| 実行 | Vercel / Next.js | Vercel / Next.js | Workers / OpenNext / Next.js 15 |
| データ | Prisma / PostgreSQL | Supabase PostgreSQL / SDK | D1 / Drizzle |
| 認証 | NextAuth Credentials / bcrypt | Supabase Auth | Better Auth / D1 |
| 画像 | Vercel Blob | Supabase Storage、旧 Blob URL | 非公開 R2 バケット、Worker 経由の画像配信 |
| 解析 | Vercel Analytics | Vercel Analytics | Cloudflare Web Analytics（サイト用トークン設定時） |
| 地図・スタイル | Leaflet / OSM、Sass | 同左 | 同左 |
| ドメイン | Cloudflare DNS → Vercel | Vercel Preview | 検証先は独立した workers.dev |

デプロイの Git SHA とソース・依存で識別した。本番の接続先 DB インスタンス、全テーブル、実際のバケットと課金額は、Vercel の環境変数名だけでは確定できない。リポジトリ直下の `supabase-migration.sql` は旧プレビューのスキーマ調査用に保持した。D1 のセットアップには `migrations/` の SQL を使う。`@vercel/blob` は読み取り専用の移行 CLI の開発依存で、配信する Worker には組み込まない。

```mermaid
flowchart TD
  Visits["本番ドメイン"] --> Vercel["Vercel / Next.js main"]
  Vercel --> Prisma["Prisma / PostgreSQL"]
  Vercel --> Login["NextAuth / Credentials"]
  Login --> Prisma
  Vercel --> Blob["Vercel Blob"]
  Preview["Vercel / Next.js develop"] --> Supa["Supabase Auth・DB・Storage"]
```

```mermaid
flowchart TD
  Browser["ブラウザ"] --> Worker["Workers / OpenNext"]
  Worker --> Auth["Better Auth"]
  Auth --> D1["D1"]
  Worker --> Data["Drizzle"]
  Data --> D1
  Worker --> R2["非公開 R2"]
  Auth --> Mail["Email Service"]
  Browser --> OSM["OpenStreetMap"]
```

OpenNext は App Router、Server Actions、Route Handlers と Edge Middleware に対応する。Next.js のメジャー更新は行わず、アダプターの peer 要件を満たす同系列の修正版を選んだ。vinext はベータ段階。投稿とセッションはリクエスト毎に取得する。ページの永続 ISR キャッシュは設定していない。画像は同一オリジンから原本を配信し、ブラウザが HEIC を表示できない場合は既存のクライアント変換を使う。R2 公開バケットや画像変換課金を必要としない。

## 環境ごとの設定

| 設定名 | 用途・設定場所 |
| --- | --- |
| DB / MEDIA / ASSETS / WORKER_SELF_REFERENCE | Wrangler の D1、R2、静的アセット、Worker 自身のサービスバインディング |
| APP_ENV | development、staging、production。環境別設定から渡す |
| BETTER_AUTH_URL | ブラウザから見たオリジン。環境別。ステージングは HTTPS |
| BETTER_AUTH_SECRET | 環境別の認証用シークレット |
| GEOAPIFY_API_KEY | 場所の候補検索用の任意の Worker シークレット。ローカルは `.dev.vars` に設定。未設定時は登録済み店舗と店名入力を利用できる |
| STAGING_PASSWORD | Basic 認証ユーザー staging のパスワード。12文字以上の ASCII。ステージング全体を保護 |
| EMAIL / EMAIL_FROM / RESET_EMAIL_ALLOWLIST | Cloudflare メール binding、検証済み送信元、ステージングで許可するテスト宛先1件 |
| NEXT_PUBLIC_CF_ANALYTICS_TOKEN | 任意の公開ビーコントークン。ビルド時指定。非公開ステージングは通常省略 |
| MATCHA_CF_ACCOUNT_ID / MATCHA_STAGING_D1_ID / MATCHA_STAGING_ORIGIN | ステージング設定生成時の識別子 |
| CLOUDFLARE_API_TOKEN | セットアップとデプロイ用。対象アカウント・リソースに限定 |
| MATCHA_STAGING_EMAIL | 設定生成時に 1 を指定すると EMAIL binding を含める |

移行専用の読み取り元、バックアップキー、D1・R2 のアクセス設定は [移行 CLI](../scripts/migration/README.md) を参照。移行元の接続情報をアプリの Workers Secrets に登録する必要はない。

## ステージングの準備と照合

1. 認証済みの専用アカウントで `pnpm exec wrangler whoami` を確認する。既存の `matcha-log-staging` と `matcha-log-media-staging` の有無を確認する。新規の場合のみ `pnpm exec wrangler d1 create matcha-log-staging` と `pnpm exec wrangler r2 bucket create matcha-log-media-staging` を使う。R2 の公開アクセスは無効に保つ。
2. 上表のアカウント ID、D1 ID、ステージングのオリジンを設定し `node scripts/configure-staging.mjs` を実行する。この処理は API で名前とリソースを照合し、Git 管理外の `wrangler.staging.json` を生成する。`wrangler.jsonc` はローカル用。
3. `pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.staging.json` で空のステージングにスキーマを適用する。データ移行前は seed を行わない。データ用トークンはこの D1 と R2 に限定する。
4. `pnpm build:worker` の後、`pnpm exec wrangler deploy --dry-run --config wrangler.staging.json` で資源、サイズ、設定を確認する。ステージング公開は `pnpm exec wrangler deploy --config wrangler.staging.json`。ゲートのシークレット未設定時は 503 になる。`pnpm exec wrangler secret put NAME --config wrangler.staging.json` で表の Secrets を個別に登録する。公開用 URL・DNS・本番リソースは設定ファイルに含まない。
5. 未認証アクセスが 401 であること、認証したブラウザだけがアプリを開けることを確認する。バックアップ、dry-run、空の隔離先への投入、verify を順に行い、完了するまでアプリからデータを書き込まない。実在ユーザーへのメールを避け、本人ログイン以外は合成アカウントで検証する。
6. 取り込み後に認証、画像、主要画面、キャッシュ、ステージングの実測 CPU・エラー率を確認する。Cloudflare Web Analytics はサイトを追加して得た公開トークンを設定する。自動挿入との二重計測を避ける。

## develop の自動デプロイ

`develop` への push 後、CI の検証が通ると `staging` 環境のジョブが `matcha-log-staging` を更新する。ワークショップ専用の `matcha-log-workshop-staging` D1 と `matcha-log-workshop-media-staging` R2 を照合し、D1 のマイグレーションを適用してから Worker をデプロイする。完了時は未認証の `/posts` が Basic 認証を要求することを確認する。`develop` を選んだ手動実行でも同じ検証を通る。

GitHub の `staging` 環境に次の値を登録する。デプロイ対象ブランチには `develop` を指定する。

| 種類 | 名前 | 値 |
| --- | --- | --- |
| 変数 | `MATCHA_CF_ACCOUNT_ID` | ステージングを運用する Cloudflare アカウント ID |
| 変数 | `MATCHA_STAGING_D1_ID` | `matcha-log-workshop-staging` の D1 ID |
| 変数 | `MATCHA_STAGING_ORIGIN` | `https://matcha-log-staging.u5u5u5u.workers.dev` |
| シークレット | `CLOUDFLARE_STAGING_API_TOKEN` | ステージングのリソースを照合し、D1 を更新して Worker をデプロイできるトークン |
| 変数 | `MATCHA_STAGING_EMAIL`、`EMAIL_PROVIDER`、`EMAIL_FROM` | メール検証を使う場合の有効値 `1`、既存の配信プロバイダー、送信元 |
| シークレット | `RESET_EMAIL_ALLOWLIST` | メール検証で送信を許可する宛先1件 |

Worker の Basic 認証や Better Auth、Resend のキーは Cloudflare の Worker Secrets から使用する。

## バックアップと本番切替

- 定期的な D1 エクスポートと R2 のインベントリ・オブジェクトコピーを同じスナップショットとして保管する。D1 Time Travel の復旧可能期間は Free 7 日、Paid 30 日。暗号化キーとデータを分離し、検証・復元は隔離環境で行う。
- 将来の本番切替では、本番専用 DB・バケット・シークレットとステージングを分ける。データ更新を止める時間帯を合意し、最終スナップショットに入った追加・更新・削除と元データのスナップショット識別子を記録する。現行 CLI は空のターゲットへの初回投入と同じスナップショットの再開に対応する。別スナップショットへの上書きや自動差分同期は行わない。件数が小さければ最終版を新しい空のターゲットに再構築し、全件照合する。本番用のターゲット指定は独立したレビューとテストを経て追加する。
- 全10表のキーと値、画像バイト・メタデータ、実機の画像表示、本人所有の試験アカウントとメール、主要クエリ、負荷とプランを確認し、最終チェックの成功後にオリジンを切り替える。旧サービス、旧 DB、旧ストレージ、設定とドメイン変更前の値を保持する。
- 切替直後の障害で新システムに書き込みがない場合は旧オリジンに戻す。新規書き込みがあれば両環境への書き込みを止め、D1 と R2 を退避し、旧環境との差分（削除・新しいパスワード・画像を含む）を照合して回収方法を決める。旧環境が新しいハッシュを検証できない場合は個別に回復方法を用意する。旧サービスで復元した件数と画像を確認してから再開する。検証済みの自動逆同期は提供していない。

## 費用と制限

| サービス | 無料枠・判断材料 |
| --- | --- |
| Workers | Free 10万リクエスト/日、CPU 10 ms/回。Paid はアカウント最低月額 US$5。パスワード処理は実 CPU を確認する |
| D1 | Free は全 DB 合計で読取り500万行・書込み10万行/日、1 DB は500 MB。主要索引は migration に定義。クエリの返却件数と読み取った行数は別に計測する |
| R2 Standard | 月10 GB-month、Class A 100万、Class B 1,000万まで無料。インターネットへのエグレスは無料。配信 Worker のリクエストは別計上 |
| Email Service | Free は検証済み宛先のみ。一般宛てには Workers Paid が必要。月3,000通込み、超過 US$0.35/1,000通 |
| 画像・解析 | 原本を配信。Cloudflare Images の有料変換は使用しない。Web Analytics は無料 |

検証用で上限内なら月 US$0 の可能性がある。Cloudflare で一般ユーザーへのリセットメールを運用する構成は、既存契約がなければ月 US$5 から。ストレージ・利用量等の超過やドメイン更新料は別。Vercel Analytics で 2026-10-26〜11-25 UTC の本番は19ページビュー・9訪問者だった。この数字から SSR・画像・API の回数、CPU・D1 行数は算出できない。現行請求額と切替後の実額は未確認。

[OpenNext](https://developers.cloudflare.com/workers/framework-guides/web-apps/opennext/) ／ [Workers 料金](https://developers.cloudflare.com/workers/platform/pricing/) ／ [D1 制限](https://developers.cloudflare.com/d1/platform/limits/) ／ [D1 料金](https://developers.cloudflare.com/d1/platform/pricing/) ／ [R2 料金](https://developers.cloudflare.com/r2/pricing/) ／ [Email 料金](https://developers.cloudflare.com/email-service/platform/pricing/) ／ [Web Analytics](https://developers.cloudflare.com/web-analytics/get-started/)
