import { readFileSync, readdirSync } from "node:fs";
import { expect, test } from "vitest";
import { checkGraduation } from "./legacyEngine";
import { supportedDepartments } from "../data/supportedDepartments";
import { parseGradesCsv } from "../parseCsv";
import type { RequirementId } from "../types";
import { course } from "./helpers";

test("フェーズ1の確認済み科目を旧方式の5分類で1件ずつ再判定する", () => {
  const routes = new Map<string, RequirementId>();
  for (const department of supportedDepartments) {
    for (const major of department.majors) {
      for (const { admissionYears, requirementId } of major.requirements) {
        for (const year of admissionYears) {
          routes.set([department.label, major.label, year].join("/"), requirementId);
        }
      }
    }
  }

  const links = new Map<string, string[]>();
  for (const year of [2023, 2024, 2025, 2026]) {
    const path = `public/data/graduation/tsukuba-${year}-cross-listings.json`;
    const { groups }: { groups: string[][] } = JSON.parse(readFileSync(path, "utf8"));
    for (const group of groups) {
      for (const code of group) links.set(year + code, group.filter(id => id !== code));
    }
  }

  const path = "src/features/graduationCheck/curriculum/maps/course-categories.tsv";
  const [header, ...lines] = readFileSync(path, "utf8").trimEnd().split(/\r?\n/);
  const fields = header.split("\t");
  const seen = new Set<string>();
  const differences: string[] = [];
  const duplicateErrors: string[] = [];
  let pending = 0;
  let corrected = 0;
  for (const line of lines) {
    const cells = line.split("\t");
    if (cells.length !== fields.length) throw Error("比較表の列数が不正です");
    const get = (key: string) => cells[fields.indexOf(key)];
    const route = [get("department"), get("major"), get("admissionYear")].join("/");
    // フェーズ1の旧ルールID・キャッシュ済み判定を現在の判定に流用しない。
    const id = routes.get(route);
    if (!id) throw Error(route);
    seen.add(route);
    if (get("verdict") === "判定不能") {
      pending++;
      continue;
    }
    // 同年KdBがない医学類2022の3行はフェーズ1と同じ比較用年度を使用。
    const year = Number(get("kdbYear") || get("admissionYear"));
    const item = course(get("code"), get("name"), Number(get("units")), "A", year);
    item.equivalentCourseIds = links.get(year + item.id);
    const result = checkGraduation([item], id, undefined, "five-category");
    const repeated = checkGraduation([item, { ...item }], id, undefined, "five-category");
    if (result.categories.some((c, i) => c.earnedUnits !== repeated.categories[i].earnedUnits ||
        c.prospectiveUnits !== repeated.categories[i].prospectiveUnits)) {
      duplicateErrors.push(route + "/" + item.id);
    }
    const { assigned } = result.details.allocationTraces[0];
    const actual = assigned.kind === "select" ? assigned.category : assigned.kind;
    // 2023.pdf p.34。専門選択はCB2、専門基礎必修の心理学概論は2単位のCC11211。
    // フェーズ1では同名の教職向けCB23481（1単位）を必修と誤抽出していた。
    const expected = route === "教育学類/教育学主専攻/2023" && item.id === "CB23481"
      ? "specialized" : get("expected");
    if (actual !== expected) {
      differences.push([route, item.id, expected, actual, get("regulationPage")].join("/"));
    } else if (actual !== get("actual")) corrected++;
  }
  expect(seen).toEqual(new Set(routes.keys()));
  expect(differences).toEqual([]);
  expect(duplicateErrors).toEqual([]);
  expect({ total: lines.length, pending, corrected }).toEqual({ total: 41477, pending: 25674, corrected: 21 });
}, 60000);

test.skip("旧ルール版のCSVも解析件数とエラーを維持する", () => {
  const dir = "src/features/graduationCheck/tests/data";
  const files = readdirSync(dir).filter(file => file.endsWith(".csv"));
  expect(files.length).toBeGreaterThanOrEqual(70);
  for (const file of files) {
    const path = dir + "/" + file;
    const { expected } = JSON.parse(readFileSync(path.replace(/\.csv$/, ".expected.json"), "utf8"));
    const parsed = parseGradesCsv(readFileSync(path, "utf8"));
    expect(parsed.errors, file).toEqual(expected.csvErrors);
    expect(parsed.courses, file).toHaveLength(expected.courseCount);
  }
});
