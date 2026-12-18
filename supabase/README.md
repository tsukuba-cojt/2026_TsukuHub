# Supabase setup

## サークル用の既存マイグレーション

ユーザーが実行済みの2本のSQLを、コミット `9730661`（`feature/connect_db`）から内容を変えずにこのブランチへ追加しました。
既存の学食関連マイグレーションと日時が衝突するため、ファイル名だけ変更しています。

| 元のファイル名 | このブランチでのファイル名 | 内容 |
| --- | --- | --- |
| `20261124090000_circle_management.sql` | [20261124092000_circle_management.sql](migrations/20261124092000_circle_management.sql) | 8テーブル、整合性制約、トリガー、RLS |
| `20261124100000_circle_editor_persistence.sql` | [20261124093000_circle_editor_persistence.sql](migrations/20261124093000_circle_editor_persistence.sql) | 編集保存RPC、画像用Storageバケット・ポリシー |

**元の2本を実行済みのDBでは、名前を変えたファイルを再実行しないでください。**
このブランチへの追加は定義を確認できるようにするためで、DBへの追加適用は行っていません。
新規DBへ適用する場合は、既存の大学・認証のマイグレーション適用後に、上表の順で実行します。

元の2本には `circle_initial_research`、`circles.research_key`、`circles.activity_status`、代表者確認用カラムは含まれません。
元のサークル用マイグレーションではownerが最低1件必要でした。追補のowner任意化マイグレーション適用後は、ownerなしで情報を登録できます。
学年別人数は0人の10行が自動作成され、子行の変更でも親のversionが進みます。
今回の追加分との違いは、[サークル設計書](../docs/circle-data-model.md#既存dbの定義と今回の追加)を参照してください。

## サークル用アカウントの発行と情報登録

追加するSQLは [20261209100000_circle_account_provisioning.sql](migrations/20261209100000_circle_account_provisioning.sql) と [20261211100000_circle_owner_optional.sql](migrations/20261211100000_circle_owner_optional.sql) です。
上記2本と既存の大学・認証マイグレーションが適用済みのDBへ、アカウント発行SQL、owner任意化SQLの順に一度ずつ適用します。
実DBへの適用・実アカウント発行は、この作業では行っていません。

このSQLは不明値のNULL保存、調査キー・活動状況、非公開の発行対応表、発行予約関数、Auth作成時の紐付け、保存RPCの変更を追加します。
サークル情報の初回登録にアカウント発行は不要です。ownerは任意で、アカウントは後日必要になった団体から発行できます。
学年分布の10行も維持し、未確認人数はNULLで保存します。既存データの0は変更しません。
代表者確認機能・調査履歴テーブルは追加しません。

ログインは学食スタッフと同じ「アカウント名＋パスワード」です。
例：`tsukuba-01002`。利用者のメールアドレスやメール認証は不要です。
Auth内部では `tsukuba-01002@circle.tsukuhub.com` のような識別子を使い、確認メール・招待メールは送りません。
サークル検索の「サークル管理者」からログインできます。ログインすると、編集権限が紐付けられた担当サークルが表示されます。

**マイグレーションだけでは、アカウント・パスワードは生成されません。**
運営用端末で、まず発行予定のアカウント名を確認します。このコマンドはネットワーク接続・アカウント作成・秘密情報の出力を行いません。

```powershell
node src/script/provision-circle-accounts.mjs --source "C:\Users\xgzz9\Downloads\tsukuba_circles_2026_researched.json"
```

実際の発行時は、サーバー専用のURL・サービスロールキーを環境変数へ設定してから、`--apply` を付けます。
ブラウザ用のVITE変数にサービスキーを設定しないでください。

```powershell
$env:SUPABASE_URL = "https://YOUR_PROJECT.supabase.co"
$env:SUPABASE_SERVICE_ROLE_KEY = "YOUR_SERVER_SERVICE_ROLE_KEY"
node src/script/provision-circle-accounts.mjs --source "C:\Users\xgzz9\Downloads\tsukuba_circles_2026_researched.json" --apply
```

上のURLとキーは説明用の仮値です。実際のプロジェクトのProject URLとサーバー用キーに置き換え、同じPowerShellで実行します。
Project URLは `https://<プロジェクト参照ID>.supabase.co` 形式で、DashboardのURLやPostgreSQL接続文字列ではありません。
新しいsecretキーは `SUPABASE_SECRET_KEY` に設定することもできます。publishable/anonキーは発行には使えません。
キーはチャットやログへ貼り付けないでください。[Supabase APIキーの説明](https://supabase.com/docs/guides/getting-started/api-keys)

接続だけを確認するコマンド（アカウント発行・予約・データ変更なし）:

```powershell
node src/script/provision-circle-accounts.mjs --check-connection
```

`connection: ok` と `provisioning_table: ok` が返れば、通信・キーのアクセス・追加テーブルの確認は成功です。
`Invalid API key` やHTTP 401が出た場合は、追加マイグレーションを適用したプロジェクトをDashboardで開き、有効なサーバー用キーとProject URLを同じプロジェクトから取得してください。
`SUPABASE_SECRET_KEY` が設定されていると、`SUPABASE_SERVICE_ROLE_KEY` より優先されます。`service_role` キーを使う場合は、同じPowerShellで `Remove-Item Env:SUPABASE_SECRET_KEY -ErrorAction SilentlyContinue` を実行してください。
`fetch failed` はDB制約のエラーとは区別し、診断版はDNSのENOTFOUND、タイムアウト、TLS証明書などの原因コードを表示します。
URL・DNS・VPN・プロキシ設定を確認し、接続確認が通ってから発行コマンドを再実行します。
TLS検証の無効化は行いません。接続設定が違う端末での症状は、ローカルの単体テストだけでは再現できません。

発行時に [Auth Admin API](https://supabase.com/docs/reference/javascript/auth-admin-createuser) を使います。
パスワードをSQLでAuthテーブルへ直接挿入する処理は設けていません。
専用アカウントの例外判定には、利用者が変更できないapp_metadataと非公開予約の両方を使います。
通常の学生登録と学食スタッフの既存登録ルールは維持します。

発行結果はGit管理対象外の `.tmp/circle-account-credentials.json` に保存します。
このファイルにはパスワードがあるため、運営だけで保管し、団体には該当するアカウント名・パスワードだけを渡します。
`--out` で別の非公開ファイルを指定できます。標準出力には作成数・再利用数・保存先のみを表示します。
同じファイルで再実行すれば既存アカウントを再利用し、パスワードはリセットしません。
通信中断時も作成時のnonceを照合して再開します。元のパスワードを確認できない既存ユーザーは取得不能と報告し、勝手に再発行しません。
内部識別子に受信箱はないため、パスワードを失った場合の再設定は運営が対応します。通常のメールによる再設定は使いません。

サークル情報を登録する場合は、[owner任意化マイグレーション](migrations/20261211100000_circle_owner_optional.sql)適用後に[登録用SQL](imports/tsukuba_circles_2026.sql)を実行します。アカウント発行前でも情報のみ登録できます。アカウント発行とowner紐付けは必要に応じて後日行います。再投入は同一キーをスキップします。
元JSON・報告書は初回調査の記録としてファイルで保持します。

隔離PostgreSQL環境での検証コマンド:

```powershell
node supabase/tests/check-circle-account-provisioning.mjs <PGliteパッケージのパス> <調査JSONのパス>
```

Authの管理APIへの実通信や実際のログインは含まない補助検証です。

## 既存DBのセットアップ

Supabase Dashboard の SQL Editor で、`migrations` 内のSQLをファイル名順に実行します。

1. `20260729090000_career_platform.sql`
2. `20260729120000_content_management.sql`
3. `20260811090000_timetable_history_and_reviews.sql`
4. `20260811121000_security_hardening.sql`
5. `20260813130000_multi_university.sql`

最後のmigrationは、筑波大学・大阪大学、大学別機能、掲載対象、全体管理者許可リスト、大学別RLSを作成し、既存データを筑波大学へ移行します。

誤分類報告の保存で `42501` が発生する場合は、既存の `class_miscategorized_report` テーブルに対して
`migrations/20261113193000_class_miscategorized_report_insert_policy.sql` をSQL Editorで実行します。
ログインユーザー本人の登録メールによるINSERTを許可します。

## Auth Hook

本番では Supabase Dashboard の **Authentication → Hooks → Before User Created** に、Postgres関数 `public.hook_restrict_signup_by_university` を設定してください。クライアントから改ざんされた大学スラッグ、登録停止中の大学、許可外メールドメインをユーザー作成前に拒否します。

ローカル環境とAuth APIの直接呼び出しにも同じ制限を適用するため、migrationは `auth.users` に検証トリガーも作成します。

## パスワード再設定

大学別・企業向け・管理者のログイン画面にある「パスワードをお忘れの方」から、Supabase Auth の再設定メールを送信できます。この機能のセットアップは Supabase Dashboard とフロントエンドのデプロイで完了します。

1. **Authentication → URL Configuration** で **Site URL** を本番の TsukuHub の URL に設定します。**Redirect URLs** に以下を追加し、`https://app.example.com` は実際の本番オリジンに置き換えます。大学を追加した場合は、大学のスラッグに対応する URL も追加します。開発用には、使用するオリジンで同じパスを登録します。Vite の標準オリジンは `http://localhost:5173` です。 [Supabase の Redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls)

   ```text
   https://app.example.com/tsukuba/auth/reset-password
   https://app.example.com/osaka/auth/reset-password
   https://app.example.com/company/auth/reset-password
   https://app.example.com/admin/auth/reset-password
   ```

2. **Authentication → Email → Templates → Reset password** を確認します。Supabase 標準の `{{ .ConfirmationURL }}` を含むテンプレートを利用できます。大学や企業のメールサービスがリンクを先に開いて失効させる場合は、下記のテンプレートに変更すると、利用者が画面で新しいパスワードを送信した時点でリンクを検証します。メール配信サービス側でリンクのクリック計測を無効にしてください。 [メールテンプレート](https://supabase.com/docs/guides/auth/auth-email-templates)・[メールリンクの有効性](https://supabase.com/docs/guides/deployment/going-into-prod#email-link-validity)

   ```html
   <h2>TsukuHubのパスワード再設定</h2>
   <p>以下のリンクから新しいパスワードを設定してください。</p>
   <p><a href="{{ .RedirectTo }}#token_hash={{ .TokenHash }}">パスワードを再設定する</a></p>
   <p>心当たりがない場合は、このメールを破棄してください。</p>
   ```

3. 一般利用者に送るには、**Authentication → Email → SMTP Settings** の **Enable custom SMTP** を有効にし、送信元アドレス・名前・SMTP 接続情報を保存します。たとえば既存のメール基盤と同じ Resend を使う場合は、認証済みドメインの送信元アドレス、ホスト `smtp.resend.com`、ポート `465`、ユーザー名 `resend`、パスワード欄に Resend API キーを入力します。応募通知の Edge Function と Auth の SMTP は個別に設定します。Supabase 標準の送信サービスはプロジェクトチームのメールアドレス宛に限られます。 [Supabase の Custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp)・[Resend の設定手順](https://resend.com/docs/send-with-supabase-smtp)

4. フロントエンドをデプロイし、登録済みのテストアカウントで再設定メールを送ります。メール内のリンクから新しいパスワードを保存し、ログイン画面で新しいパスワードが使えることを確認してください。有効期限切れや使用済みのメールリンクでは、新しい再設定メールを送信できます。

## 初期大学設定

- 筑波大学: `/tsukuba`、`u.tsukuba.ac.jp`、一般登録可、全機能公開
- 大阪大学: `/osaka`、`ecs.osaka-u.ac.jp`、一般登録停止、授業系4機能は準備中
- 全体管理者許可メール:
  - `u867137d@ecs.osaka-u.ac.jp`
  - `s2412438@u.tsukuba.ac.jp`

許可メールは登録停止と大学ドメイン制限を越えて登録できますが、存在しない大学や停止中の大学には登録できません。

## RLS統合テスト

ローカルSupabase起動後、次を実行します。テストデータはトランザクション末尾でロールバックされます。

```bash
docker exec -i supabase_db_2026_TsukuHub \
  psql -U postgres -d postgres < supabase/tests/multi_university_rls.sql
```

## ローカル管理者

ローカル開発用の `s9999999@u.tsukuba.ac.jp` は `global_admin` のまま維持します。本番用migrationではこのユーザーを作成しません。管理画面は `/admin`、大学画面は大学ごとのURLからログインしてください。

## 応募通知メール

管理画面の求人登録・編集で募集者メールアドレスを設定します。連絡先は管理者だけが閲覧できる `internship_recruiter_contacts` に保存します。応募を保存した後、画面から `send-application-notification` を呼び出し、募集者へResendで通知します。返信先は応募者のメールです。

送信失敗でも応募は保存されます。応募完了画面の再送ボタンはメール通知だけを再試行します。送信済みの記録とResendの冪等キーにより、再送時の重複送信を防ぎます。送信済みはResend APIの受付成功を表し、受信箱への配達確認とは区別します。

必要なEdge Function secrets: `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `APPLICATION_SUPABASE_ANON_KEY`, `APPLICATION_SUPABASE_SERVICE_ROLE_KEY`。後者2つには対象プロジェクトの有効なキーを設定します。秘密鍵をフロントエンドの環境変数に設定しないでください。関数は `auth.getUser` で認証し、応募者本人の応募だけを送信できます。

追加migrationは `20261023090000_internship_recruiter_contacts.sql` と `20261023100000_application_email_notifications.sql` です。旧 `company_contact_email` が存在する場合は、既存の連絡先を引き継ぎます。

```bash
supabase functions deploy send-application-notification --use-api
npx deno test --allow-env --allow-net supabase/functions/send-application-notification/index_test.ts
npm test
npm run build
```


応募者の入力したメールアドレスにも応募受付メールを送信します。企業向け通知と独立して送信履歴を管理し、再送時は未送信分だけを送ります。`20261115090000_application_confirmation_emails.sql` を適用後、`send-application-notification` を再デプロイしてください。

## 企業向け採用管理

`20261115100000_company_portal.sql` を適用し、フロントエンドをデプロイします。
Supabase Auth の Redirect URLs に本番オリジンの `/company/login` を追加してください。メール認証は有効のまま利用します。

1. 全体管理者が `/admin/company-access` で対象求人と担当者のメールアドレスを登録します。既存の募集者通知メール設定とは独立しています。
2. 担当者に `/company/login` のURLを案内します。初回は同画面からアカウントを登録し、確認メールでメール認証を完了してからログインします。既存アカウントも利用できます。担当者追加時の案内メールは自動送信されません。
3. `/company` で担当求人への応募を検索・絞り込み、詳細で応募フォームの内容と連絡先を確認できます。選考状況の更新は学生の応募一覧にも反映されます。選考状況の更新メールは送信しません。
4. 担当者の権限を解除すると、次のAPIリクエストから閲覧・更新できなくなります。

権限は求人単位です。同じ企業の複数求人を担当する場合はそれぞれ登録してください。メール認証済みのAuthユーザーと登録メールアドレスをDB側で照合します。企業専用の新規アカウントに学生プロフィールや大学アクセス権限は付与しません。管理者メモは企業向けAPIに含めません。企業は辞退済みの応募を変更できません。

権限の回帰テストは `psql "$DATABASE_URL" -f supabase/tests/company_portal.sql` で実行します。テスト用DBで実行してください。テストデータはロールバックされます。

### 選考メモ・面接予定・応募管理の拡張

`20261115110000_company_recruiting_workflow.sql` と `20261115111000_company_review_conflict_status.sql` を順に適用すると、企業担当者は応募詳細で選考メモ、お気に入り、次の対応と期限、面接日時・URLを保存できます。同じ求人の担当者間で共有され、学生や他社からは参照できません。メモの競合時は上書きを拒否し、入力内容を保持して再読み込みを案内します。競合には自動再試行されない `PT409`（HTTP 409）を使用します。

選考状況・メモ・予定の更新履歴に日時と操作した担当者のメールアドレスを記録します。履歴の記録は今回のマイグレーション適用後の企業画面からの更新が対象です。管理者画面からの変更・過去の変更は遡って記録しません。

企業ダッシュボードは求人別集計、選考状況別集計、今後の面接予定と、卒業予定年・複数キーワード・お気に入り・対応期限による絞り込み、並び替え、20件ごとのページ切り替えに対応します。絞り込み条件はURLに保持され、応募詳細から一覧に戻った際も維持されます。対応期限は日本時間の今日まで、かつ選考継続中の応募を対象とします。面接日時も日本時間で入力・表示します。

CSV出力は絞り込み後の全件が対象です。UTF-8 BOM付きで出力し、数式として解釈される値を無効化します。選考メモ・応募の自由記述・面接URLはCSVには含みません。「連絡メールを作成」はメールアプリで下書きを開きます。メールの自動送信や学生への面接通知・カレンダー連携は行いません。
