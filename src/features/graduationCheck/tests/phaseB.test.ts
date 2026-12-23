import { parseGradesCsv } from "../parseCsv";
import { MemoryRouter } from "react-router-dom";
import GraduationCheckDetailView from "../../../components/class/GraduationCheckDetailView";
import UnclassifiedCourseFeedback from "../../../components/class/UnclassifiedCourseFeedback";
import { evaluateAllocation } from "../checkGraduation";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProvisionalCourses } from "../../../components/class/ProvisionalCourses";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkGraduationWithCatalog } from "../checkGraduation";
import { resolveRequirementId, supportedDepartments } from "../data/supportedDepartments";
import { allocateLinks } from "../allocateLinks";
import { classifyUncountedCourse, reclassifyProvisional } from "../manualClassification";
import type { Course, GradRequirement, GraduationStudentContext } from "../types";
import type { Link, Missing } from "../annualLinks";
import { course } from "./helpers";

const dir = "public/data/graduation/links/";
const read = (file: string) => JSON.parse(readFileSync(dir + file + ".json", "utf8"));
const dictionaries = new Map([2022, 2023, 2024, 2025, 2026].map(year => [year, read(String(year))]));
const run = (major: string, admission: number, codes: string[], year = 2026, context?: GraduationStudentContext) => {
  const dep = supportedDepartments.find(d => d.majors.some(m => m.key === major))!;
  const id = resolveRequirementId(dep.key, major, admission)!;
  const dict = dictionaries.get(year);
  const rows = codes.map(code => {
    const index = dict.ids.indexOf(code);
    expect(index, code).toBeGreaterThanOrEqual(0);
    return course(code, "成績上の表示名", dict.credits[index], "A", year);
  });
  return checkGraduationWithCatalog(rows, id, "tsukuba", admission, context);
};

vi.mock("../../../components/class/useReviewedCourseCodes", () => ({
  useReviewedCourseCodes: () => new Set<string>(),
}));
vi.mock("../../../components/auth/authContextValue", () => ({ useAuth: () => ({ user: null }) }));
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) => new Response(readFileSync("public" + url, "utf8")));
});
afterEach(() => { vi.unstubAllGlobals(); });

const en = ["31HA012", "31JA012", "31KA012", "31LA012"];
const de = ["32H1012", "32J1012", "32K1012", "3251112"];
const fr = ["33H1012", "33J1012", "33K1012", "3351112"];
const units = (r: Awaited<ReturnType<typeof run>>) => r.categories.map(c => c.earnedUnits);

test("比文2023・別班と別構成、春秋、旧入学者、AC53をすべての対象開講年で確認", async () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const same = await run("comparative-culture", 2023, ["AC52072", "AC52092", "AC67002", "AC67022"], year);
    expect(units(same)).toEqual([1, 1, 0, 0, 0]);
    const excluded = same.details.uncountedCourses;
    expect(excluded.map(c => c.id)).toEqual(["AC52092", "AC67022"]);
    for (const c of excluded) expect(same.details.allocationTraces.find(t => t.course === c)).toMatchObject({
      status: "excluded", notice: expect.stringContaining("重複"),
    });
    const full = await run("comparative-culture", 2023, ["AC52092", "AC52102", "AC67002", "AC67012", "AC53122", "AC52062"], year);
    expect(units(full)).toEqual([2, 2, 1, 0, 0]);
    expect(full.details.allocationTraces.find(t => t.course.id === "AC52092")?.status).toBe("personal");
    expect(full.details.allocationTraces.find(t => t.course.id === "AC52062")?.status).toBe("excluded");
  }
});

test("人文は異なる2言語。人間は英語以外の同一言語3構成のみ", async () => {
  for (const ids of [[...en, ...de], [...fr, ...de], [...de, ...fr].reverse()]) {
    expect(units(await run("humanities-philosophy", 2023, ids))[0]).toBe(8);
  }
  expect(units(await run("humanities-philosophy", 2023, [...de, ...fr, ...en])).slice(0, 4)).toEqual([8, 0, 0, 4]);
  expect(units(await run("psychology", 2026, [...en, de[0], fr[1], de[2]]))[0]).toBe(6);
});

