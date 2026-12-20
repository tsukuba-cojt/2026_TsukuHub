import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Link, Missing } from "../annualLinks";

function lookup(major: string, admission: number, offering = admission) {
  const root = "public/data/graduation/links/";
  const { ids } = JSON.parse(readFileSync(root + offering + ".json", "utf8"));
  const { years } = JSON.parse(readFileSync(root + major + "-" + admission + ".json", "utf8"));
  const blocks: [Link | Missing, number[]][] = years[offering].blocks;
  return (id: string) => {
    const position = ids.indexOf(id);
    expect(position, id).toBeGreaterThanOrEqual(0);
    return blocks.find(([, ranges]) => ranges.some((start, i) =>
      i % 2 === 0 && start <= position && position <= ranges[i + 1]))?.[0];
  };
}

function selection(major: string, admission: number, offering = admission) {
  const find = lookup(major, admission, offering);
  return (id: string) => {
    const link = find(id);
    return typeof link === "object" ? link.choices[0] : undefined;
  };
}

test("残る14学類104通りで衝突がなく、空欄は意図的な保留32欄のみであること", () => {
  const report = JSON.parse(readFileSync("src/features/graduationCheck/curriculum/links-report.json", "utf8"));
  const done = new Set([
    "humanities", "comparative-culture", "japanese-culture",
    "math", "physics", "chem", "applied-science", "esys", "policy",
    "medicine", "coins",
  ]);
  const routes = Object.keys(report.routes).filter(key => !done.has(key.split("/")[0]));
  expect(routes).toHaveLength(104);

  const actualEmpty: string[] = [];
  for (const key of routes) {
    const [, major, year] = key.split("/");
    const route = report.routes[key];
    expect(route.conflicts, key).toEqual({});
    const expectedEmptyIdx = new Set<number>();
    route.select.forEach((cnt: number, idx: number) => {
      if (!cnt) {
        expectedEmptyIdx.add(idx);
        actualEmpty.push(key + ":" + idx);
      }
    });
    const { years } = JSON.parse(readFileSync("public/data/graduation/links/" + major + "-" + year + ".json", "utf8"));
    for (const offering of Object.keys(years)) {
      const blocks: [Link | Missing, number[]][] = years[offering].blocks;
      const choices = blocks.flatMap(([link]) => typeof link === "string" ? [] : link.choices);
      const seen = new Set(choices.map(c => c.index));
      for (let i = 0; i < route.select.length; i++) {
        if (expectedEmptyIdx.has(i)) continue;
        // 社会学類2023入学の最前線チュートリアル（BA91）は2024以降非開講のため除外。
        if (key.startsWith("social/") && Number(offering) >= 2024 &&
            ((major === "social-sociology" || major === "social-economics") ? i === 4 : i === 5)) continue;
        expect(seen.has(i), key + "/" + offering + " select-" + i).toBe(true);
      }
    }
  }
  expect(actualEmpty.sort()).toEqual([
    "art/japanese-art/2023:13",
    "art/japanese-art/2024:13",
    "art/japanese-art/2025:13",
    "art/japanese-art/2026:13",
    "medical-science/international-medical-science/2023:3",
    "medical-science/international-medical-science/2024:3",
    "medical-science/international-medical-science/2025:3",
    "medical-science/international-medical-science/2026:3",
    "medical-science/medical-science/2023:3",
    "medical-science/medical-science/2024:3",
    "medical-science/medical-science/2025:3",
    "medical-science/medical-science/2026:3",
    "nursing/nursing/2023:2",
    "nursing/nursing/2024:2",
    "nursing/nursing/2025:2",
    "nursing/nursing/2026:2",
    "nursing/public-health-nursing/2023:2",
    "nursing/public-health-nursing/2024:2",
    "nursing/public-health-nursing/2025:2",
    "nursing/public-health-nursing/2026:2",
    "social/social-economics/2024:4",
    "social/social-economics/2025:4",
    "social/social-economics/2026:4",
    "social/social-law/2024:5",
    "social/social-law/2025:5",
    "social/social-law/2026:5",
    "social/social-politics/2024:5",
    "social/social-politics/2025:5",
    "social/social-politics/2026:5",
    "social/social-sociology/2024:4",
    "social/social-sociology/2025:4",
    "social/social-sociology/2026:4",
  ]);
});

