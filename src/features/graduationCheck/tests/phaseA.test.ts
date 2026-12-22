import { readFileSync } from "node:fs";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { checkGraduationWithCatalog } from "../checkGraduation";
import { resolveRequirementId, supportedDepartments } from "../data/supportedDepartments";
import type { Link, Missing } from "../annualLinks";
import { course } from "./helpers";

const dir = "public/data/graduation/links/";
const read = (file: string) => JSON.parse(readFileSync(dir + file + ".json", "utf8"));
const dictionaries = new Map([2022, 2023, 2024, 2025, 2026].map(year => [year, read(String(year))]));
const run = (major: string, admission: number, codes: string[], year = 2026, courseKey?: string) => {
  const dep = supportedDepartments.find(d => d.majors.some(m => m.key === major))!;
  const id = resolveRequirementId(dep.key, major, admission)!;
  const dict = dictionaries.get(year);
  const rows = codes.map(code => {
    const index = dict.ids.indexOf(code);
    expect(index, code).toBeGreaterThanOrEqual(0);
    return course(code, "成績上の表示名", dict.credits[index], "A", year);
  });
  return checkGraduationWithCatalog(rows, id, "tsukuba", admission, { courseKey });
};

beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) => new Response(readFileSync("public" + url, "utf8")));
});
afterEach(() => { vi.unstubAllGlobals(); });

const english = ["31HA012", "31JA012", "31KA012", "31LA012"];
const introductory = ["32H1012", "32J1012", "32K1012"];
const englishInfo = ["6190101", "6490102", "6590102"];
const domestic = ["6101101", "6401102", "6501102"];

test("全198経路・500開講年度で英語情報の対象、国内情報の3区分、マレーシア校除外を検査", () => {
  let routes = 0, offerings = 0, programs = 0;
  for (const dep of supportedDepartments) for (const major of dep.majors) {
    const program = ["earth-interdisciplinary", "bioresources-interdisciplinary", "international-medical-science"].includes(major.key);
    for (const rule of major.requirements) for (const year of rule.admissionYears) {
      const route = read(major.key + "-" + year);
      routes++;
      if (program) programs++;
      for (const y of Object.keys(route.years)) {
        offerings++;
        const dict = dictionaries.get(Number(y));
        const table: (Link | Missing)[] = [];
        for (const [link, runs] of route.years[y].blocks) {
          for (let i = 0; i < runs.length; i += 2) {
            for (let j = runs[i]; j <= runs[i + 1]; j++) table[j] = link;
          }
        }
        const lookup = (code: string) => table[dict.ids.indexOf(code)];
        const key = route.snapshotId + "/" + y;
        domestic.forEach((code, member) => expect(lookup(code), key + "/" + code).toMatchObject({ label: "情報", member }));
        englishInfo.forEach((code, member) => {
          if (program) expect(lookup(code), key + "/" + code).toMatchObject({ label: "情報", member });
          else expect(lookup(code), key + "/" + code).toBe("excluded");
        });
        const malaysia = ["1131012", "1131022", "1228731", "1228741", "1231011", "21MY013",
          "3911112", "3911212", "3911312", "3911122", "3911222", "3911322", "6128011", "6428012", "6528012"];
        for (const code of malaysia) if (dict.ids.includes(code)) expect(lookup(code), key + "/" + code).toBe("excluded");
        const noEnglish = major.key === "japanese-art" || major.key.endsWith("-interdisciplinary");
        if (major.key === "biology" && year >= 2024) {
          english.forEach(code => expect(lookup(code), key).toMatchObject({ choices: [{ index: 3 }] }));
        } else if (!noEnglish) {
          english.forEach((code, member) => expect(lookup(code), key + "/" + code).toMatchObject({
            slot: expect.any(Number), member,
          }));
        }
        if (major.key.startsWith("coins-")) {
          for (const code of ["GB13312", "GB13322", "GB13332"]) {
            expect(lookup(code), key + "/" + code).toMatchObject({ choices: [{ index: 0 }] });
          }
        }
      }
    }
  }
  expect([routes, offerings, programs]).toEqual([198, 500, 12]);
});