test("生物関連Cの1言語上限と例外認定を単位数とは別に判定", async () => {
  const six = await run("biology", 2024, [...en, "31HA022", "31JA022"]);
  expect(units(six)[4]).toBe(4);
  const item = (r: typeof six) => r.details.requirementItems.find(i => i.label.includes("関連科目C"));
  expect(item(six)).toMatchObject({ earnedUnits: 4, isSatisfied: true });
  const mixed = await run("biology", 2024, [...en.slice(0, 2), ...de.slice(0, 2)]);
  expect(item(mixed)).toMatchObject({ earnedUnits: 4, isSatisfied: false });
  expect(item(await run("biology", 2025, de))?.isSatisfied).toBe(false);
  expect(item(await run("biology", 2025, de, 2026, { approvedLanguage: "32" }))?.isSatisfied).toBe(true);
});

test("体育は各段階の春・秋を区別し、発展の通年と学期完結は重ねない", async () => {
  const pe = ["2111183", "2111193", "2211263", "2211273"];
  expect(units(await run("japanese-culture", 2023, [pe[0], "2111123", ...pe.slice(2)]))[0]).toBe(1.5);
  for (const extra of [["2313283", "2313293"], ["2314283"], ["2313283", "2314283"]])
    expect(units(await run("japanese-culture", 2023, [...pe, ...extra]))[0]).toBe(3);
  const english = ["2161403", "2261343"];
  expect(units(await run("japanese-culture", 2023, english, 2026, { englishPe: true }))[0]).toBe(1);
  expect(units(await run("japanese-culture", 2023, english, 2026, { englishPe: false }))[0]).toBe(0);
  expect(units(await run("japanese-culture", 2026, ["2505373", "2111193"], 2026, { autumn: true }))[0]).toBe(1);
});

test("JEのレベルを混在させず、旧科目の取得者を新番号に重ねない", async () => {
  const mixed = await run("japanese-art", 2023, ["3920132", "3920242", "3920832"]);
  expect(units(mixed)[0]).toBe(3);
  const report = await checkGraduationWithCatalog([course("3920112", "旧", 2), course("3920132", "新", 2, "A", 2024)],
    mixed.requirement.id, "tsukuba", 2023);
  expect(units(report)[0]).toBe(2);
  expect(report.details.allocationTraces.find(t => t.course.id === "3920132")?.status).toBe("excluded");
});

test("総学・専門語学・コース・日本語母語・卒業研究開始時の条件", async () => {
  const codes = ["1130012", "1228301"];
  expect(units(await run("comparative-culture", 2026, codes, 2026, { transition: true }))[0]).toBe(2);
  expect(units(await run("comparative-culture", 2026, codes, 2026, { transition: false }))[0]).toBe(0);
  expect(units(await run("bioresources", 2023, ["EC13112", "EC13122", "EC14112", "EC14122"]))[0]).toBe(4);
  expect(units(await run("bioresources", 2023, ["EC14112"], 2026, { courseKey: "biochemistry" }))[0]).toBe(0);
  expect(units(await run("bioresources-interdisciplinary", 2025, en, 2026,
    { nativeJapanese: true, firstLanguage: "31" }))[0]).toBe(4);
  expect(units(await run("bioresources-interdisciplinary", 2025, en))[0]).toBe(0);
  const ss = await run("coins-ss", 2023, ["GB19948", "GB19958"]);
  expect(units(ss)[0]).toBe(6);
  expect(ss.sectionNotices?.join()).toContain("卒業研究開始");
});

test("専門英語等は主専攻と年度を保持", async () => {
  expect(units(await run("esys-ies", 2024, ["FG18112", "FG20232", "FG40232"]))[0]).toBe(2);
  expect(units(await run("physical-education", 2023, ["W862102", "W862202"]))[0]).toBe(1);
  expect(units(await run("biology", 2023, ["EB12122", "EB12222"], 2023))[0]).toBe(1);
  expect(units(await run("applied-physics", 2023, ["FF30051", "FF20061"]))[0]).toBe(1);
});

