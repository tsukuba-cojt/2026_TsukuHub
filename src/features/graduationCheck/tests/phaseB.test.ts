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
