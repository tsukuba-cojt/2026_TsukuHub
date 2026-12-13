# サークル情報の初回投入

## 前提と実行順

1. 元のサークル用マイグレーション2本が実行済みであることを確認する。改名したコピーは再実行しない。
2. 追加の `20261209100000_circle_account_provisioning.sql` と `20261211100000_circle_owner_optional.sql` を一度ずつ適用する。
3. `tsukuba_circles_2026.sql` 全体をSupabase SQL Editorでpostgresとして実行する。アカウント発行は登録前提ではない。

今回の作業ではファイルの作成と隔離環境での検証までで、実DBへの適用・実アカウント発行は行っていない。
実DBの確認が必要な場合は、読み取り専用の `inspect_circle_schema.sql` を使う。

## 登録するデータ

受領したschema_version 2のJSON（2026年12月4日調査）の290団体、タグ312件、リンク499件。
通常289団体はdraft、解散確認済み1団体はarchived。人数不明164、公認不明37、カテゴリ不明3はNULLを維持する。
学年人数は既存トリガーで10行を作り、未確認としてNULLにする。

本体・タグ・リンクを1トランザクションで登録する。ownerは0件でもよい。専用アカウントの発行とowner登録は必要に応じて後日行う。
同じ大学・research_keyの既存団体は子データも含めてスキップし、既存の編集結果を上書きしない。
別キーで同名の団体があれば、重複候補として全体を停止する。

登録SQLはテーブル・権限・Authアカウントを作らない。
circle_initial_researchは使用しない。出典や内部メモを含む元JSON・報告書は運営がファイルで保管する。
サークル検索と詳細はSupabaseを参照する。[公開閲覧マイグレーション](../migrations/20261214100000_public_circle_read.sql)の適用後は、`published` の団体をログインなしで閲覧できる。下書きは全体管理者または対象団体の編集権限を持つアカウントで確認できる。一般ユーザーへの掲載は、対象団体の状態を `published` に変更して行う。

## 今回の登録SQLで投入したデータの削除

1. `tsukuba_circles_2026_delete_preview.sql` で対象と件数を確認する。削除は行わない。
2. 対象が正しければ `tsukuba_circles_2026_delete.sql` を実行する。末尾のCOMMITで削除を確定する。

追加マイグレーション適用後に今回の登録SQLで投入した行だけを想定する。
大学・research_key、本文、公開状態、タグ、リンク、NULLの学年人数、editorが0件であること、versionを照合する。
初回でも子行登録でversionが進むため、versionは1ではなくタグ・リンクの登録数から検査する。
変更された団体や、他の外部キー参照がある団体は保護する。
親削除で子行とownerの紐付けはCASCADE削除されるが、Authアカウントと発行対応表は残る。

このSQLは過去に別の方法で作ったテスト団体を探して削除するものではない。
その場合は実際のIDを確認し、対象を指定して別途削除する必要がある。
特定実行回のバッチIDも記録していないため、厳密な実行回単位の巻き戻しではない。

## 再生成

```powershell
node src/script/generate-circle-import-sql.mjs "C:\Users\xgzz9\Downloads\tsukuba_circles_2026_researched.json" "supabase/imports/tsukuba_circles_2026.sql"
node src/script/generate-circle-import-sql.mjs "C:\Users\xgzz9\Downloads\tsukuba_circles_2026_researched.json" "supabase/imports/tsukuba_circles_2026_delete_preview.sql" delete-preview
node src/script/generate-circle-import-sql.mjs "C:\Users\xgzz9\Downloads\tsukuba_circles_2026_researched.json" "supabase/imports/tsukuba_circles_2026_delete.sql" delete
```

生成スクリプトは列挙値・文字数・URL・日付・人数・キー重複を検証する。
今回全件空の学年別人数・所属割合・お知らせが将来のJSONに含まれた場合は、未対応の情報を落とさずエラーにする。