const choice = (index: number) => ({ index, included: [], limits: [], counts: [], tracks: [] });
const requirement: GradRequirement = {
  header: { department: "テスト", major: "テスト", enrollYear: 2026 },
  courses: {
    compulsory: ["必修A::1", "必修B::1"], compulsorySumUnit: 2, selectMinimumUnit: 2,
    select: [[[], 1, 1, false, "専門", 0], [[], 1, 1, false, "基礎", 1]],
    groups: [[0, 1, 1, "専門科目選択"], [1, 1, 1, "専門基礎科目選択"]],
  },
};
const row = (id: string) => course(id, id, 1);
const allocate = (items: [Course, Link | Missing][], def = requirement) => allocateLinks(new Map(items), def);
test("複数必修、必修と選択、選択同士は固定分を考慮し、候補なし・対象外を区別", () => {
  const items: [Course, Link | Missing][] = [
    [row("A"), { slot: 0, alternativeSlots: [1], choices: [] }],
    [row("B"), { slot: 0, label: "必修A", choices: [] }],
    [row("C"), { slot: 1, choices: [choice(0)] }],
    [row("D"), { choices: [choice(0), choice(1)] }],
    [row("E"), "ambiguous"], [row("F"), "excluded"],
  ];
  for (const order of [items, [...items].reverse()]) {
    const r = allocate(order);
    expect(r.compulsoryResults.map(x => x.courses[0].id)).toEqual(["B", "A"]);
    expect(r.selectResults.map(x => x.courses[0].id)).toEqual(["C", "D"]);
    expect(r.allocationTraces.filter(t => t.status === "provisional")).toHaveLength(3);
    expect(r.allocationTraces.find(t => t.course.id === "E")?.status).toBe("unclassified");
    expect(r.allocationTraces.find(t => t.course.id === "F")?.status).toBe("excluded");
  }
});

test("発展の集中0.5を通年の半分に合算しない。再履修・不合格・履修中を区別", () => {
  const full: Link = { slot: 0, label: "体育", activity: "annual", member: 4, choices: [] };
  const intensive: Link = { ...full, member: undefined, activity: "intensive" };
  const half = (name: string) => course(name, name, 0.5);
  const rows: [Course, Link][] = [[half("A"), full], [half("B"), intensive]];
  expect(allocate(rows).compulsoryResults[0].passed).toBe(false);
  rows.push([course("C", "C", 0.5, "履修中"), intensive], [course("B", "B", 0.5, "D"), intensive]);
  expect(allocate(rows).compulsoryResults[0].passed).toBe(true);
});

test("同一区分内の暫定配分を変更した際に旧配分だけを置換し、先の手動分類も保持", async () => {
  const original = structuredClone(await run("japanese-culture", 2026, ["1207011", "1401011", "6128011"]));
  const manual = classifyUncountedCourse(original, 0, "related");
  const provisional = manual.details.allocationTraces.find(t => t.status === "provisional")!;
  expect(provisional.selectCandidates).toHaveLength(2);
  expect(provisional.decision).toContain("不足");
  const html = renderToStaticMarkup(createElement(ProvisionalCourses, { report: manual, onClassify: () => {} }));
  expect(html).toContain("暫定計上");
  expect(html).toContain("1207011");
  expect(html).toContain("他の候補");
  expect(html).toContain("分類を変更");
  const changed = reclassifyProvisional(manual, provisional.course, "specialized");
  expect(units(changed)).toEqual([0, 1, 0, 1, 1]);
  expect(units(original)).toEqual([0, 0, 0, 2, 0]);
  expect(changed.details.allocationTraces.filter(t => t.manual)).toHaveLength(2);
  expect(changed.summary.isSatisfied).toBe(false);
  expect(changed.auditStatus).toBe(original.auditStatus);
});

test("PC-06・11・13・14・15の年度差・異なる構成・内数を維持", async () => {
  const mechanics = await run("esys-eme", 2024, ["FCB1241", "FCB1261"], 2024);
  expect(mechanics.details.uncountedCourses.map(c => c.id)).toEqual(["FCB1261"]);
  const biology = await run("biology", 2023, ["EB13114", "EB13214"], 2023);
  expect(biology.details.compulsoryResults.find(r => r.name === "科学コミュニケーション")?.passed).toBe(false);
  for (const [year, ids] of [[2023, ["FG29948", "FG29958"]], [2024, ["FG19208", "FG19218"]]] as const) {
    expect(units(await run("esys-eme", 2023, [...ids], year))[0]).toBe(8);
  }
  const law = await run("social-law", 2023, ["BB22001", "BB22031", "BC11711", "BC11721"], 2023);
  expect(law.details.selectResults.flatMap(r => r.minimumIncludedResults ?? [])
    .flatMap(r => r.courses.map(c => c.id)).sort()).toEqual(["BB22001", "BB22031"]);
  const psych = await run("psychology", 2023, ["CC11231", "CC11241", "CC11283", "CC11293"], 2023);
  expect(psych.details.allocationTraces.map(t => t.assigned.kind)).toEqual(["compulsory", "compulsory", "compulsory", "select"]);
});

