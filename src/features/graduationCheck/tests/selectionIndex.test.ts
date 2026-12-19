import { expect, test } from "vitest";
import { checkGraduation } from "../checkGraduation";
import { gradRequirementData } from "../data/gradRequirementData";
import { lookupSelection, resolveSelections } from "../selectionIndex";
import type { Course, RequirementId } from "../types";
import { course } from "./helpers";

const five = (id: RequirementId, items: Course[]) =>
  checkGraduation(items, id, undefined, "five-category");

test("2023年度細則のHE36121は両主専攻で専門選択。後続行・表記差・不合格も照合する", () => {
  for (const rule of ["medical-science-22", "international-medical-science-22"] as const) {
    const foundation = course("HE20142", "旧表記", 1);
    const special = course(" he36121 ", "表記差", 1, "A", 2025);
    const failed = course("HE36111", "表記差", 1, "D");
    const result = five(rule, [foundation, special, failed]);
    expect(result.categories.map(c => c.earnedUnits)).toEqual([0, 1, 1, 0, 0]);
    expect(result.details.selectResults[0].courses).toEqual([special, failed]);
    expect(result.details.allocationTraces.find(t => t.course === special)?.assigned)
      .toMatchObject({ kind: "select", category: "specialized", ruleIndex: 0 });
    expect(five(rule, [course("HE36121", "ためになる内分泌代謝学", 1)])
      .categories[1].earnedUnits).toBe(1);
    expect(lookupSelection(rule, course("HE361210", "表記差", 1))).toBeUndefined();
    expect(lookupSelection(rule, course("HE3612", "表記差", 1))).toBeUndefined();
  }
});

test("同番号の主専攻別分類、入学年度、開講年度を分離する", () => {
  const intro = course("HE35071", "別表記", 1);
  expect(five("medical-science-22", [intro]).categories[0].earnedUnits).toBe(1);
  expect(five("international-medical-science-22", [intro]).categories[1].earnedUnits).toBe(1);
  const old = course("HE35051", "別表記", 1, "A", 2024);
  expect(lookupSelection("medical-science-22", old)?.category).toBe("specialized");
  expect(lookupSelection("medical-science-26", old)).toBeUndefined();
  expect(lookupSelection("medical-science-22", { ...old, year: 2026 })).toBeUndefined();
});

test("番号が確認された選択は未確認の必修名に先行し、既存の選択上限を守る", () => {
  const foundation = course("GA10101", "微分積分A", 2, "A", 2026);
  const regular = course("GA10201", "別表記", 1, "A", 2026);
  expect(five("mast-25", [foundation, regular]).categories.map(c => c.earnedUnits))
    .toEqual([0, 0, 3, 0, 0]);
  const items = [course("HE36121", "別表記", 1), course("HE36111", "別表記", 6)];
  expect(five("medical-science-22", items).categories[1].earnedUnits).toBe(6);
  expect(five("medical-science-22", [...items, items[0]]).categories[4].earnedUnits).toBe(0);
});

test("登録外の接頭辞・自由選択を残し、どの条件にも合わない科目は未分類", () => {
  const free = course("8049911", "自由科目", 1);
  const unknown = course("GC99999", "未分類", 1);
  const prefix = course("GC50001", "専門", 2);
  const result = five("mast-25", [free, unknown, prefix]);
  expect(result.categories.map(c => c.earnedUnits)).toEqual([0, 2, 0, 0, 1]);
  expect(result.details.uncountedCourses).toEqual([unknown]);
});

test("競合する候補、除外条件、確認済み必修は一つの選択先に固定しない", () => {
  const item = course("GA10101", "情報社会と法制度", 1, "A", 2026);
  const rule = structuredClone(gradRequirementData["mast-25"]);
  const resolve = () => resolveSelections([item], "mast-25", rule).get(item);
  expect(resolve()).toBe(rule.courses.select[1]);
  rule.courses.select[0][0].push("GA1");
  expect(resolve()).toBeUndefined();
  rule.courses.select[0][0].pop();
  rule.courses.select[1][6] = { excludeCodes: ["GA10101"] };
  expect(resolve()).toBeUndefined();
  rule.courses.select[1][6] = undefined;
  rule.courses.compulsoryCourseIds = { 必修: ["GA10101"] };
  expect(resolve()).toBeUndefined();
});