test("生命環境学群（生物・生物資源・地球）の優先配分と除外", () => {
  const bio = selection("biology", 2024);
  expect(bio("EB00001")).toBeUndefined();
  expect(bio("AB60A11")?.index).toBe(3);
  expect(bio("1401011")?.index).toBe(1);

  const res = selection("bioresources", 2024);
  expect(res("BB05011")).toMatchObject({ index: 1, included: [0, 1] });
  expect(res("FF18724")).toBeUndefined();
  const resInter = selection("bioresources-interdisciplinary", 2024);
  expect(resInter("1401011")?.index).toBe(3);
  expect(resInter("EG02011")?.index).toBe(0);
  expect(resInter("EG50011")?.index).toBe(0);
  expect(resInter("BB00101")?.index).toBe(2);

  const earth24 = selection("earth-environment", 2024);
  expect(earth24("EE11831")?.index).toBe(1);
  expect(earth24("EE00001")).toBeUndefined();
  expect(earth24("EE11333")).toBeUndefined();
  expect(earth24("FF18724")).toBeUndefined();
  expect(selection("earth-environment", 2023)("1401011")?.index).toBe(3);
  expect(selection("earth-environment", 2023)("AB60A11")?.index).toBe(5);
  const earthInter = selection("earth-interdisciplinary", 2024);
  expect(earthInter("1401011")?.index).toBe(3);
  expect(earthInter("2161403")?.index).toBe(4);
});

test("社会・国際学群の年度差・優先配分・討論科目・member付与", () => {
  expect(selection("social-sociology", 2023)("VB10001")).toBeUndefined();
  expect(selection("social-sociology", 2024)("VB10001")?.index).toBe(8);
  expect(selection("social-economics", 2023)("FH25051")?.index).toBe(0);
  expect(selection("social-economics", 2024)("FH25051")).toBeUndefined();
  expect(selection("social-law", 2024)("AB60A11")?.index).toBe(2);
  expect(selection("social-sociology", 2023)("BA91012")?.index).toBe(4);

  const ir24 = selection("international-relations", 2024);
  expect(ir24("BC51314")?.index).toBe(4);
  expect(ir24("BC51574")?.index).toBe(4);
  expect(ir24("BB05011")?.index).toBe(5);
  expect(ir24("FH61111")?.index).toBe(5);
  expect(lookup("international-relations", 2026)("BC13114")).toMatchObject({ choices: [{ index: 1 }], member: 0 });
  expect(lookup("international-relations", 2026)("BC13312")).toMatchObject({ choices: [{ index: 1 }], member: 2 });
});

test("人間学群（教育・心理・障害科学）の除外と優先配分", () => {
  const edu = selection("education", 2024);
  expect(edu("CB23481")).toBeUndefined();
  expect(edu("CC11221")?.index).toBe(1);
  expect(edu("9901003")?.index).toBe(6);

  const psy23 = selection("psychology", 2023);
  expect(psy23("CC11293")?.index).toBe(0);
  expect(psy23("CA10113")?.index).toBe(1);
  expect(psy23("9100111")).toBeUndefined();
  expect(psy23("9100211")).toBeUndefined();

  expect(selection("disability", 2024)("CA10113")?.index).toBe(0);
});

test("医学群（看護・医療科学）の共通保留・優先配分・除外", () => {
  expect(selection("nursing", 2023)("1401011")?.index).toBe(1);
  expect(selection("public-health-nursing", 2025)("1401011")?.index).toBe(1);
  expect(selection("nursing", 2023)("HE22121")?.index).toBe(0);
  expect(selection("nursing", 2023)("BB00101")?.index).toBe(0);
  expect(selection("nursing", 2023)("EC12131")?.index).toBe(3);
  expect(selection("nursing", 2025)("AA11111")?.index).toBe(3);
  expect(selection("nursing", 2025)("AB60A11")).toBeUndefined();

  const medSci = selection("medical-science", 2024);
  expect(medSci("HE34101")?.index).toBe(0);
  expect(medSci("HE20142")?.index).toBe(1);
  expect(medSci("AB60A11")?.index).toBe(4);
  expect(medSci("EB00001")?.index).toBe(5);
  expect(medSci("FE11171")).toBeUndefined();
});