test("秋のセミナーは指定番号、編入限定は本人属性を確認", async () => {
  const seminar = await run("earth-interdisciplinary", 2026, ["1111302", "1109502"], 2026,
    { autumn: true, autumnSeminar: "1111302" });
  expect(units(seminar)[0]).toBe(1);
  expect(seminar.details.uncountedCourses.map(c => c.id)).toEqual(["1109502"]);
  const transfer = await run("medicine", 2024, ["1228211"], 2026, { transfer: false });
  expect(transfer.details.allocationTraces[0].status).toBe("excluded");
});

test("小区分が同点なら内数に寄与する候補、次に根拠の強い候補を使う", () => {
  const def = structuredClone(requirement);
  def.courses.select[1][6] = { minimumIncludedUnits: [{ minimum: 1, label: "指定", codes: ["Y"] }] };
  const included = allocate([[row("Y"), { choices: [choice(0), { ...choice(1), included: [0] }] }]], def);
  expect(included.selectResults[1].minimumIncludedResults?.[0].courses).toHaveLength(1);
  const strong = allocate([[row("Y"), { choices: [choice(0), { ...choice(1), strength: 1 }] }]]);
  expect(strong.selectResults[1].courses).toHaveLength(1);
});

test("必修と選択の競合では固定分を動かさず、仮配分と見込みを別々に評価", () => {
  const flexible: Link = { slot: 0, choices: [choice(0)] };
  const a = row("A");
  const b = course("B", "履修中の必修", 1, "履修中");
  const r = allocate([[a, flexible], [b, { slot: 0, choices: [] }]]);
  expect(r.allocationTraces.find(t => t.course === a)).toMatchObject({
    status: "provisional", assigned: { kind: "compulsory" },
  });
  const fixed = row("C");
  const changed = allocate([[a, flexible], [fixed, { slot: 0, choices: [] }]]);
  expect(changed.selectResults[0].courses).toEqual([a]);
  expect(changed.compulsoryResults[0].courses).toEqual([fixed]);
});

test("別班の固定必修を優先し、同一構成の可変科目は有効な別枠に配分する", () => {
  const def = structuredClone(requirement);
  def.courses.compulsory = ["必修A::2", "必修B::2"];
  const fixed = row("Z");
  const flexible = row("A");
  const both = row("B");
  const input: [Course, Link][] = [
    [flexible, { slot: 0, member: 0, choices: [choice(0)] }],
    [both, { slot: 0, member: 0, alternativeSlots: [1], choices: [] }],
    [fixed, { slot: 0, member: 0, choices: [] }],
  ];
  for (const rows of [input, [...input].reverse()]) {
    const r = allocate(rows, def);
    expect(r.compulsoryResults.map(x => x.courses)).toEqual([[fixed], [both]]);
    expect(r.compulsoryResults.every(x => !x.passed)).toBe(true);
    expect(r.selectResults[0].courses).toEqual([flexible]);
  }
});

test("比文2023のAC52092とAC52102は全開講年で必修2単位、通知は所属2班の確認", async () => {
  const id = resolveRequirementId("comparative-culture", "comparative-culture", 2023)!;
  for (const year of [2023, 2024, 2025, 2026]) {
    const report = await checkGraduationWithCatalog([
      course("AC52092", "専門英語I-A", 1, "A", year),
      course("AC52102", "専門英語I-B", 1, "A", year),
    ], id, "tsukuba", 2023);
    expect(units(report)).toEqual([2, 0, 0, 0, 0]);
    expect(report.details.uncountedCourses).toEqual([]);
    expect(report.details.allocationTraces.map(t => t.status)).toEqual(["personal", "personal"]);
    expect(report.sectionNotices).toHaveLength(2);
    for (const code of ["AC52092", "AC52102"])
      expect(report.sectionNotices?.some(s => s.includes(code) && s.includes("必修に1単位を計上済み") && s.includes("2班"))).toBe(true);
  }
});

