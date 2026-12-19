# 卒業要件チェック

TWINS成績CSVの科目番号と開講年度で、専攻・入学年度別の対応表を検索する。
自動分類できない科目は未分類に残す。要件資料の監査が未完のため、総単位に達した場合も卒業判定は要確認とする。
[生成手順と検証結果](curriculum/LINKS.md) と [全198通りの検証レポート](curriculum/links-report.json) を参照。

## 判定パイプライン

1. `parseCsv.ts` が授業区分を保持したまま成績を読み込む。番号は両端の空白だけを除去する。
2. `data/supportedDepartments.ts` から学類・主専攻・入学年度に対応する要件IDを決める。
3. `checkGraduationWithCatalog(courses, requirementId, "tsukuba", admissionYear, studentContext?)` が
   年度別の同一授業・授業方法と対応表を読み込む。成績を使った分類はブラウザ内で完結する。
4. `annualLinks.ts` が科目番号の完全一致で要件候補を返す。対応のない年度や番号の推測は行わない。
5. `allocateLinks.ts` で再履修・同一授業・選択可能な算入先・科目数上限を処理する。
   `progress.ts` と `courseCount.ts` が確定と履修中を含む見込みを個別に集計する。
6. 5分類と未分類を表示する。内数は親要件に再加算しない。
   手動分類は表示単位に反映し、個別要件の評価からは分ける。GPAは成績原本で計算する。

要件定義は `data/requirementDefinitions.ts` と `data/requirements/` にある。
`data/gradRequirementData.ts` は生成と過去の調査用に既存の番号候補を合成する。
`tests/legacyEngine.ts` は旧実装の比較用であり画面からは呼ばない。

## 判定後のDB保存

ログイン利用者の卒業要件確認では、既存の次の接続を維持する。

```text
GraduationCheckReport
  -> buildTimetableHistoriesFromGraduationReport
  -> saveTimetableHistories
  -> timetable_histories / timetable_history_courses
```

`Course.year` はTWINS成績CSVの開講年度列から取得し、年度別履歴と各科目行の
`academic_year`として保存する。生の成績CSV自体はDBへ送信しない。

判定結果の `uncountedCourses` には、利用者がこの画面内で正しい区分へ移動できるUIを表示する。
手動分類後も5分類を再集計する。分類の記録や同意、テストモードの動作は既存の画面に従う。
対応表は静的ファイルであり、Supabaseの追加テーブルやマイグレーションは不要。

## 区分マッピング

要件データの選択科目グループ（表示名）→ TsukuHub 5区分の対応は
`categoryMapping.ts` に集約している。

| グループ表示名（要件データ） | TsukuHub区分キー | 表示名 |
| --- | --- | --- |
| （必修判定の結果） | `compulsory` | 必修科目 |
| 専門科目選択 | `specialized` | 選択科目（専門） |
| 専門基礎科目選択 | `specializedFoundation` | 選択科目（専門基礎） |
| 共通科目選択 | `common` | 選択科目（共通） |
| 関連科目選択 | `related` | 選択科目（関連） |

対応が取れないグループは `details.unmappedGroupUnits` に単位数のみ記録し、
5区分の集計には含めない。

## 対応範囲

4年制は2023〜2026年度入学、6年制の医学類（医学・新医学主専攻）は2022〜2026年度入学。
25学類等、49主専攻等を扱う。ルールID末尾の数字から適用年度を推測しない。
新しい対応先を追加する際は所属、要件定義、細則参照とマップの根拠を更新し、年度別データを再生成する。

## テスト

```sh
npm test -- annualLinks linksIntegrity
npm test
npm run build
```

新方式の検証は `tests/annualLinks.test.ts` と `tests/linksIntegrity.test.ts` を中心に行う。
旧CSVとその期待結果を参照するテストは対象外。旧エンジンの独立した回帰テストの合否は新方式の精度を示さない。

## ライセンス・帰属

このディレクトリの判定ロジックと要件データは
[Mimori256/Graduation-Checker](https://github.com/Mimori256/Graduation-Checker)
（Mozilla Public License 2.0）を基に改変したもの。MPL-2.0 はファイル単位の
コピーレフトであり、由来するファイルには MPL-2.0 のヘッダを記載している。
これらのファイルの改変版を配布する場合も MPL-2.0 の条件（ソース入手可能性の
確保・ライセンス表示の維持）に従うこと。ライセンス全文は同梱の
[LICENSE](./LICENSE) を参照。