test("情報学群（創成・知識）および体育・芸術専門学群の枠分離", () => {
  const mast = selection("mast", 2024);
  expect(mast("GB20201")?.index).toBe(7);
  expect(mast("9901003")?.index).toBe(8);
  expect(mast("AB60A11")?.index).toBe(9);

  const klis = selection("klis-ksc", 2024);
  expect(klis("GB20201")?.index).toBe(5);
  expect(klis("AB60A11")?.index).toBe(6);

  const pe = selection("physical-education", 2024);
  expect(pe("1401011")?.index).toBe(2);
  expect(pe("AB60A11")?.index).toBe(4);

  expect(selection("art-studies", 2023)("YBA0231")?.index).toBe(0);
  expect(selection("art-studies", 2023)("AB90A11")?.index).toBe(1);
  expect(selection("art-studies", 2025)("YAA1011")?.index).toBe(3);
  const art24 = selection("art-studies", 2024);
  expect(art24("FG45901")?.index).toBe(2);
  expect(art24("FH45051")?.index).toBe(2);
  expect(art24("9901003")?.index).toBe(10);
  expect(art24("EB00001")?.index).toBe(11);
  expect(art24("AA11111")?.index).toBe(12);
  expect(selection("japanese-art", 2024)("3920132")?.index).toBe(6);
});

test("全学類共通の対象外フィルタと医療科学類の異学類同名別科目", () => {
  const leaks: [string, number, string][] = [
    ["humanities-philosophy", 2026, "BC13114"],
    ["humanities-philosophy", 2026, "3901072"],
    ["humanities-philosophy", 2026, "FG06041"],
    ["humanities-philosophy", 2025, "FA45124"],
    ["humanities-philosophy", 2026, "FF20113"],
    ["japanese-culture", 2026, "BC13114"],
    ["japanese-culture", 2026, "3901072"],
    ["coins-ss", 2026, "BC13114"],
    ["coins-ss", 2026, "3901072"],
    ["coins-ss", 2026, "FG06041"],
    ["coins-ss", 2026, "AA20003"],
    ["medicine", 2026, "BC13114"],
    ["math", 2026, "BC13114"],
    ["math", 2026, "BC51574"],
    ["math", 2026, "3901072"],
    ["math", 2026, "AA20003"],
    ["social-sociology", 2026, "BC13114"],
    ["social-sociology", 2025, "FA45124"],
    ["social-sociology", 2026, "AA20003"],
    ["japanese-art", 2026, "3901072"],
    ["mast", 2026, "3901072"],
    ["mast", 2026, "AA20003"],
    // Japan-Expert(学士)プログラムのコース限定・学生限定の備考。
    ["social-sociology", 2025, "3920812"],
    ["social-sociology", 2025, "3920832"],
    ["mast", 2025, "3920822"],
    ["math", 2025, "3920842"],
    ["coins-ss", 2026, "3920812"],
    ["art-studies", 2025, "3920832"],
    ["japanese-art", 2025, "3920812"],
    ["biology", 2025, "YBW2933"],
    ["social-sociology", 2025, "YBW2933"],
    ["math", 2025, "YBW2933"],
    ["art-studies", 2023, "YBW9037"],
    ["social-sociology", 2025, "EC00103"],
    ["japanese-art", 2025, "EC00103"],
    ["math", 2025, "HC90011"],
    ["japanese-art", 2025, "HC90011"],
    ["social-sociology", 2026, "3920811"],
    ["japanese-art", 2026, "3920811"],
    ["social-sociology", 2025, "1228721"],
  ];
  for (const [major, year, id] of leaks) {
    expect(selection(major, year)(id), major + "/" + year + " " + id).toBeUndefined();
  }
  expect(selection("comparative-culture", 2026)("AC67002")?.index).toBe(0);
  // 日本芸術主専攻はコース指定なし・日本芸術コース限定のJapan-Expert科目を対象に含める。
  const japaneseArt23 = selection("japanese-art", 2023);
  expect(japaneseArt23("3920112")).toBeDefined();
  expect(japaneseArt23("YBW9037")).toBeDefined();
  expect(selection("japanese-art", 2025)("3920832")?.index).toBe(6);
  expect(selection("medical-science", 2026)("EB62104")?.index).toBe(5);
  expect(selection("medical-science", 2026)("EC22101")).toBeUndefined();
  expect(selection("international-medical-science", 2026)("EB62104")?.index).toBe(5);
  expect(selection("international-medical-science", 2026)("EC22101")?.index).toBe(5);
});
