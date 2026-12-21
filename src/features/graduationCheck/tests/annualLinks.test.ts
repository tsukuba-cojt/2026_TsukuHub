import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { checkGraduationWithCatalog } from "../checkGraduation";
import { categoryOrder } from "../categoryMapping";
import { resolveRequirementId, supportedDepartments } from "../data/supportedDepartments";
import { classifyUncountedCourse } from "../manualClassification";
import { parseGradesCsv } from "../parseCsv";
import { distribute } from "../allocateLinks";
import { calculateGraduationProgress } from "../progress";
import { loadAnnualLinks } from "../annualLinks";
import { gradRequirementData } from "../data/requirementDefinitions";
import { requirementItemStatus } from "../requirementStatus";
import type { Course, GradRequirement, SelectResult } from "../types";
import { course, CSV_HEADER, csvRow } from "./helpers";

const read = (name: string) => JSON.parse(readFileSync("public/data/" + name + ".json", "utf8"));
const run = (major: string, year: number, courses: Course[]) => {
  const dep = supportedDepartments.find(d => d.majors.some(m => m.key === major))!;
  const id = resolveRequirementId(dep.key, major, year)!;
  return checkGraduationWithCatalog(courses, id, "tsukuba", year);
};
const row = (id: string, unit = 1, year = 2026) => course(id, "CSVの表記", unit, "A", year);