test("人間学群12経路で同一・異言語の文化Aを共通選択へ配分する", async () => {
  for (const major of ["education", "psychology", "disability"]) {
    for (const admission of [2023, 2024, 2025, 2026]) {
      for (let offering = admission; offering <= 2026; offering++) {
        const report = await run(major, admission, [...de, fr[3]], offering);
        expect(units(report)).toEqual([3, 0, 0, 2, 0]);
        expect(report.details.uncountedCourses).toEqual([]);
        expect(report.details.allocationTraces.find(t => t.course.id === fr[3])?.assigned)
          .toMatchObject({ kind: "select", category: "common" });
      }
    }
  }
  const unknown = await run("psychology", 2026, [...de.slice(0, 2), fr[3]]);
  expect(unknown.details.uncountedCourses).toEqual([]);
  expect(units(unknown)[3]).toBe(1);
});

test("比較文化の取得済み別班を詳細に表示し、手動分類で集計へ加えられる", async () => {
  const report = await run("comparative-culture", 2023, ["AC52072", "AC52092", "AC67002", "AC67022"], 2023);
  const html = renderToStaticMarkup(createElement(MemoryRouter, {}, createElement(GraduationCheckDetailView, {
    report, onBack: () => {}, disableDatabase: true,
  })));
  expect(html).toContain("算入対象外科目");
  expect(html).toContain("AC52092");
  expect(html).toContain("AC67022");
  expect(html).toContain("同じ構成科目の別班・同時期の重複");
  const form = renderToStaticMarkup(createElement(UnclassifiedCourseFeedback, {
    report, onClassify: () => {}, disableDatabase: true, guest: true,
  }));
  expect(form).toContain("AC52092");
  expect(form).toContain("AC67022");
  const classified = classifyUncountedCourse(classifyUncountedCourse(report, 0, "compulsory"), 0, "specialized");
  expect(units(classified)).toEqual([2, 2, 0, 0, 0]);
  expect(classified.details.uncountedCourses).toEqual([]);
  expect(classified.details.compulsoryResults.find(r => r.name === "比較文化第一専門外国語")?.passed).toBe(false);
  expect(classified.details.selectResults[0].courses.map(c => c.id)).toEqual(["AC67002"]);
});

test("暫定再配分では先に確定した手動分と新しい手動分を区分の不足に反映する", async () => {
  const empty = await run("japanese-culture", 2026, []);
  const manual = course("MANUAL", "手動", 1, "A", 2026);
  const ambiguous = course("FLEX", "共通・関連候補", 1, "A", 2026);
  const other = course("OTHER", "専門候補", 1, "A", 2026);
  const matches = new Map<Course, Link | Missing>([
    [manual, "ambiguous"], [ambiguous, { choices: [choice(11), choice(15)] }],
    [other, { choices: [choice(1), choice(6)] }],
  ]);
  const source = { ...empty.allocationSource!, matches };
  const report = { ...empty, allocationSource: source, ...evaluateAllocation(source, empty.requirement.id, 2026) };
  const assigned = (r: typeof empty, c: Course) => r.details.allocationTraces.find(t => t.course === c)?.assigned;
  expect(assigned(report, ambiguous)).toMatchObject({ category: "common" });
  const corrected = classifyUncountedCourse(report, 0, "common");
  expect(assigned(corrected, ambiguous)).toMatchObject({ category: "related" });
  expect(corrected.details.requirementItems.find(r => r.id === "select-11")?.isSatisfied).toBe(false);
  const reclassified = reclassifyProvisional(corrected, other, "specialized");
  expect(assigned(reclassified, ambiguous)).toMatchObject({ category: "related" });
  expect(assigned(reclassified, manual)).toMatchObject({ category: "common", ruleIndex: -1 });
  expect(assigned(reclassified, other)).toMatchObject({ category: "specialized", ruleIndex: -1 });
  expect(units(reclassified)).toEqual([0, 1, 0, 1, 1]);

  const taking = { ...manual, grade: "履修中" as const };
  const options = new Map<Course, Link | Missing>([
    [ambiguous, { choices: [choice(11), choice(15)] }], [taking, "ambiguous"],
  ]);
  const takingSource = { ...source, matches: options };
  const takingReport = { ...empty, allocationSource: takingSource, ...evaluateAllocation(takingSource, empty.requirement.id, 2026) };
  expect(assigned(classifyUncountedCourse(takingReport, 0, "common"), ambiguous)).toMatchObject({ category: "common" });
});