test("英語・国語・情報の別クラスだけでは別の構成科目を代替しない", async () => {
  const report = await run("japanese-culture", 2024, [
    ...english.slice(0, 3), "31HA022", ...introductory, "3251112", "5101011", "5101021",
    "6401102", "6401202", "6501102",
  ]);
  expect(report.categories[0].earnedUnits).toBe(7 + 1 + 3);
  for (const label of ["外国語", "国語", "情報"]) {
    expect(report.details.requirementItems.find(r => r.label === label)?.isSatisfied).toBe(false);
  }
  const full = await run("japanese-culture", 2023, [
    ...english, ...introductory, "3251112", "5101011", "5201011", ...domestic,
    "2111183", "2111193", "2211263", "2211273", "2314283", "1207011", "1401011",
  ]);
  expect(full.details.requirementItems.find(r => r.label === "体育")).toMatchObject({ minimumUnits: 3, earnedUnits: 3 });
  expect(full.categories[0].earnedUnits).toBe(17);
  expect(full.categories[3].earnedUnits).toBe(2);
});

test("人間学群の同一言語3単位と比較文化の4単位、AC52旧入学限定を区別", async () => {
  const mixed = await run("psychology", 2026, [...english, "32H1012", "33J1012", "32K1012"]);
  expect(mixed.categories[0].earnedUnits).toBe(6);
  const complete = await run("education", 2023, [...english, ...introductory, "3251112"]);
  expect(complete.categories[0].earnedUnits).toBe(7);
  expect(complete.details.uncountedCourses.map(c => c.id)).toContain("3251112");
  const culture = await run("comparative-culture", 2025, [...english, ...introductory, "3251112", "32L1012",
    "3254112", "AC52062", "AC52092", "AC52102"]);
  expect(culture.categories[0].earnedUnits).toBe(10);
  expect(culture.categories[3].earnedUnits).toBe(2);
  expect(culture.details.uncountedCourses.map(c => c.id)).toEqual(["AC52062"]);
  expect(culture.sectionNotices?.join()).toContain("2班");
});

test("生物学類の体育2〜4と2024年からの関連Cを区別", async () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const low = await run("biology", year, ["2604283"]);
    expect(low.details.requirementItems.find(r => r.label === "体育")).toMatchObject({ isSatisfied: false, minimumUnits: 2 });
    const report = await run("biology", year, [...english, "2604283", "2604303", "2609283", "2609303", "2619293"]);
    expect(report.categories[3].earnedUnits).toBe(4);
    expect(report.categories[0].earnedUnits).toBe(year === 2023 ? 4 : 0);
    expect(report.categories[4].earnedUnits).toBe(year === 2023 ? 0 : 4);
  }
});

test("体育専門学群の共通選択は総合・芸術・第2外国語に限る", async () => {
  const report = await run("physical-education", 2024, [
    "1207011", "4002013", "32H1012", "2111183", "2211263", "2314283", "2604283",
    ...english, ...domestic, "5101011", "5201011",
  ]);
  expect(report.categories[0].earnedUnits).toBe(10);
  expect(report.categories[3].earnedUnits).toBe(3);
});

test("共通選択の個別上限は学類別。看護・医療科学は学士基盤1単位だけ", async () => {
  const general = ["1207011", "1210221", "1210231", "1401011"];
  const arts = ["4002013", "4004013", "4005013", "4006012", "4006022", "4006032", "4011012"];
  const codes = [...general, ...arts, "2604283", "2604303", "2609283"];
  for (const [major, limit] of [
    ["comparative-culture", 11], ["social-law", 7], ["international-relations", 7],
    ["nursing", 1], ["medical-science", 1], ["physical-education", 6],
  ] as const) {
    expect((await run(major, 2024, codes)).categories[3].earnedUnits, major).toBe(limit);
  }
  const review = await run("medicine", 2024, ["5108091", "6530102"]);
  expect(review.sectionNotices?.join()).toMatch(/移行する学生/);
  expect(review.sectionNotices?.join()).toContain("編入生");
});

test("国語1単位はIのみ。移行者用5108091は生物資源で自動算入しない", async () => {
  for (const major of ["bioresources", "new-medicine", "nursing"]) {
    expect((await run(major, 2024, ["5201011"])).categories[0].earnedUnits).toBe(0);
    expect((await run(major, 2024, ["5101011"])).categories[0].earnedUnits).toBe(1);
  }
  expect((await run("bioresources", 2024, ["5108091"])).categories[0].earnedUnits).toBe(0);
});