describe("年度別の対応表からの判定", () => {
  beforeEach(() => {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => new Response(readFileSync("public" + url, "utf8"))));
  });
  afterEach(() => { vi.unstubAllGlobals(); });

  test("情報科学の両クラスを必修に対応させ、創成・知識向け番号を混ぜない", async () => {
    for (const major of ["coins-ss", "coins-is", "coins-im"]) {
      for (const codes of [
        ["GA15211", "GB10234", "GA15311", "GB10444", "GA15111", "GB11956"],
        ["GA15221", "GB10244", "GA15321", "GB10454", "GA15121", "GB11966"],
      ]) {
        const expected = [...codes, "GA18212", "GA18312"];
        const report = await run(major, 2023, [...expected, "GA15231", "GA15141", "GA18222", "GA18332"]
          .map(id => row(id, id.startsWith("GA183") ? 1 : 2, 2023)));
        const results = report.details.compulsoryResults;
        expect(results.flatMap(r => r.courses.map(c => c.id)).sort()).toEqual(expected.sort());
        expect(results.filter(r => r.passed)).toHaveLength(8);
      }
    }
  });

  test("創成の入門A・Bと数学を区別し、2026年度の開講番号を旧入学年度でも照合する", async () => {
    const report = await run("mast", 2023, [
      row("GA15231", 2), row("GA15331", 2), row("GA15131", 2), row("GA18222", 2),
      row("GA18312"), row("GC12791", 2), row("GA18212", 2),
    ]);
    expect(report.details.compulsoryResults.filter(r => r.passed).map(r => r.name))
      .toEqual(["微分積分A", "線形代数A", "情報数学A", "プログラミング入門A", "プログラミング"]);
  });

  test("知識情報システムの専攻指定、演習の各段階、休講、社会工学類開設を区別する", async () => {
    const report = await run("klis-kis", 2025, [
      row("GE50722", 1, 2025), row("GE50712"), row("GE50822"), row("GE70113"), row("GE70123"),
      row("GE11012", 2), row("GE11122", 2), row("FH60484", 2), row("FH60584"), row("GA18222", 2),
    ]);
    expect(report.details.compulsoryResults.flatMap(r => r.courses.map(c => c.id)).sort())
      .toEqual(["FH60484", "FH60584", "GE11012", "GE11122", "GE50822", "GE70113", "GE70123"]);
  });

  test("2026年細則85頁。科目区分を残し、完全一致した番号だけを必修にする", async () => {
    const title = "ソフトウェアサイエンス実験A";
    const parsed = parseGradesCsv([CSV_HEADER, ...[" GB26403 ", "gb26403", "GB26403X", "ZZ99999", ""].map(id =>
      csvRow(id, title, "3", "A", "2026").replace(",A,-,", ",A,C0,"))].join("\n"));
    expect(parsed.errors).toEqual([]);
    const result = await run("coins-ss", 2026, parsed.courses);
    expect(result.categories.map(c => c.category)).toEqual(categoryOrder);
    expect(result.details.compulsoryResults[0]).toMatchObject({ passed: true, courses: [{ id: "GB26403", transcriptCourseCategory: "C0" }] });
    expect(result.details.uncountedCourses.map(c => c.id)).toEqual(["gb26403", "GB26403X", "ZZ99999", ""]);
    expect(result.summary.earnedUnits).toBe(3);
    expect(result.needsReview).toBe(true);
    expect(result.summary.isSatisfied).toBe(false);
    expect(vi.mocked(fetch).mock.calls.filter(([url]) => String(url).includes("/links/")).map(x => x[0]))
      .toEqual(["/data/graduation/links/coins-ss-2026.json", "/data/graduation/links/2026.json"]);
  });

  test("同じ番号の所属差と開講年差。創成2025・26年細則88頁", async () => {
    const credits = [row("GC12791", 2)];
    expect((await run("mast", 2026, credits)).categories[0].earnedUnits).toBe(2);
    expect((await run("coins-ss", 2026, credits)).categories[4].earnedUnits).toBe(2);
    const report = await run("mast", 2025, [row("GC12791", 2, 2025), row("GC12791", 2), row("GC12791", 2, 2027)]);
    expect(report.details.uncountedCourses.map(c => c.year).sort()).toEqual([2025, 2027]);
    expect(report.categories[0].earnedUnits).toBe(2);
  });

  test("障害科学の心理学統計法は入学年で切り替える（2024年37頁、2025年38頁）", async () => {
    for (const year of [2024, 2025]) {
      const report = await run("disability", year, [row("CC11231", 2), row("CC11241", 2)]);
      expect(report.details.compulsoryResults.flatMap(r => r.courses.map(c => c.id)))
        .toEqual([year === 2024 ? "CC11241" : "CC11231"]);
    }
  });

  test("医学2022年91頁。年度の異なる同一ルールを使い回さず、移行者用科目を保留", async () => {
    const courses = [row("HB31141", 1, 2022), row("HB11411", 1, 2022), row("HB32122", 2, 2022)];
    const report = await run("medicine", 2022, courses);
    expect(report.requirement.enrollYear).toBe(2022);
    expect(report.catalogVerification.verifiedAcademicYears).toEqual([2022]);
    expect(report.categories.map(c => c.earnedUnits)).toEqual([1, 0, 1, 0, 0]);
    expect(report.details.compulsoryResults[0].passed).toBe(true);
    expect((await run("medicine", 2023, courses)).details.uncountedCourses).toHaveLength(3);
  });

  test("情報科学の関連追加枠は最大4単位。専門の内数は総単位に再加算しない", async () => {
    const courses = [row("GC11601", 2), row("GC12104"), row("GC12301"), row("GC12791", 2), row("GB20201", 2)];
    const a = await run("coins-ss", 2026, courses);
    const b = await run("coins-ss", 2026, [...courses].reverse());
    expect(a.summary).toEqual(b.summary);
    expect(a.summary.earnedUnits).toBe(6);
    expect(a.details.requirementItems.find(i => i.id === "select-0-included-0"))
      .toMatchObject({ earnedUnits: 2, minimumUnits: 16, isSatisfied: false });
    expect(a.details.requirementItems.find(i => i.id === "select-7")).toMatchObject({ earnedUnits: 4, maximumUnits: 4 });
  });

  test("生物学類2026年45頁。実習・実験の科目数と公開臨海実習の上限", async () => {
    const report = await run("biology", 2026, [row("EB16913"), row("EB16933", 2), row("EB61083"), row("EB71156", 2)]);
    expect(report.categories[1].earnedUnits).toBe(5);
    const satisfaction = (r: typeof report) => r.details.requirementItems.filter(i => i.courseCount).map(i => i.isSatisfied);
    expect(satisfaction(report)).toEqual([false, true]);
    const four = await run("biology", 2026, [row("EB16073"), row("EB16933", 2), row("EB61083"), row("EB71156", 2)]);
    expect(satisfaction(four)).toEqual([true, true]);
  });

  test("国際総合2026年履修ガイド23頁。独立論文の別クラスで2科目を満たさない", async () => {
    const papers = [row("BC13312", 3), row("BC13322", 3)];
    for (const count of [1, 2]) {
      const report = await run("international-relations", 2026, count === 1 ? papers : [...papers, row("BC13114", 3)]);
      expect(report.details.requirementItems.find(i => i.id === "select-1")).toMatchObject({
        earnedUnits: count * 3, isSatisfied: count === 2, courseCount: { earned: count, minimum: 2 }
      });
    }
  });

  test("2026年体育の読み替えは旧必修の不足分だけに充当", async () => {
    const report = await run("physical-education", 2025, [row("W160361", 1, 2025), row("W160361"), row("W160631")]);
    expect(report.details.compulsoryResults.slice(4, 7).map(r => r.passed)).toEqual([true, true, false]);
    expect(report.details.uncountedCourses.map(c => c.id)).toContain("W160631");
  });

  test("手動分類は重複を制限せず、個別必修を満たさない。履修中・不合格も区別", async () => {
    const courses = [row("", 1), row("", 1), course("", "履修中", 2, "履修中", 2026), course("", "不可", 3, "D", 2026)];
    let report = await run("coins-ss", 2026, courses);
    for (const category of ["compulsory", "compulsory", "specialized", "specialized"] as const)
      report = classifyUncountedCourse(report, 0, category);
    expect(report.details.uncountedCourses).toEqual([]);
    expect(report.categories[0].earnedUnits).toBe(2);
    expect(report.summary).toMatchObject({ earnedUnits: 2, prospectiveUnits: 4, isSatisfied: false });
    expect(report.details.compulsoryResults[0].passed).toBe(false);
    expect(report.details.requirementItems.filter(i => i.isManualClassification)).toHaveLength(4);
  });

  test("生物資源のEC3内数は所属コース指定がなければ保留する", async () => {
    const id = resolveRequirementId("bioresources", "bioresources", 2026)!;
    const get = async (courseKey?: string) => {
      const result = await checkGraduationWithCatalog([row("EC31011")], id, "tsukuba", 2026, { courseKey });
      return result.details.requirementItems.find(i => i.label === "所属コースのEC3専門科目");
    };
    expect((await get())?.attributeEvaluation?.unknownUnits).toBe(1);
    expect((await get("agrobiology"))?.earnedUnits).toBe(1);
    expect((await get("biochemistry"))?.earnedUnits).toBe(0);
  });

  test("細則とクラス指定の両方が確認できる線形代数Aだけを必修にする", async () => {
    const result = await run("coins-ss", 2026, [row("GA15211", 2), row("GA15241", 2)]);
    expect(result.details.compulsoryResults.find(c => c.name === "線形代数A")?.passed).toBe(true);
    expect(result.details.uncountedCourses.map(c => c.id)).toEqual(["GA15241"]);
  });

  test("対応表の取り違えを拒否する", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(read("graduation/links/coins-is-2026"))));
    await expect(run("coins-ss", 2026, [])).rejects.toThrow("一致しません");
  });

  test("同じ版IDでも必修欄の並びが異なる対応表を拒否する", async () => {
    const id = resolveRequirementId("coins", "coins-ss", 2026)!;
    const changed = structuredClone(gradRequirementData[id]);
    changed.courses.compulsory.reverse();
    await expect(loadAnnualLinks([row("GB26403")], id, 2026, changed)).rejects.toThrow("一致しません");
    expect(vi.mocked(fetch).mock.calls.map(([url]) => url))
      .toEqual(["/data/graduation/links/coins-ss-2026.json"]);
  });

  test("訂正版未反映の生物学類専門選択を判定保留にする", async () => {
    const report = await run("biology", 2024, [row("EB16913", 1, 2024)]);
    expect(report.needsReview).toBe(true);
    expect(report.summary.isSatisfied).toBe(false);
    expect(report.categories[1].isSatisfied).toBe(false);
    expect(report.categories[1].reviewRequirementCount).toBeGreaterThan(0);
    expect(report.details.requirementItems.some(item =>
      item.category === "specialized" && item.requiresReview && requirementItemStatus(item) === "unknown")).toBe(true);
  });

  test("手動分類で必修単位が足りても個別必修は満たさない", async () => {
    const original = await run("coins-ss", 2026, [row("", 100)]);
    const classified = classifyUncountedCourse(original, 0, "compulsory");
    expect(classified.categories[0]).toMatchObject({
      earnedUnits: original.categories[0].requiredUnits, isSatisfied: false,
    });
    expect(classified.categories[0].unsatisfiedRequirementCount).toBeGreaterThan(0);
    expect(classified.details.requirementItems.filter(item => !item.isManualClassification))
      .toEqual(original.details.requirementItems);
    expect(classified.summary.isSatisfied).toBe(false);
    expect(classified.categories.map(item => item.category)).toEqual(categoryOrder);
  });
});