test("暫定を手動分類しても同一科目の別年度の履修を自動集計に復活させない", async () => {
  const requirementId = resolveRequirementId("japanese-culture", "japanese-culture", 2025)!;
  const report = await checkGraduationWithCatalog([
    course("1207011", "先の修得", 1, "A", 2025),
    course("1207011", "同じ科目の別年度履修", 1, "A", 2026),
    course("1401011", "別の暫定科目", 1, "A", 2026),
  ], requirementId, "tsukuba", 2025);
  const provisional = report.details.allocationTraces.find(t => t.course.year === 2025)!;
  const changed = reclassifyProvisional(report, provisional.course, "specialized");
  const another = changed.details.allocationTraces.find(t => t.course.id === "1401011")!;
  const changedAgain = reclassifyProvisional(changed, another.course, "related");
  for (const r of [changed, changedAgain]) {
    expect(r.details.uncountedCourses.map(c => c.year)).toEqual([2026]);
    expect(r.details.allocationTraces.find(t => t.course.year === 2026 && t.course.id === "1207011"))
      .toMatchObject({ status: "excluded", notice: expect.stringContaining("再履修") });
    expect(r.summary.earnedUnits).toBe(2);
  }
});

test("人間学群の応用・実践は必修と同じ言語でも算入し、必修3構成とは区別する", async () => {
  const report = await run("psychology", 2026, [...de.slice(0, 3), "3260012", "3270002", "3360012", "3672002"]);
  expect(units(report)).toEqual([3, 0, 0, 4, 0]);
  expect(report.details.uncountedCourses).toEqual([]);
  const unknown = await run("psychology", 2026, [...de.slice(0, 2), fr[0], fr[3]]);
  expect(units(unknown)[3]).toBe(2);
});

test("人間学群で英語と日本語の対象表示が異なる初修科目を推測で算入しない", async () => {
  const questioned = ["3251622", "32H7022", "32J7022", "32K7022"];
  const report = await run("psychology", 2023, [...de.slice(0, 3), ...questioned], 2023);
  expect(units(report)).toEqual([3, 0, 0, 0, 0]);
  expect(report.details.uncountedCourses.map(c => c.id)).toEqual(questioned);
});

test("明示対象外と本人条件不一致には除外理由を付ける", async () => {
  const report = await run("medicine", 2026, ["6128011", "5108091"], 2026, { transition: false });
  expect(report.details.allocationTraces).toHaveLength(2);
  for (const t of report.details.allocationTraces)
    expect(t).toMatchObject({ status: "excluded", notice: expect.any(String) });
});

test("第四段階の合成CSVで比文2023の必修・専門基礎・共通・関連と履修状態を照合", async () => {
  const id = resolveRequirementId("comparative-culture", "comparative-culture", 2023)!;
  const csv = [
    "科目番号,科目名,単位数,総合評価,科目区分,開講年度",
    "AC52092,専門英語I-A,1,P,,2024",
    "AC52102,専門英語I-B,1,P,,2024",
    "AC53122,専門英語II-1,1,B,,2024",
    "AC67002,卒業論文基礎演習I,1,A,,2024",
    "AC67012,卒業論文基礎演習II,1,履修中,,2024",
    "1207011,総合科目,1,P,,2024",
    "EE11151,地球環境学1,1,B,,2024",
    "AC53132,専門英語II-2,1,F,,2024",
    "AC53132,単位欄のエラー,不明,A,,2024",
  ].join("\r\n");
  const { courses, errors } = parseGradesCsv(csv);
  expect(courses).toHaveLength(8);
  expect(errors.map(e => e.rowNumber)).toEqual([10]);
  const report = await checkGraduationWithCatalog(courses, id, "tsukuba", 2023, undefined, errors.length);
  expect(report.details.uncountedCourses).toEqual([]);
  expect(units(report)).toEqual([2, 1, 1, 1, 1]);
  expect(report.categories.map(c => c.prospectiveUnits)).toEqual([2, 2, 1, 1, 1]);
  expect(report.details.allocationTraces.filter(t => t.course.id.startsWith("AC52"))
    .every(t => t.assigned.kind === "compulsory" && t.status === "personal")).toBe(true);
  expect(report.reviewReasons?.join()).toContain("CSVの1行");
});