test("生命環境学際の日本語・芸術・英語開講情報を必修にする", async () => {
  for (const major of ["earth-interdisciplinary", "bioresources-interdisciplinary"]) {
    const report = await run(major, 2025, ["3990312", "3990422", "4002013", "4004013", ...englishInfo]);
    expect(report.categories[0].earnedUnits).toBe(9);
    expect(report.categories[3].earnedUnits).toBe(1);
  }
});

test("日本芸術は開講年による新旧クラス14単位と専門日本語1単位を区別", async () => {
  const old = ["3920112", "3920212", "3920312", "3920412", "3920512", "3920612", "3920712"];
  const advanced = ["3910322", "3910422", "3910522", "3910622", "3920242", "3920442", "3920542", "3920642", "3920742"];
  for (const [year, codes] of [[2023, old], [2024, advanced]] as const) {
    const report = await run("japanese-art", 2023, [...codes, "3920832", "3920812"], year);
    expect(report.categories[0].earnedUnits).toBe(15);
    expect(report.categories[3].earnedUnits).toBe(0);
    expect(report.details.uncountedCourses.map(c => c.id)).toContain("3920812");
  }
});

test("医学2022の両主専攻で当年のFYSと誘いを照合し、他クラスは重複させない", async () => {
  for (const major of ["medicine", "new-medicine"]) {
    const report = await run(major, 2022, ["1121102", "1121202", "1227671", "1227681"], 2022);
    expect(report.categories[0].earnedUnits).toBe(2);
    expect(report.sectionNotices?.join()).toContain("医学1クラス");
  }
});

test("化学の高年次向け内数は2023・24入学のみ", async () => {
  const label = "高年次向け学士基盤科目";
  for (const year of [2023, 2024, 2025, 2026]) {
    const get = async (codes: string[]) => (await run("chem", year, codes)).details.requirementItems.find(r => r.label === label);
    if (year < 2025) {
      expect((await get(["1207011", "1210221"]))?.isSatisfied).toBe(false);
      expect((await get(["1401011"]))?.isSatisfied).toBe(true);
    } else expect(await get(["1207011"])).toBeUndefined();
  }
});

test("PC-01/02 択一の両方を履修しても1科目分。個別必修の学類では両方必要", async () => {
  const ca = ["CA10051", "CA10061"], cb = ["CB11081", "CB11091"];
  for (const year of [2023, 2024, 2025, 2026]) {
    for (const [major, pair, both] of [
      ["education", ca, false], ["education", cb, true], ["psychology", ca, false],
      ["psychology", cb, false], ["disability", ca, true], ["disability", cb, false],
    ] as const) {
      for (const id of pair) expect((await run(major, year, [id], year)).categories[0].earnedUnits).toBe(2);
      expect((await run(major, year, pair, year)).categories[0].earnedUnits).toBe(both ? 4 : 2);
    }
  }
});

test("PC-08 コース不明または別コースの研究を一律に必修へ入れない", async () => {
  const ids = ["AB83K12", "AB83K22", "AB86K12"];
  const pending = await run("humanities-archaeology", 2023, ids);
  expect(pending.details.uncountedCourses).toHaveLength(3);
  for (const year of [2023, 2024, 2025, 2026]) {
    const report = await run("humanities-archaeology", year, ids, year, "archaeology");
    expect(report.categories[0].earnedUnits).toBe(4);
    expect(report.details.uncountedCourses.map(c => c.id)).toEqual(["AB86K12"]);
  }
});

test("PC-16/17 特別演習IIは専門選択。実習A/Bは自専攻のみ必修", async () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const coins = await run("coins-ss", year, ["GB13322"], year);
    expect(coins.categories.map(c => c.earnedUnits)).toEqual([0, 2, 0, 0, 0]);
    const practica = ["GE60113", "GE60123", "GE70113", "GE70123", "GE80113", "GE80123"];
    for (const [i, major] of ["klis-ksc", "klis-kis", "klis-irm"].entries()) {
      const report = await run(major, year, practica, year);
      expect(report.categories.map(c => c.earnedUnits)).toEqual([2, 4, 0, 0, 0]);
      expect(report.details.compulsoryResults.flatMap(r => r.courses.map(c => c.id)).sort()).toEqual(practica.slice(i * 2, i * 2 + 2));
    }
  }
});
