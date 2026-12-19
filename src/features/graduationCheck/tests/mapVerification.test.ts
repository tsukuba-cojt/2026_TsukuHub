import { expect, test } from "vitest";
import { checkGraduation } from "../checkGraduation";
import { parseGradesCsv } from "../parseCsv";
import { auditTranscriptCategories } from "../curriculum/maps/transcriptAudit";
import { resolveRequirementId } from "../data/supportedDepartments";
import type { Course, RequirementId } from "../types";
import { course, CSV_HEADER, csvRow } from "./helpers";

const five = (courses: Course[], id: RequirementId = "social-sociology-24") =>
  checkGraduation(courses, id, undefined, "five-category");
const units = (courses: Course[], id?: RequirementId) =>
  five(courses, id).categories.map(c => c.earnedUnits);

test("社会学の卒論は番号優先。他主専攻・他学類の同名科目は必修にしない", () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const id = resolveRequirementId("social", "social-sociology", year)!;
    const items = ["BB29998", "BB31998", "BB48008", "ZZ99998"].map(code =>
      course(code, "卒業論文", 4, "A", year));
    const own = course("BB11998", "卒業論文（表記差）", 6, "A", year);
    expect(units(items, id)[0]).toBe(0);
    expect(units([...items, own], id)).toEqual([6, 12, 0, 0, 0]);
    expect(units([course("", "卒業論文", 6, "認", year)], id)[0]).toBe(6);
  }
});

test("研究法A/Bは各1単位、他専攻の概論・最前線は番号で専門基礎に限る", () => {
  expect(units([course("BB11932", "社会学研究法A", 1), course("BB11942", "社会学研究法B", 1),
    course("BB20001", "法学概論", 2), course("BB05011", "社会学の最前線", 1),
    course("BA91012", "社会学の最前線チュートリアル", 1), course("ZZ99999", "法学概論", 2)]))
    .toEqual([2, 0, 4, 0, 0]);
  expect(units([course("BB11011", "社会学基礎論", 2)], "social-law-24")[2]).toBe(2);
});

test("2023年度はVを除外し、関連全体と個別の上限・最低値を区別する", () => {
  for (const major of ["social-sociology", "social-law", "social-politics", "social-economics"]) {
    const old = resolveRequirementId("social", major, 2023)!;
    const revised = resolveRequirementId("social", major, 2024)!;
    const v = course("V000001", "関連", 2);
    expect(units([v], old)[4]).toBe(0);
    expect(units([v], revised)[4]).toBe(2);
    const e = course("EB11111", "関連", 28);
    expect(units([e], old)[4]).toBe(10);
    expect(units([e], revised)[4]).toBe(26);
    const a = course("AC11111", "関連", 36);
    expect(units([a], old)[4]).toBe(20);
    expect(five([a, e], revised).categories[4]).toMatchObject({ requiredUnits:12, earnedUnits:36 });
  }
});

test("医学の年度差と主専攻差。出典が異なるTOEFL演習を二重に数えない", () => {
  const old = course("HB33312", "TOEFL演習", 1, "A", 2024);
  const current = course("HB13222", "TOEFL演習", 1, "A", 2025);
  const english = course("HB13232", "学術英語", 1, "A", 2026);
  const lab = course("HB36193", "研究室実習", 15, "A", 2026);
  expect(units([old, current, english], "medicine-22")[0]).toBe(1);
  expect(units([current, english, lab], "medicine-26")[0]).toBe(1);
  expect(units([english, lab], "new-medicine-26")[0]).toBe(16);
  expect(five([], "medicine-26").summary.requiredUnits).toBe(199);
  expect(five([], "mast-25").summary.requiredUnits).toBe(124);
});

test("再履修・重複行・履修中は確定1件を優先し、不合格は加算しない", () => {
  const item = course("BB11998", "卒業論文", 6);
  const input = [{ ...item, grade:"F" as const }, item, { ...item }, { ...item, year:2025 },
    { ...item, year:2026, grade:"履修中" as const }];
  for (const rows of [input, [...input].reverse()]) {
    expect(five(rows).summary).toMatchObject({ earnedUnits:6, prospectiveUnits:6 });
  }
  expect(units([course("BB11998", "卒業論文", 6, "D")])[0]).toBe(0);
});

