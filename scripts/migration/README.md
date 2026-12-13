# 既存データの隔離移行

本番の候補は `origin/main` の Prisma / PostgreSQL、NextAuth Credentials、Vercel Blob。プロフィールの `User.password` から認証情報を取得する。開発用 Supabase は別のスナップショットとして扱う。両者を結合したり、開発環境の件数を本番件数として扱ったりしない。

## 準備

Python 3.10 以上、SQLite JSON/RETURNING 対応版、Node.js と `@vercel/blob` が必要。プロジェクトを `pnpm install --frozen-lockfile` 後、Git 外の仮想環境で以下を実行する。

```bash
python -m pip install -r scripts/migration/requirements.txt
python -m unittest discover -s scripts/migration -p 'test_*.py'
```

バックアップ用ディレクトリは個人所有・権限 0700 で、Git 管理外の暗号化ディスクに作成する。鍵は秘密管理ツールで生成したランダムな32バイトを標準 Base64 で格納し、バックアップとは別に保管する。実値は引数、シェル履歴、チャットへ貼り付けない。コマンドの `$MATCHA_VAULT` と `$MATCHA_LOCAL_STAGE` は別々の専用ディレクトリのパスを表す。

| 変数 | 用途 |
| --- | --- |
| MATCHA_SOURCE_DSN | PostgreSQL の読み取り専用接続。TLS `verify-full` で検証できる証明書を使う。必要なら `PGSSLROOTCERT` を指定 |
| MATCHA_SOURCE_HOST / MATCHA_SOURCE_DATABASE | DSN の期待ホストとデータベース名。Vercel の Production と同じ DB であることを事前照合 |
| MATCHA_BLOB_HOST / MATCHA_BLOB_TOKEN | 対象の Blob ストアの正確なホストとリスト・読み取り権限のトークン。SDK が受け付ける最小権限を使う。このスクリプトの操作は list/get のみ |
| MATCHA_BLOB_SDK_DIR | 別のディレクトリにインストールした `@vercel/blob` の解決元（任意） |
| MATCHA_BACKUP_KEY | AES-256-GCM の鍵。復元・再実行時も同じ鍵 |
| MATCHA_SUPABASE_ORIGIN / MATCHA_SUPABASE_STORAGE_KEY | Supabase 作業時のみ。対象プロジェクトの HTTPS origin と Storage の一覧済みオブジェクトを読める service role JWT |
| MATCHA_STAGING_ACCOUNT_ID / MATCHA_STAGING_D1_ID | ステージングの Cloudflare アカウント ID と D1 UUID。前者は MATCHA_CF_ACCOUNT_ID でも指定可能 |
| MATCHA_STAGING_D1_TOKEN | 専用 D1 に対する read/write。未指定なら CLOUDFLARE_API_TOKEN |
| MATCHA_STAGING_R2_ACCESS_KEY_ID / MATCHA_STAGING_R2_SECRET_ACCESS_KEY | `matcha-log-media-staging` だけを読み書きできる S3 API キー |

## バックアップと事前検証

```bash
python scripts/migration/migrate.py export --source prisma --vault "$MATCHA_VAULT"
python scripts/migration/migrate.py dry-run --vault "$MATCHA_VAULT"
```

