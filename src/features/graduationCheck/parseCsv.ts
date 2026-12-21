/**
 * TWINS 成績CSVのパース
 *
 * 列名が揃う場合は見出しを優先し、それ以外は位置で読む（参考: Mimori256/Graduation-Checker src/features/loadCSV.ts,
 * https://github.com/Mimori256/Graduation-Checker, MPL-2.0）。
 * 1行目はヘッダーとしてスキップする。
 *
 * 列位置: [2]=科目番号 / [3]=科目名 / [4]=単位数 / [7]=総合評価 / [8]=科目区分 / [9]=開講年度
 */

import Papa from "papaparse";
import type { Course, CsvRowError, Grade, ParseCsvResult } from "./types";

export function decodeGradesCsv(buffer: ArrayBuffer): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buffer);
  } catch {
    return new TextDecoder("shift_jis", { fatal: true }).decode(buffer);
  }
}

const COL_ID = 2;
const COL_NAME = 3;
const COL_UNIT = 4;
const COL_GRADE = 7;
const COL_COURSE_CATEGORY = 8;
const COL_YEAR = 9;
const MIN_COLUMNS = 10;

const VALID_GRADES: readonly Grade[] = [
  "A+",
  "A",
  "B",
  "C",
  "D",
  "P",
  "F",
  "認",
  "履修中",
];

const isGrade = (value: string): value is Grade =>
  (VALID_GRADES as readonly string[]).includes(value);

/**
 * 成績CSVのテキストを科目リストへ変換する。
 * 判定はすべてクライアント内で完結させる前提のため、この関数は副作用を持たない。
 * 不正な行は捨てずに errors へ行番号・理由付きで返す（UIがエラー表示する）。
 */
export const parseGradesCsv = (csvText: string): ParseCsvResult => {
  // 先頭のBOMを除去してからパースする
  const parsed = Papa.parse<string[]>(csvText.replace(/^\uFEFF/, ""), {
    skipEmptyLines: true, delimiter: ",",
  });

  const courses: Course[] = [];
  const errors: CsvRowError[] = [];

  const pushError = (rowNumber: number, reason: string, row: string[]) => {
    errors.push({ rowNumber, reason, raw: row.join(",").slice(0, 200) });
  };

  const header = parsed.data[0]?.map(cell => cell.normalize("NFKC").replace(/\s/g, "")) ?? [];
  const columns = [
    ["科目番号"], ["科目名"], ["単位数", "取得単位数"], ["総合評価"],
    ["科目区分", "授業区分"], ["開講年度", "履修年度"],
  ].map(names => header.findIndex(cell => names.includes(cell)));
  const named = columns.every(index => index >= 0);
  const [idCol, nameCol, unitCol, gradeCol, categoryCol, yearCol] = named ? columns :
    [COL_ID, COL_NAME, COL_UNIT, COL_GRADE, COL_COURSE_CATEGORY, COL_YEAR];
  const minimumColumns = named ? Math.max(...columns) + 1 : MIN_COLUMNS;
  const malformed = new Set(parsed.errors.map(error => error.row));
  parsed.data.forEach((row, index) => {
    // 1行目はヘッダー
    if (index === 0) return;
    const rowNumber = index + 1;

    if (malformed.has(index)) {
      pushError(rowNumber, "CSVの引用符が不正です", row);
      return;
    }
    if (row.length < minimumColumns) {
      pushError(
        rowNumber,
        `列数が不足しています（${row.length}列。${minimumColumns}列以上が必要）`,
        row
      );
      return;
    }

    const id = row[idCol].normalize("NFKC").trim();
    const name = row[nameCol].trim();
    const unitText = row[unitCol].normalize("NFKC").trim();
    const gradeText = row[gradeCol].normalize("NFKC").trim();
    const transcriptCourseCategory = row[categoryCol].trim();
    const yearText = row[yearCol].normalize("NFKC").trim();

    if (name === "") {
      pushError(rowNumber, "科目名が空です", row);
      return;
    }

    const unit = Number(unitText);
    if (!/^\d+(?:\.\d+)?$/.test(unitText) || !Number.isFinite(unit) || unit < 0) {
      pushError(rowNumber, `単位数を数値として読めません（"${unitText}"）`, row);
      return;
    }

    if (!isGrade(gradeText)) {
      pushError(
        rowNumber,
        `総合評価が不明です（"${gradeText}"。A+/A/B/C/D/P/F/認/履修中 のいずれかが必要）`,
        row
      );
      return;
    }

    const year = Number(yearText);
    if (!/^\d{4}$/.test(yearText) || !Number.isInteger(year)) {
      pushError(rowNumber, `開講年度を数値として読めません（"${yearText}"）`, row);
      return;
    }

    courses.push({
      id, name, unit, grade: gradeText, year,
      ...(transcriptCourseCategory && transcriptCourseCategory !== "-" ? { transcriptCourseCategory } : {}),
    });
  });

  return { courses, errors };
};
