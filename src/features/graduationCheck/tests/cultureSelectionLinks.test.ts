import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Link, Missing } from "../annualLinks";

test("人文・文化学群の24通りで開講年度ごとに全選択欄の候補を保持する", () => {
  const report = JSON.parse(readFileSync("src/features/graduationCheck/curriculum/links-report.json", "utf8"));
  const routes = Object.keys(report.routes).filter(key =>
    /^(humanities|comparative-culture|japanese-culture)\//.test(key));
  expect(routes).toHaveLength(24);
  for (const key of routes) {
    const [, major, year] = key.split("/");
    const route = report.routes[key];
    expect(route.emptySelect, key).toEqual([]);
    expect(Object.values(route.categories).every(n => Number(n) > 0), key).toBe(true);
    const file = "public/data/graduation/links/" + major + "-" + year + ".json";
    const { years } = JSON.parse(readFileSync(file, "utf8"));
    for (const offering of Object.keys(years)) {
      const blocks: [Link | Missing, number[]][] = years[offering].blocks;
      const choices = blocks.flatMap(([link]) => typeof link === "string" ? [] : link.choices);
      expect(new Set(choices.map(c => c.index)).size, key + "/" + offering).toBe(route.select.length);
    }
  }
});

function selection(major: string, admission: number, offering = admission) {
  const root = "public/data/graduation/links/";
  const { ids } = JSON.parse(readFileSync(root + offering + ".json", "utf8"));
  const { years } = JSON.parse(readFileSync(root + major + "-" + admission + ".json", "utf8"));
  const blocks: [Link | Missing, number[]][] = years[offering].blocks;
  return (id: string) => {
    const position = ids.indexOf(id);
    expect(position, id).toBeGreaterThanOrEqual(0);
    const link = blocks.find(([, ranges]) => ranges.some((start, i) =>
      i % 2 === 0 && start <= position && position <= ranges[i + 1]))?.[0];
    return typeof link === "object" ? link.choices[0] : undefined;
  };
}

test("人文の主専攻別指定表、開講年と2025年の専門導入科目改訂を適用する", () => {
  const philosophy = selection("humanities-philosophy", 2023);
  expect(philosophy("AB60A11")?.index).toBe(0);
  expect(philosophy("AB61A11")).toMatchObject({ index: 1, included: [0] });
  expect(philosophy("AB61A31")).toBeUndefined();
  expect(philosophy("AB62K12")).toBeUndefined();
  expect(philosophy("AE56A11")?.index).toBe(4);
  const modern = selection("humanities-philosophy", 2025, 2026);
  expect(modern("AE56A11")?.index).toBe(0);
  expect(modern("AB61A31")).toMatchObject({ index: 2, included: [0] });
  expect(modern("AB70A11")).toBeUndefined();
  expect(modern("9004001")?.index).toBe(8);
  expect(modern("9901003")?.index).toBe(9);
});

test("比較文化は指定読替・除外と注9の対象範囲を区別する", () => {
  const find = selection("comparative-culture", 2026);
  expect(find("AC67002")?.index).toBe(0);
  expect(find("AC67012")?.index).toBe(0);
  expect(find("AB61A31")?.index).toBe(1);
  expect(find("AB62K12")).toBeUndefined();
  expect(find("AC53122")?.index).toBe(5);
  expect(find("AB98F42")?.index).toBe(6);
  expect(find("9901003")?.index).toBe(13);
  expect(find("AE56A11")?.index).toBe(2);
  expect(selection("comparative-culture", 2023)("AE56A11")?.index).toBe(11);
});

test("日本語・日本文化の個別枠とAE14の内数、旧入学年度限定科目", () => {
  for (const year of [2023, 2024, 2025, 2026]) {
    const find = selection("japanese-culture", year);
    expect(find("AE14B13")).toMatchObject({ index: 0, included: [0] });
    if (year === 2024) expect(find("AE14A12")).toBeUndefined();
    expect(find("AE10D12")?.index).toBe(4);
    expect(find("AE10E12")?.index).toBe(5);
    expect(find("AE56A11")?.index).toBe(7);
    expect(find("AE53B11")?.index).toBe(8);
    expect(find("AE53B21")).toBeUndefined();
    expect(find("AB60A11")?.index).toBe(10);
  }
});