test("2枠の配分を探索し、入力順に依存せず合算下限を評価する", () => {
  const requirement: GradRequirement = {
    header: { department: "テスト", major: "テスト", enrollYear: 2026 },
    courses: {
      compulsory: [], compulsorySumUnit: 0, selectMinimumUnit: 4,
      select: [[[], 2, 2, false, "A", 0], [[], 2, 2, false, "B", 1]],
      groups: [[0, 2, 2, "専門科目選択"], [1, 2, 2, "専門基礎科目選択"]],
      aggregateRequirements: [{ group: 0, sourceGroups: [0, 1], label: "合算", minimum: 4 }]
    },
  };
  const choice = (index: number) => ({ index, included: [], limits: [], counts: [], tracks: [] });
  const candidates = [{ course: row("X", 2), choices: [choice(0), choice(1)] }, { course: row("Y", 2), choices: [choice(0)] }];
  for (const rows of [candidates, [...candidates].reverse()]) {
    const results: SelectResult[] = requirement.courses.select.map(([codes, minimum, maximum, isExcludeRequirement, message, group]) =>
      ({ codes, minimum, maximum, isExcludeRequirement, message, group, courses: [], mapped: true }));
    for (const [c, dest] of distribute(rows, results)) results[dest.index].courses.push(c);
    const progress = calculateGraduationProgress(requirement, [], results, "five-category");
    expect(progress.summary.isSatisfied).toBe(true);
    expect(progress.requirementItems.find(i => i.id === "aggregate-0")?.earnedUnits).toBe(4);
  }
});
