# サークル情報と専用アカウントのDB構造

2026年12月11日改訂。運営が公開情報からサークル情報を登録し、後日必要に応じて各団体用アカウントを発行する。再調査・再同期は基本行わず、以後の情報管理は各サークルに任せる。

## 既存DBの定義と今回の追加

実行済みの元SQLはコミット `9730661` の2本。このブランチでは内容を変えず改名した。元の2本を実行済みなら再実行しない。

- [20261124092000_circle_management.sql](../supabase/migrations/20261124092000_circle_management.sql)：元は20261124090000。8テーブル、整合性制約、トリガー、RLS。
- [20261124093000_circle_editor_persistence.sql](../supabase/migrations/20261124093000_circle_editor_persistence.sql)：元は20261124100000。保存RPC、画像用Storage。

今回の追加は [20261209100000_circle_account_provisioning.sql](../supabase/migrations/20261209100000_circle_account_provisioning.sql)。作成と隔離環境での検証までで、実DBには未適用。

owner必須を解除する追補は [20261211100000_circle_owner_optional.sql](../supabase/migrations/20261211100000_circle_owner_optional.sql)。既存のサークル関連マイグレーション適用後に一度だけ適用する。

| 項目 | 追加SQL適用後 |
| --- | --- |
| カテゴリ・公認区分・紹介文・人数 | NULLを許可。公認区分の初期値を非公認からNULLへ変更 |
| research_key | 大学内で一意。旧データはNULL。専用アカウントとの対応に使用 |
| activity_status | active / paused / disbanded / unknown、初期値unknown |
| owner | 任意。初回情報登録時は0件でよく、専用アカウントの発行後に紐付けられる |
| 学年別人数 | 学部6・院4の10行を維持。新規の未確認人数はNULL。既存の0は変更しない |
| 保存RPCの新規作成 | 既存サークルの編集には認証済み編集権限を使用。owner登録は必須にしない |
| 発行対応表 | 非公開のcircle_account_provisionsを追加。パスワードは保存しない |

代表者確認カラム、引き渡し日時カラム、circle_initial_researchは追加しない。初回調査の元JSON・報告書はファイルで保管する。型定義はsrc/types/circle.ts。

## アカウント名とパスワード

サークル管理画面 `/:universitySlug/circles/manage` は、学食スタッフと共通のログインフォームを使う。利用者はアカウント名とパスワードを入力する。アカウント名 `tsukuba-01002` は `src/lib/circleAccount.mjs` で内部識別子 `tsukuba-01002@circle.tsukuhub.com` に変換し、Supabase Authで認証する。

認証後はユーザーIDと大学IDを使い、`circle_editors` に紐付く担当サークルを取得する。担当が1件なら共通の管理画面にその団体名を表示する。編集フォームも全団体で共通とし、保存時は取得した団体の `circle_id` を対象にする。保存RPCは対象団体への編集権限をDBで再確認する。

1. 運営が発行コマンドを実行し、prepare_circle_accountで大学・調査キー・アカウント名を予約する。
2. Auth Admin APIでランダムなパスワードのユーザーを作成する。メール送信せず、内部識別子を確認済みとして発行する。
3. 既存トリガーが所属大学・studentロールのプロフィールを作り、追加トリガーが予約とAuth UUIDを紐付ける。global_adminにはしない。
4. 初回登録SQLはサークル情報のみを登録する。専用アカウントは必要に応じて後日発行し、運営がowner権限を紐付ける。
5. 運営がアカウント名・パスワードを団体へ渡す。担当交代時は団体内で引き継ぐ。

マイグレーション実行時にはAuthユーザー・パスワードを生成しない。発行コマンドは [provision-circle-accounts.mjs](../src/script/provision-circle-accounts.mjs)。手順は [Supabase README](../supabase/README.md#サークル用アカウントの発行と情報登録)。

発行の再実行ではアカウントを再利用し、パスワードをリセットしない。通信中断時も非公開の出力ファイルとAuthのprovision_nonceが一致すれば復旧する。照合できない既存アカウントのパスワードは取得不能として報告する。パスワードは非公開のローカルファイルだけに記録し、SQL・公開DB・標準出力・Gitへ保存しない。

## 権限と対応表

circle_account_provisionsはid、university_id、research_key、account_name、内部email、display_name、user_id、circle_id、created_atを保持する。大学・調査キーの組、アカウント名、Auth UUID、サークルUUIDはそれぞれ一意。発行前のuser_idと情報登録前のcircle_idはNULL。団体削除時はcircle_idだけをNULLへ戻し、Authユーザーは残す。

RLS有効。anon/authenticatedへ対応表・予約関数のアクセスを与えず、サーバー側のサービスロールから扱う。専用ユーザーは予約した大学・調査キーの団体にだけownerとして紐付けられる。既存の一般ユーザー・管理者の権限は維持する。

通常登録と学食スタッフ登録の既存ルールは維持する。専用アカウントの例外は、サービス側が設定するapp_metadataと非公開の予約の両方が一致する場合だけ。利用者が変更できるuser_metadataだけでは例外を認めない。

## 保存と取込

本体・子テーブルの文字数、割合合計100以下、タグ各10個、大学・区分の整合性などは既存制約を維持する。任意テキストは前後空白を除き、空文字ならNULL。画像はStorageの相対パス。口コミは団体編集データに含めない。

save_circle_editor_contentはログインユーザー・大学・expected_versionを検証し、1トランザクションで保存する。新規作成は全体管理者のみで、発行済み専用アカウントがあればownerとして紐付く。ownerを用意せずに新規作成する運用は、初回登録SQLで対応する。既存行の保存ではownerを変更しない。子行の変更でも親のversionが進むため、未編集でもversionは1より大きくなる。

学年別人数はNULLと0を区別する。既存の0を未確認と推測して書き換えない。割合とmembers_countを自動計算で補完しない。NULL対応は画面接続時にも必要。

初回JSONはschema_version 2。2026年12月4日調査の290団体は人数不明164、公認不明37、カテゴリ不明3。登録SQLはアカウント発行やowner登録なしでサークル情報を登録する。同じ大学・research_keyの再実行では全データをスキップし、別キーで同名なら重複候補として停止する。

出典・別名・調査メモは元JSONとして保管し、公開文へ転記しない。登録・削除SQLの手順と対象制限は [imports README](../supabase/imports/README.md) を参照。
