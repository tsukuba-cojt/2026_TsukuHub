# サークル情報と専用アカウントのDB構造

2026年12月18日改訂。運営が公開情報からサークル情報を登録し、後日必要に応じて各団体用アカウントを発行する。再調査・再同期は基本行わず、以後の情報管理は各サークルに任せる。

## 既存DBの定義と今回の追加

実行済みの元SQLはコミット `9730661` の2本。このブランチでは内容を変えず改名した。元の2本を実行済みなら再実行しない。

- [20261124092000_circle_management.sql](../supabase/migrations/20261124092000_circle_management.sql)：元は20261124090000。8テーブル、整合性制約、トリガー、RLS。
- [20261124093000_circle_editor_persistence.sql](../supabase/migrations/20261124093000_circle_editor_persistence.sql)：元は20261124100000。保存RPC、画像用Storage。

旧方式の発行対応表を追加したのは [20261209100000_circle_account_provisioning.sql](../supabase/migrations/20261209100000_circle_account_provisioning.sql)。

owner必須を解除する追補は [20261211100000_circle_owner_optional.sql](../supabase/migrations/20261211100000_circle_owner_optional.sql)。既存のサークル関連マイグレーション適用後に一度だけ適用する。

| 項目 | 追加SQL適用後 |
| --- | --- |
| カテゴリ・公認区分・紹介文・人数 | NULLを許可。公認区分の初期値を非公認からNULLへ変更 |
| research_key | 大学内で一意。旧データはNULL。専用アカウントとの対応に使用 |
| activity_status | active / paused / disbanded / unknown、初期値unknown |
| owner | 任意。初回情報登録時は0件でよく、専用アカウントの発行後に紐付けられる |
| 学年別人数 | 学部6・院4の10行を維持。新規の未確認人数はNULL。既存の0は変更しない |
| 保存RPCの新規作成 | 既存サークルの編集には認証済み編集権限を使用。owner登録は必須にしない |
| 専用アカウント | 非公開の専用テーブルにログインIDとパスワードハッシュを保存 |

代表者確認カラム、引き渡し日時カラム、circle_initial_researchは追加しない。初回調査の元JSON・報告書はファイルで保管する。型定義はsrc/types/circle.ts。

## アカウント名とパスワード

サークル管理画面 `/:universitySlug/circles/manage` は、IDとパスワードを Edge Function `circle-management-auth` に送る。関数はサービスロールで専用RPCを呼ぶ。DBが大学とIDを照合し、bcryptでパスワードを検証する。15分以内の失敗が5回に達すると、その時点から15分間ログインを受け付けない。

| テーブル | 保持する情報 |
| --- | --- |
| `circle_auth.accounts` | サークルID、ログインID、パスワードハッシュ、認証失敗回数と制限時刻 |
| `circle_auth.sessions` | セッショントークンのSHA-256ハッシュ、サークルID、有効期限 |

ブラウザは受け取ったセッショントークンをタブ内のセッションストレージに保存する。トークンは8時間で失効する。担当団体の取得時は、DBがセッションと大学を照合する。ログアウトは現在のセッションを、パスワード再設定はその団体の全セッションを失効させる。専用テーブルは非公開で、認証・照会・ログアウトのRPCの実行権限はサービスロールに限定する。

1団体に1アカウントを割り当て、団体の削除時にはアカウントとセッションも削除する。運営は SQL Editor で発行と再設定を行う。[運用手順](../supabase/README.md#サークル用アカウントの発行と情報登録)

## 旧方式からの移行

旧発行対応表 `circle_account_provisions` と `circle_editors` で担当サークルに紐付いている有効な旧アカウントのうち、対応するbcrypt形式のIDとハッシュを移行する。対象外の団体は運営が必要に応じて発行する。旧Authセッション経由でサークル編集権限が残らないよう、既存の直接書き込み権限は全体管理者に限定する。

管理画面の「編集画面へ」から、専用セッションで担当団体の情報を取得・保存できる。DBは取得と保存の両方でセッションと団体・大学の対応を照合する。保存は全体管理者向けRPCと同じトランザクション処理を使い、バージョンが古い場合は更新競合を返す。公開状態や調査キーは全体管理者が管理する。

## サークル掲示板の投稿

[20261223100000_circle_board_posts.sql](../supabase/migrations/20261223100000_circle_board_posts.sql) で `public.circle_board_posts` を作成する。投稿の作成は、サークル管理者の専用セッションを持つ人が Edge Function `circle-management-auth` の `board_post` アクション経由で行う。関数はサービスロールで `create_circle_board_post` を呼ぶ。DB はセッションを既存のRPCと同じ式（`token_hash = digest(token, 'sha256')`、`expires_at > now()`、大学スラッグと有効状態）で照合し、`circle_id`・`university_id`・`organization_name` をセッションの担当サークルから決める。クライアントの団体名や circle_id は使わない。

学生アカウントと anon には insert / update / delete の権限もポリシーも与えない。読み取りは circles と同じく、ゲストは `is_public_circle`、ログイン中は `can_read_circle` で絞る。同じサークルからの投稿は直近24時間で20件まで（超えると `CB429`）。関連リンクとオンラインURLは http(s) だけを受け付ける。詳細と関連リンクは画面でプレーンテキストとして扱い、HTML として描画しない。画像のアップロード、投稿の編集・削除は未実装。

## 保存と取込

本体・子テーブルの文字数、割合合計100以下、タグ各10個、大学・区分の整合性などは既存制約を維持する。任意テキストは前後空白を除き、空文字ならNULL。口コミは団体編集データに含めない。

サークルのジャケット画像は Supabase Storage の `circle-images` に保存し、DBの `public.circles.image_storage_path` で団体ごとに参照する。編集画面で「デフォルト画像に戻す」を選んで保存すると参照欄がNULLになる。画像が未設定の場合や読み込めない場合は、一覧・詳細・編集画面で[共通ジャケット画像](../public/images/circle-default-jacket.webp)を表示する。

保存処理は、全体管理者または担当団体の専用セッションと、大学・expected_versionを検証し、1トランザクションで保存する。新規作成は全体管理者が行う。専用アカウントは団体情報の登録後に発行する。ownerを用意せずに新規作成する運用は、初回登録SQLで対応する。子行の変更でも親のversionが進むため、未編集でもversionは1より大きくなる。

学年別人数はNULLと0を区別する。既存の0を未確認と推測して書き換えない。割合とmembers_countを自動計算で補完しない。NULL対応は画面接続時にも必要。

初回JSONはschema_version 2。2026年12月4日調査の290団体は人数不明164、公認不明37、カテゴリ不明3。登録SQLはアカウント発行やowner登録なしでサークル情報を登録する。同じ大学・research_keyの再実行では全データをスキップし、別キーで同名なら重複候補として停止する。

出典・別名・調査メモは元JSONとして保管し、公開文へ転記しない。登録・削除SQLの手順と対象制限は [imports README](../supabase/imports/README.md) を参照。
