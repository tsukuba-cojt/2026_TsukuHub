import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { checkGraduationWithCatalog } from "../checkGraduation";
import { categoryOrder } from "../categoryMapping";
import { resolveRequirementId, supportedDepartments } from "../data/supportedDepartments";
import { classifyUncountedCourse } from "../manualClassification";
import { decodeGradesCsv, parseGradesCsv } from "../parseCsv";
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

  // 2026 履修細則 PDF p.85, 情報科学類マップ, KdB 情報クラス。対応表を使わず構成。
  test("SSの必修54単位を全て照合し、実験Bの再履修と不足を区別する", async () => {
    const required = [
      ...["GB26403", "GB26503", "GB19948", "GB19958", "GB11964", "GB11931"].map(id => row(id, 3)),
      ...["GB19091", "GB19101", "GA15211", "GB10234", "GA15311", "GB10444", "GA15111",
        "GA18212", "GB11956", "GB10804", "GB12017", "6524102"].map(id => row(id, 2)),
      ...["GB19061", "GA18312", "1118102", "1227571", "31HG012", "31JG012", "31KG012", "31LG012",
        "6124101", "6424102"].map(id => row(id)),
      ...["2111183", "2111193", "2211263", "2211273"].map(id => row(id, 0.5)),
    ];
    const full = await run("coins-ss", 2026, required);
    expect(full.categories.map(c => c.requiredUnits)).toEqual([54, 34, 26, 1, 6]);
    expect(full.categories[0]).toMatchObject({ earnedUnits: 54, unsatisfiedRequirementCount: 0, reviewRequirementCount: 0 });
    expect(full.summary.requiredUnits).toBe(125);
    const failed = { ...required[1], grade: "D" as const };
    const missing = await run("coins-ss", 2026, [failed, ...required.filter(c => c.id !== failed.id)]);
    expect(missing.categories[0]).toMatchObject({ earnedUnits: 51, unsatisfiedRequirementCount: 1 });
    const halfShort = await run("coins-ss", 2026, required.slice(0, -1));
    expect(halfShort.categories[0]).toMatchObject({ earnedUnits: 53.5, isSatisfied: false });
    const repeated = await run("coins-ss", 2026, [failed, ...required, required[1]]);
    expect(repeated.categories[0]).toEqual(full.categories[0]);
  });

  test("GB20・30・40の16単位内数を境界の前後で確認し、総単位に再加算しない", async () => {
    const ids = ["GB20201", "GB20301", "GB20401", "GB20601", "GB30101", "GB30201", "GB30401", "GB30601", "GB40111"];
    for (const n of [7, 8, 9]) {
      const report = await run("coins-ss", 2026, ids.slice(0, n).map(id => row(id, 2)));
      expect(report.summary.earnedUnits).toBe(2 * n);
      expect(report.details.requirementItems.find(i => i.id === "select-0-included-0"))
        .toMatchObject({ minimumUnits: 16, earnedUnits: 2 * n, isSatisfied: n >= 8 });
    }
  });

  test("国際学のマップ番号と開講番号が不一致でも5分類には仮算入し、条件は保留する", async () => {
    for (const y of [2023, 2024, 2025, 2026]) {
      const result = await run("international-relations", y, ["BC50111", "BC50121", "BC50131", "BC50141"].map(id => row(id, 1, y)));
      expect(result.categories[0].earnedUnits).toBe(4);
      expect(result.details.requirementItems.slice(1, 5).map(i => requirementItemStatus(i))).toEqual(Array(4).fill("unknown"));
      expect(result.auditStatus).toBe("needs_review");
      expect(result.summary.isSatisfied).toBe(false);
    }
  });

  test("独立論文と卒業論文は同年度のときだけ特例を確認する", async () => {
    for (const year of [2025, 2026]) {
      const report = await run("international-relations", 2025, [row("BC13312", 3, year), row("BC14908", 6)]);
      for (const id of ["compulsory-0", "select-1"]) {
        expect(report.reviewRequirementIds?.includes(id)).toBe(year === 2026);
      }
    }
  });

  test("年度をまたぐ選択再履修は1回。資料不足・単位数不一致は要確認", async () => {
    const result = await run("coins-ss", 2023, [row("GB20201", 2, 2024), row("GB20201", 2), row("GB26403", 1)]);
    expect(result.categories[1].earnedUnits).toBe(2);
    expect(requirementItemStatus(result.details.requirementItems[0])).toBe("unknown");
    expect(result.reviewReasons?.join()).toContain("GB26403");
    const economics = await run("social-economics", 2026, []);
    expect(economics.auditStatus).toBe("unsupported");
    expect(economics.reviewRequirementIds).toEqual(expect.arrayContaining(["select-0", "select-10", "select-11"]));
  });

  test.each(["coins-ss-2026", "2026"])("番号一覧や年度が変わらなくても改変した%sを拒否", async name => {
    vi.stubGlobal("fetch", async (url: string) => {
      const data = JSON.parse(readFileSync("public" + url, "utf8"));
      if (url.endsWith("/" + name + ".json")) {
        if (data.credits) data.credits[0] = 99;
        else data.review = false;
      }
      return Response.json(data);
    });
    await expect(run("coins-ss", 2026, [row("GB26403", 3)])).rejects.toThrow("一致しません");
  });

  test("学類長指定範囲が未確定の専門選択と、指定候補のみの人文学は保留する", async () => {
    for (const key of ["medical-science", "humanities-history"]) {
      const report = await run(key, 2026, []);
      expect(report.details.requirementItems.some(i =>
        i.category === "specialized" && requirementItemStatus(i) === "unknown")).toBe(true);
    }
  });

  test("合成TWINS行の全角表記・引用符と不正値、Shift_JISの読込み", () => {
    expect(decodeGradesCsv(new Uint8Array([0x89, 0xc8, 0x96, 0xda]).buffer)).toBe("科目");
    const csv = [CSV_HEADER, csvRow("ＧＢ２６４０３", '"実験,A"', "３．０", "Ａ＋", "２０２６"),
      ...["1 2", "0x10", "1e2", ""].map(u => csvRow("GB26403", "実験", u, "A", "2026"))].join("\r\n");
    const parsed = parseGradesCsv(decodeGradesCsv(new TextEncoder().encode(csv).buffer));
    expect(parsed.courses).toEqual([course("GB26403", "実験,A", 3, "A+", 2026)]);
    expect(parsed.errors).toHaveLength(4);
  });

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
    expect(result.sectionNotices).toEqual([expect.stringMatching(/GA15211.*線形代数A.*1・2クラス/s)]);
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

  test("比較文化の国語I・IIとAC52を必修へ配分し、所属班は要確認とする", async () => {
    const report = await run("comparative-culture", 2023, [
      row("5102011", 1, 2023), row("5202011", 1, 2023),
      row("AC52092", 1, 2024), row("AC52102", 1, 2024),
    ]);
    expect(report.categories[0]).toMatchObject({ requiredUnits: 29, earnedUnits: 4 });
    expect(report.details.requirementItems.find(item => item.label === "国語"))
      .toMatchObject({ earnedUnits: 2, isSatisfied: true });
    expect(report.details.requirementItems.find(item => item.label === "比較文化第一専門外国語"))
      .toMatchObject({ earnedUnits: 2, requiresReview: true });
    expect(report.details.uncountedCourses).toEqual([]);
    expect(report.categories[3].earnedUnits).toBe(0);
    expect(report.sectionNotices).toEqual(expect.arrayContaining([
      expect.stringMatching(/AC52092.*比較文化第一専門外国語.*2班/s),
      expect.stringMatching(/AC52102.*比較文化第一専門外国語.*2班/s),
    ]));
  });

  test("比較文化2023の外国語は英語4単位と同一の初修外国語3＋1単位を必修にする", async () => {
    const input = ["31HB072", "31JB072", "31KB072", "31LB072", "32H2022", "32J2012", "32K2022", "32L2012"]
      .map(id => row(id, 1, 2023));
    input.push(row("3251112", 1, 2024), row("3254112", 1, 2024));
    const report = await run("comparative-culture", 2023, input);
    expect(report.categories[0].earnedUnits).toBe(8);
    expect(report.categories[3].earnedUnits).toBe(2);
    const mixed = input.map(c => c.id === "32J2012" ? row("33J1012", 1, 2023) : c);
    const partial = await run("comparative-culture", 2023, mixed);
    expect(partial.categories[0].earnedUnits).toBe(7);
    expect(partial.categories[3].earnedUnits).toBe(3);
  });

  test("必修合計の超過分を表示しても選択不足や個別必修は満たさない", async () => {
    const original = await run("coins-ss", 2026, [row("", 100)]);
    const classified = classifyUncountedCourse(original, 0, "compulsory");
    expect(classified.categories[0]).toMatchObject({
      earnedUnits: 100, isSatisfied: true,
    });
    expect(classified.categories[0].maxUnits).toBeUndefined();
    expect(classified.summary.shortageUnits).toBe(71);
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