test("MASTのGC27701は専門基礎、GB22621の同一開講は専門・関連の候補として配分", async () => {
  const id = resolveRequirementId("mast", "mast", 2024)!;
  const base = [
    course("GC27701", "ACPC連携講座: ライブ・コンテンツ論", 2, "A", 2025),
    course("GB22621", "情報可視化", 2, "履修中", 2026),
  ];
  const report = await checkGraduationWithCatalog(base, id, "tsukuba", 2024);
  expect(units(report)).toEqual([0, 0, 2, 0, 0]);
  expect(report.categories[1].prospectiveUnits + report.categories[4].prospectiveUnits).toBe(2);
  expect(report.details.uncountedCourses).toEqual([]);
  const viz = report.details.allocationTraces.find(t => t.course.id === "GB22621")!;
  expect(viz.status).toBe("provisional");
  expect(viz.selectCandidates.map(t => t.category)).toEqual(["specialized", "related"]);

  const crossList = course("GC54091", "情報可視化", 2, "A", 2026);
  const duplicate = await checkGraduationWithCatalog([...base, crossList], id, "tsukuba", 2024);
  expect(units(duplicate)).toEqual([0, 2, 2, 0, 0]);
  expect(duplicate.summary.prospectiveUnits).toBe(4);
  expect(duplicate.details.uncountedCourses.map(c => c.id)).toEqual(["GB22621"]);
});

test("MASTの数学3科目はKdBの別開講番号も必修へ算入し、同じ必修枠を重複計上しない", async () => {
  const codes = ["GA15321", "GA15121", "GA15241"];
  const math = await run("mast", 2024, codes, 2024);
  expect(units(math)).toEqual([6, 0, 0, 0, 0]);
  expect(math.details.allocationTraces.map(t => t.assigned)).toEqual([
    { kind: "compulsory", label: "微分積分A" },
    { kind: "compulsory", label: "情報数学A" },
    { kind: "compulsory", label: "線形代数A" },
  ]);
  expect(math.details.uncountedCourses).toEqual([]);

  const duplicate = await run("mast", 2024, [...codes, "GA15331", "GA15131", "GA15231"], 2024);
  expect(units(duplicate)).toEqual([6, 0, 0, 0, 0]);
  expect(duplicate.details.allocationTraces.filter(t => t.status === "excluded")).toHaveLength(3);
});

test("工シス指定17件、建築士とGB2・GB4の指定番号を全対象年度で確認", async () => {
  const fj = ["FJ11001", "FJ11101", "FJ11111", "FJ12001", "FJ15001", "FJ12101", "FJ12111", "FJ12121",
    "FJ12231", "FJ12241", "FJ12251", "FJ12301", "FJ12311", "FJ12321", "FJ12401", "FJ12411", "FJ12421"];
  for (const major of ["esys-eme", "esys-ies"]) for (let admission = 2023; admission <= 2026; admission++) {
    for (let year = admission; year <= 2026; year++) {
      const report = await run(major, admission, [...fj, "FJ10001", "YBQ3831", "GB26403", "GB46403"], year);
      for (const t of report.details.allocationTraces) {
        if (fj.includes(t.course.id) || ["GB26403", "GB46403"].includes(t.course.id) ||
          t.course.id === "YBQ3831" && major === "esys-eme")
          expect(t.assigned, t.course.id + "/" + year).toMatchObject({ kind: "select", ruleIndex: 4, category: "specialized" });
        else expect(t.assigned, t.course.id).not.toMatchObject({ category: "specialized" });
      }
    }
  }
});

test("応用理工のFF特論を算入し、シラバス備考による制限とFA45除外を維持する", async () => {
  const blocked = ["FF00208", "FF00308", "FF00408", "FF30113", "FA45224"];
  const report = await run("applied-physics", 2026, ["FF22001", "FF32201", "FF42001", "FF52101", ...blocked]);
  expect(units(report)).toEqual([0, 4, 0, 0, 0]);
  expect(report.details.uncountedCourses.map(c => c.id)).toEqual(blocked);
});

