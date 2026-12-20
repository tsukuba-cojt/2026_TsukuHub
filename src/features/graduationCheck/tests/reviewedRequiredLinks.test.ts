import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import type { Link, Missing } from "../annualLinks";

function link(major: string, admission: number, offering: number, code: string): Link | Missing | undefined {
  const root = "public/data/graduation/links/";
  const { ids } = JSON.parse(readFileSync(root + offering + ".json", "utf8"));
  const { years } = JSON.parse(readFileSync(root + major + "-" + admission + ".json", "utf8"));
  const position = ids.indexOf(code);
  const blocks: [Link | Missing, number[]][] = years[offering].blocks;
  return blocks.find(([, runs]) => runs.some((from, i) =>
    i % 2 === 0 && from <= position && position <= runs[i + 1]))?.[0];
}

test("応用理工の並行クラスと主専攻別専攻実験を区別する", () => {
  for (const id of ["FF18684", "FF18694"]) {
    expect(link("applied-electron", 2023, 2026, id)).toMatchObject({ label: "応用理工・解析学B" });
  }
  expect(link("applied-electron", 2023, 2026, "FF20113")).not.toMatchObject({ slot: expect.any(Number) });
});

test("生物学の基礎生物学実験のI・II・IIIを同じ必修群に収録する", () => {
  for (const id of ["EB10013", "EB10023", "EB10033"]) {
    expect(link("biology", 2026, 2026, id)).toMatchObject({ label: "基礎生物学実験" });
  }
});

test("地球学の卒業研究は細則の12単位に対応する番号を使う", () => {
  expect(link("earth-environment", 2023, 2026, "EE51968")).toMatchObject({ label: "地球学卒業研究" });
  expect(link("earth-environment", 2023, 2026, "EE51918")).not.toMatchObject({ slot: expect.any(Number) });
});

test("芸術の卒業研究A・Bと領域特別演習I〜IIIを全領域について収録する", () => {
  for (const domain of "ABCDEFGHJKLNPQ") {
    for (const ending of ["9918", "9928"]) {
      expect(link("art-studies", 2026, 2026, "YB" + domain + ending))
        .toMatchObject({ label: "芸術卒業研究" });
    }
    for (const [ending, label] of [["9037", "I"], ["9047", "II"], ["9057", "III"]]) {
      expect(link("art-studies", 2026, 2026, "YB" + domain + ending))
        .toMatchObject({ label: "芸術領域特別演習" + label });
    }
  }
});