test("同年度KdBの同一授業は複数分類でも一度。独立した年度・番号再利用・認定を保持", () => {
  const a = { ...course("BB11998", "卒業論文", 6), equivalentCourseIds:["BB29998"] };
  const b = course("BB29998", "同一授業の架空例", 6);
  expect(units([b, a])).toEqual([6, 0, 0, 0, 0]);
  const repeat = course("BB16132", "演習", 2);
  expect(units([repeat, { ...repeat }, { ...repeat, year:2025 },
    { ...repeat, year:2026, name:"別の演習" }, { ...repeat, id:"BB16142" }])[1]).toBe(8);
  expect(five([course("", "個別認定", 2, "認"), course("", "別の認定", 2, "認")])
    .details.uncountedCourses).toHaveLength(2);
});

test("2026年度KdBのBC11861とBB41131は専門と関連にまたがっても計2単位", () => {
  const micro = course("BB41131", "ミクロ経済学", 2, "A", 2026);
  const other = { ...micro, id:"BC11861", equivalentCourseIds:["BB41131"] };
  expect(units([other, micro])).toEqual([0, 2, 0, 0, 0]);
  expect(units([micro, other], "social-economics-24")).toEqual([0, 2, 0, 0, 0]);
});

test("情報メディアでは体育2単位を満たすと別科目を共通選択へ最大2単位、専門超過は移動しない", () => {
  const sports = [1,2,3,4,5].map(i => course("210000" + i, "体育" + i, 1));
  for (const id of ["mast-23", "mast-25"] as const) {
    expect(units([...sports, course("GC50001", "専門", 40)], id)).toEqual([2,35,0,2,0]);
    const taking = { ...sports[2], grade:"履修中" as const };
    const report = five([taking, sports[0], sports[1]], id);
    expect(report.categories[3]).toMatchObject({ earnedUnits:0, prospectiveUnits:1 });
    expect(units([course("8049911", "自由科目", 1)], id)[4]).toBe(1);
    expect(five([course("", "不明", 1)], id).details.uncountedCourses).toHaveLength(1);
  }
});

test("番号未確定の既存名称・読み替えを維持し、確認済みリテラシーは他学類の同名を除く", () => {
  expect(units([course("1119102", "ファーストイヤーセミナー", 1),
    course("FA01311", "微積分1", 1), course("FA01411", "微積分2", 1),
    course("ZZ00001", "コンピュータリテラシー", 1)], "mast-25")[0]).toBe(3);
});

test("TWINS区分の有無・未知値・同一科目の異なる区分でも5分類の形式と単位を維持", () => {
  const rows = ["A", "C0", "未知", "-"].map(value =>
    csvRow("BB11998", "卒業論文", "6", "A", "2026").replace(",A,-,", ",A," + value + ","));
  const parsed = parseGradesCsv([CSV_HEADER, ...rows].join("\n"));
  expect(parsed.errors).toEqual([]);
  expect(parsed.courses.map(c => c.transcriptCourseCategory)).toEqual(["A","C0","未知",undefined]);
  const report = five(parsed.courses);
  expect(report.evaluationMode).toBe("five-category");
  expect(report.categories.map(c => c.category)).toEqual([
    "compulsory","specialized","specializedFoundation","common","related",
  ]);
  expect(report.summary.earnedUnits).toBe(6);
  // 対応表は架空の検証例だけで使う。実際のTWINS区分へ意味を割り当てない。
  const traces = rows.flatMap(row => five(parseGradesCsv(CSV_HEADER + "\n" + row).courses)
    .details.allocationTraces);
  expect(auditTranscriptCategories(traces).map(r => r.status)).toEqual(["unknown", "unknown", "unknown"]);
  expect(auditTranscriptCategories(traces, (_, raw) => raw === "未知" ? "related" : undefined)
    .map(r => r.status)).toEqual(["unknown", "unknown", "needs_review"]);
});