test("応用理工のFFを必修・専門基礎・専門の各枠に一度だけ割り当てる", async () => {
  const report = await run("applied-physics", 2026, ["FF29928", "FF18804", "FF15504", "FF25001", "FF16111", "FF39928"]);
  expect(units(report)).toEqual([6, 10, 2, 0, 0]);
  expect(report.details.allocationTraces.map(t => t.assigned.kind === "select" ? t.assigned.ruleIndex : t.assigned.kind))
    .toEqual(["compulsory", "compulsory", 3, 0, 1, 2]);
  expect(report.details.uncountedCourses).toEqual([]);
});

test("医学のM5とIV換算、化学卒研の同名14単位版と10単位版を区別", async () => {
  for (const major of ["medicine", "new-medicine"]) {
    const early = await run(major, 2022, ["HB34113", "HB35153", "YBW2933"], 2022);
    expect(units(early)[0]).toBe(24);
    expect(early.details.allocationTraces.find(t => t.course.id === "YBW2933")?.status).toBe("excluded");
    const modern = await run(major, 2024, ["HB34117", "HB35153"], 2026);
    expect(units(modern)[0]).toBe(24);
    expect(modern.sectionNotices?.join()).toContain("1単位とアドヴァンストコース1単位");
    for (const name of ["医療概論IV", "アドヴァンストコース"])
      expect(modern.details.requirementItems.find(r => r.label === name)?.earnedUnits).toBe(1);
  }
  const chem = await run("chem", 2023, ["FE14808", "FE14908"], 2024);
  expect(units(chem)[0]).toBe(14);
  expect(chem.details.allocationTraces.find(t => t.course.id === "FE14908")?.assigned.kind).not.toBe("compulsory");
});

test("人文のAB50E11は2025からの手引表記違いでも同じ枠", async () => {
  for (const major of ["humanities-philosophy", "humanities-history", "humanities-archaeology", "humanities-linguistics"]) {
    const earlier = await run(major, 2024, ["AB50E11"], 2024);
    const updated = await run(major, 2026, ["AB50E11"], 2026);
    expect(updated.details.allocationTraces[0].assigned.kind).toBe("select");
    expect(units(updated)).toEqual(units(earlier));
  }
});

test("JE日本語の必修15単位を充足後、余剰を共通4単位まで算入", async () => {
  const level = ["3920132", "3920232", "3920332", "3920432", "3920532", "3920632", "3920732"];
  const additional = ["3910322", "3910422", "3910522", "3910622", "3920242"];
  const complete = await run("japanese-art", 2026, [...level, ...additional, "3920832", "3920812"]);
  expect(units(complete)).toEqual([15, 0, 0, 4, 0]);
  expect(complete.details.allocationTraces.find(t => t.course.id === "3920812")?.status).toBe("excluded");
  expect(units(await run("japanese-art", 2026, [...level, ...additional]))[3]).toBe(0);
});

test("都市計画の演習内数は末尾2で7単位。旧FH46012は算入しない", async () => {
  for (const admission of [2023, 2026]) {
    const six = await run("policy-urban", admission, ["FH46002", "FH46012"]);
    const enough = await run("policy-urban", admission, ["FH46002", "FH48012"]);
    const included = (r: typeof six) => r.details.requirementItems.find(i => i.label === "主専攻科目内の演習");
    expect(included(six)).toMatchObject({ minimumUnits: 7, earnedUnits: 6, isSatisfied: false });
    expect(included(enough)).toMatchObject({ minimumUnits: 7, earnedUnits: 8, isSatisfied: true });
  }
});

test("看護関連科目の旧指定と2025年度以降の他学類科目を区別する", async () => {
  for (const major of ["nursing", "public-health-nursing"]) {
    const early = await run(major, 2024, ["AB61A31", "3251112"]);
    expect(early.details.allocationTraces.find(t => t.course.id === "AB61A31")?.status).toBe("unclassified");
    expect(units(early)[3]).toBe(0);
    const revised = await run(major, 2025, ["AB61A31"]);
    expect(revised.details.allocationTraces[0].assigned).toMatchObject({ category: "related" });
  }
});

test("数学と物理の指定教科指導法を区別し、両方の関連枠を維持する", async () => {
  const ids = ["9450101", "9450201", "9453001", "9454111"];
  const math = await run("math", 2026, ids);
  expect(math.details.uncountedCourses.map(c => c.id)).toEqual(["9454111"]);
  const physics = await run("physics", 2026, ids);
  expect(physics.details.allocationTraces.every(t =>
    t.assigned.kind === "select" && t.assigned.category === "related")).toBe(true);
});