1. REPEATABLE READ・READ ONLY の同一トランザクションで、8 テーブルの全行とテーブル・列・制約・インデックス・RLS・関数・トリガーのカタログ情報を読む。Prisma のタイムゾーンなし日時は UTC として解釈するため、別の運用規約がある場合は適用前に確認する。
2. ストアの一覧を最後のカーソルまで取得し、参照されていないファイルを含めて本文・Content-Type・サイズを取得する。各オブジェクトとマニフェストを個別に AES-GCM で暗号化し、復号・SHA-256 を確認する。マニフェストにはスナップショットの時刻、接続先、元の行、各 URL、保管ファイル名が含まれる。これは対象アプリの論理バックアップ。PostgreSQL サーバー全体の災害復旧にはプロバイダーのバックアップも使用する。
3. 取得後に別トランザクションで DB を再取得し、ストレージを再列挙する。変更を検出したらスナップショットを確定しない。新しいディレクトリで再取得する。検証済み manifest.enc は上書きしない。
4. dry-run は全件を正規化し、実際の migrations/*.sql を適用したメモリ内 SQLite へ投入する。UUID・主キー・全フィールド、所有権、重複、外部キー、画像 URL の対応、MIME シグネチャを確認する。未対応カラム、取得不能なオブジェクト、私有オブジェクトの公開参照などは適用前に停止する。

開発 DB を個別に検証するには `--source supabase` を使う。Supabase 由来の投稿に Vercel Blob URL が残る場合は `--include-blob` も付ける。1 スナップショットあたり対象 Blob ストアは1つ。複数ストア、カスタム画像ドメイン、外部 URL、署名付き URL がある場合は、公開範囲とストアの対応を事前に確定し、マッピングを追加する。

## コピーと照合

```bash
python scripts/migration/migrate.py apply --vault "$MATCHA_VAULT" --local "$MATCHA_LOCAL_STAGE"
python scripts/migration/migrate.py verify --vault "$MATCHA_VAULT" --local "$MATCHA_LOCAL_STAGE"
python scripts/migration/migrate.py apply --vault "$MATCHA_VAULT" --remote-staging
python scripts/migration/migrate.py verify --vault "$MATCHA_VAULT" --remote-staging
```

ローカル検証先は専用 SQLite ファイルとオブジェクト用ディレクトリで、実データの復号後の値も保存する。workerd / Wrangler のローカルリソースとは独立している。リモートでは D1 の名前と UUID を API で突き合わせ、R2 バケット名を固定する。対象 D1 に事前に全マイグレーションを適用し、R2 バケットを非公開にして、ステージングに外部アクセスやアプリからの書き込みがない状態で実行する。検証後に隔離されたアプリでアクセス制御・ログイン・画像表示をテストする。

新しい対象では対象テーブルとバケットが空であることを確認して、暗号化したチェックポイントを作る。オブジェクトは新規キーへコピーし、毎回再取得して SHA-256、サイズ、Content-Type を比較する。原本の URL をハッシュしたキーを使い、リンクのある公開画像のみを `/media/imported/...` で配信する。未参照ファイルは非公開の `archive/` に置く。DB 書き込みは制約順、1 文 100 bind 以下でバッチ化する。切断後は同じスナップショット、同じ対象、同じコマンドで再開できる。既存の異なる行・オブジェクトを更新して差異を隠すことはない。

`verify` は各テーブルを主キー順でページングし、全件の主キー集合・値を比較する。認証のパスワード列を含む比較はメモリ内で実施する。JSON はキー順、ドメイン日時は UTC 6 桁、認証日時は Unix ミリ秒に正規化する。新旧行数、欠損・余分・値不一致の件数、外部キー、ストレージの全キー集合・本文・MIME とリンク数を集計する。旧セッションと旧リセットトークンは引き継がない。想定外のセッションは、検証中にアプリが使われた可能性を示す。結果は安全な集計だけを標準出力に、暗号化レポートをバックアップと同じディレクトリに保存する。

## 認証・再取得・切り戻し

- Prisma の元 ID を auth_user.id、auth_account.user_id と credential の account_id に使用する。元プロフィールには元のメール表記を残し、認証用メールは小文字化する。メール変更や本人確認状態を推測しない。NextAuth Credentials では確認済み属性がないので `email_verified=0`。対応形式の bcrypt だけを持ち込み、その他は `password=NULL` として本人主導の再設定を待つ。メールは送らない。
- Supabase では auth.users、identities、mfa_factors とプロフィールを突き合わせる。プロフィールだけでメールを変更済みの場合は、ID で紐付けて元の認証メールとプロフィールのメールを別々に保持し、相違件数を報告する。不一致の ID、重複認証メール、未確認・制限付きアカウント、MFA・メール以外の認証はレビューが必要。自動で有効化しない。
- 同時書き込み中の DB とストレージに共通のトランザクションは存在しない。照合結果は確定したスナップショットの時点に限る。本番直前は承認されたメンテナンス中に最終スナップショットを採り、別の空の移行先に最終全件を構築する。これにより削除を含む差分も反映できる。時間・容量が足りなければ、差分ログ方式を事前に別途検証する。
- 本番へのコピーは専用の本番モードで実行する。新環境で書き込みを受ける前は、切り替えを取り消して旧環境で再開できる。新環境に書き込みが発生した後は、差分を保全し、承認された逆移行の検証が必要。
- 収集と比較では全行および各画像1ファイルがメモリに収まる必要がある。バックアップディレクトリ内の一時ファイルも暗号文。実際のプライベートデータやハッシュ、鍵を Git・ログ・CI に置かない。

## 本番の取り込み

Mac での切り替えには [本番手順](../../docs/production-cutover.md) を使う。元の書き込みを停止して最終スナップショットを確定したあと、オペレーターが以下のコマンドを呼び出す。

```bash
python scripts/migration/migrate.py preflight --remote-production --vault "$MATCHA_VAULT"
python scripts/migration/migrate.py apply --remote-production --vault "$MATCHA_VAULT"
python scripts/migration/migrate.py verify --remote-production --vault "$MATCHA_VAULT"
python scripts/migration/migrate.py seal --remote-production --vault "$MATCHA_VAULT"
```

- `MATCHA_PRODUCTION_ACCOUNT_ID`、`MATCHA_PRODUCTION_D1_ID`、`MATCHA_PRODUCTION_D1_TOKEN` で D1 の名前・固定 UUID、検証用 Worker のバインディング、R2 の公開設定を照合する。
- `MATCHA_PRODUCTION_R2_TOKEN` には `matcha-log-media-production` に限定した Object Read & Write トークンを指定する。自己照合で ID を取得できない場合は、同じ発行画面の Access Key ID を `MATCHA_PRODUCTION_R2_ACCESS_KEY_ID` に指定する。対応する S3 キーペアを使う場合は `MATCHA_PRODUCTION_R2_SECRET_ACCESS_KEY` と Access Key ID を指定する。
- 初回は空の専用 D1 と R2 を同じバックアップに関連付けてからコピーする。中断後は同じ Mac の同じバックアップと暗号鍵を使って再実行する。バックアップには各コマンドの暗号化済み照合結果を保存する。
- `seal` が全データ、メディア、認証の一時状態を再照合してから D1 に公開可能な状態を記録する。以降は移行コマンドから過去の行を再投入できない。公開設定はオペレーターが別に切り替える。
