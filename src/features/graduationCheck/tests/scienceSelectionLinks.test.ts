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

test("理工学群の48通りで開講年度ごとに全選択欄の候補を保持する", () => {
  const report = JSON.parse(readFileSync("src/features/graduationCheck/curriculum/links-report.json", "utf8"));
  const routes = Object.keys(report.routes).filter(key =>
    /^(math|physics|chem|applied-science|esys|policy)\//.test(key));
  expect(routes).toHaveLength(48);
  for (const key of routes) {
    const [, major, year] = key.split("/");
    const route = report.routes[key];
    expect(route.emptySelect, key).toEqual([]);
    expect(route.conflicts, key).toEqual({});
    const file = "public/data/graduation/links/" + major + "-" + year + ".json";
    const { years } = JSON.parse(readFileSync(file, "utf8"));
    for (const offering of Object.keys(years)) {
      const blocks: [Link | Missing, number[]][] = years[offering].blocks;
      const choices = blocks.flatMap(([link]) => typeof link === "string" ? [] : link.choices);
      expect(new Set(choices.map(c => c.index)).size, key + "/" + offering).toBe(route.select.length);
    }
  }
});

test("数学類の専門基礎・共通内数・数学指導法と除外", () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const find = selection("math", year);
    expect(find("FBA1451")?.index).toBe(1);
    expect(find("FCA1011")?.index).toBe(1);
    expect(find("FA01511")?.index).toBe(1);
    expect(find("EB00001")?.index).toBe(1);
    expect(find("1401011")).toMatchObject({ index: 2, included: [0] });
    expect(find("1101102")).toBeUndefined();
    expect(find("31HA012")).toBeUndefined();
    for (const id of ["9450101", "9450201", "9453001"]) {
      expect(find(id)?.index).toBe(3);
    }
    expect(find("9510003")).toBeUndefined();
    if (year <= 2025) {
      expect(find("FA45124")).toBeUndefined();
      expect(find("FA45224")).toBeUndefined();
    }
    expect(find("AB84E32")).toBeUndefined();
    expect(find("CA10091")).toBeUndefined();
    expect(find("AE51K11")).toBeUndefined();
    expect(find("FG06041")).toBeUndefined();
  }
});

test("物理学類のFCC除外・2026年度EB追加・数学／理科指導法", () => {
  expect(selection("physics", 2025)("EB00001")?.index).toBe(5);
  expect(selection("physics", 2025)("FA45124")).toBeUndefined();
  const phys26 = selection("physics", 2026);
  expect(phys26("EB00001")).toMatchObject({ index: 1, included: [2] });
  expect(phys26("FCA1011")).toMatchObject({ index: 1, included: [2] });
  expect(phys26("FCC2231")).toMatchObject({ index: 0, included: [0] });
  expect(phys26("GA15211")).toMatchObject({ index: 1, included: [1] });
  expect(phys26("FCB1743")).toBeUndefined();
  expect(phys26("FCC3743")).toBeUndefined();
  expect(phys26("FF18724")).toBeUndefined();
  const shidou = [
    "9450101", "9450201", "9453001",
    "9454111", "9454121", "9454211", "9454221",
    "9455011", "9455021", "9456011", "9457031",
  ];
  for (const id of shidou) {
    expect(phys26(id)?.index).toBe(5);
  }
  expect(phys26("9510003")).toBeUndefined();
});

test("化学類の専門導入・2026年度基礎セミナー・理科指導法と除外", () => {
  const chem26 = selection("chem", 2026);
  expect(chem26("EB00001")?.index).toBe(1);
  expect(chem26("FE11012")?.index).toBe(1);
  const scienceShidou = [
    "9454111", "9454121", "9454211", "9454221",
    "9455011", "9455021", "9456011", "9457031",
  ];
  for (const id of scienceShidou) {
    expect(chem26(id)?.index).toBe(4);
  }
  expect(chem26("9450101")).toBeUndefined();
  expect(chem26("8030306")).toBeUndefined();
  expect(chem26("FF18724")).toBeUndefined();
  expect(selection("chem", 2025)("FA45124")).toBeUndefined();
});

test("応用理工学類の2023/2024基礎分岐・実習枠・FA45除外・資格枠分離", () => {
  expect(lookup("applied-physics", 2023)("FA01111")).toMatchObject({ slot: 23 });
  for (const year of [2024, 2025, 2026]) {
    const find = selection("applied-physics", year);
    expect(find("FA01111")?.index).toBe(4);
    expect(find("FCB1201")?.index).toBe(4);
    expect(find("FE11171")?.index).toBe(4);
    expect(find("FF13103")?.index).toBe(2);
    expect(find("FA00011")?.index).toBe(2);
    expect(find("FF35001")?.index).toBe(2);
    if (year <= 2025) expect(find("FA45124")).toBeUndefined();
    expect(find("FA45224")).toBeUndefined();
    expect(find("9901003")?.index).toBe(9);
  }
});

test("工学システム学類の2025年度学士基盤・建築士番号・概論・資格枠分離", () => {
  expect(selection("esys-ies", 2025)("1401011")?.index).toBe(5);
  expect(selection("esys-eme", 2025)("1401011")?.index).toBe(5);
  const eme24 = selection("esys-eme", 2024);
  const ies24 = selection("esys-ies", 2024);
  expect(eme24("FH45051")?.index).toBe(4);
  expect(eme24("FH24012")).toBeUndefined();
  expect(eme24("FJ10001")).toBeUndefined();
  expect(ies24("FJ10001")).toBeUndefined();
  expect(eme24("FG16051")?.index).toBe(10);
  expect(selection("esys-ies", 2023)("FG10641")).toBeUndefined();
  expect(ies24("9901003")?.index).toBe(11);
  expect(eme24("FG20222")).toBeUndefined();
  expect(ies24("FF20113")).toBeUndefined();
  expect(eme24("FF20113")).toBeUndefined();
  expect(ies24("FG06041")).toBeUndefined();
  expect(eme24("FG06041")).toBeUndefined();
  expect(selection("esys-ies", 2026)("GB26403")).toBeUndefined();
  expect(selection("esys-ies", 2026)("GB46403")).toBeUndefined();
  expect(selection("esys-eme", 2026)("GB26403")).toBeUndefined();
  expect(selection("esys-eme", 2026)("GB46403")).toBeUndefined();
});

test("社会工学類の関連主枠内数・FA45除外・資格枠分離", () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const find = selection("policy-economics", year);
    expect(find("AB60A11")).toMatchObject({ index: 6, included: [0] });
    expect(find("FF35001")).toMatchObject({ index: 6, included: [1] });
    if (year <= 2025) expect(find("FA45124")).toBeUndefined();
    expect(find("FA45224")).toBeUndefined();
    expect(find("9901003")?.index).toBe(7);
    expect(find("FH45182")).toBeUndefined();
    expect(find("FH45222")).toBeUndefined();
  }
  expect(selection("policy-economics", 2023, 2024)("FH45222")?.index).toBe(2);
});
