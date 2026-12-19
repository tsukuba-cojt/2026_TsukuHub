import { expect, test } from "vitest";
import { checkCompulsory } from "../checkCompulsory";
import { checkGraduation } from "../checkGraduation";
import { gradRequirementData } from "../data/gradRequirementData";
import { supportedDepartments } from "../data/supportedDepartments";
import type { Course, RequirementId } from "../types";
import { course } from "./helpers";

const earned = (rule: RequirementId, ...courses: Course[]) =>
  checkGraduation(courses, rule, undefined, "five-category").categories[0].earnedUnits;

test("全専攻・入学年度で確認済み番号は表記差を許容し、同名の別番号を拒否する", () => {
  let routes = 0;
  const errors: string[] = [];
  for (const department of supportedDepartments) {
    for (const major of department.majors) {
      for (const { requirementId, admissionYears } of major.requirements) {
        const rule = gradRequirementData[requirementId];
        const ids = rule.courses.compulsoryCourseIds!;
        expect(Object.keys(ids).length).toBeGreaterThan(0);
        for (const year of admissionYears) {
          routes++;
          for (const [name, codes] of Object.entries(ids)) {
            const active = rule.courses.compulsoryCourseIdsByYear?.[year]?.[name] ?? codes;
            const other = course("ZZ99999", name, 1, "A", year);
            for (const code of active) {
              const renamed = course(code, "表記差", 1, "A", year);
              const { remainingCourses } = checkCompulsory([other, renamed], rule);
              if (remainingCourses.length !== 1 || remainingCourses[0] !== other) {
                errors.push([requirementId, year, name, code].join("/"));
              }
            }
          }
        }
      }
    }
  }
  expect(routes).toBe(198);
  expect(errors).toEqual([]);
});

test("教育学類の専門基礎2単位と同名の教職科目、他学類の卒業研究を区別する", () => {
  expect(earned("education-23", course("CB23481", "心理学概論", 1),
    course("HE39023", "卒業研究", 4), course("CC11211A", "心理学概論", 2))).toBe(0);
  expect(earned("education-23", course(" cc11211 ", "異表記", 2),
    course("CB21928", "9月卒業", 6))).toBe(8);
  expect(earned("education-23", course("", "心理学概論", 2, "認"))).toBe(2);
});

test("開講年の番号変更と同一必修の再履修を区別する", () => {
  const old = course("GC12701", "旧表記", 2, "A", 2025);
  const current = course("GC12791", "新表記", 2, "A", 2026);
  expect(earned("mast-25", old)).toBe(2);
  expect(earned("mast-25", current)).toBe(2);
  expect(earned("mast-25", old, current)).toBe(2);
  expect(earned("mast-25", { ...current, year: 2025, name: "プログラミング" })).toBe(0);
  expect(earned("medicine-22", course("HB33312", "TOEFL演習", 1, "A", 2025))).toBe(0);
  expect(earned("medicine-22", course("HB13222", "TOEFL演習", 1, "A", 2024))).toBe(0);
  expect(earned("bioresources-24", course("EC11222", "生物資源科学演習", 1, "A", 2025))).toBe(0);
});

test("入学年で心理学統計法を切り替え、履修した年で上書きしない", () => {
  const first = course("CC11231", "心理学統計法I", 2, "A", 2026);
  const second = course("CC11241", "心理学統計法II", 2, "A", 2026);
  expect(earned("disability-23", first)).toBe(0);
  expect(earned("disability-23", second)).toBe(2);
  expect(earned("disability-25", first)).toBe(2);
  expect(earned("disability-25", second)).toBe(0);
});

test("卒業期ごとの指定候補は対象専攻と開講年を照合する", () => {
  const thesis = course("AB71K48", "題名の変更", 6, "A", 2025);
  expect(earned("humanities-history-24", thesis)).toBe(6);
  expect(earned("humanities-history-24", { ...thesis, year: 2026, name: "卒業論文（日本史学）" })).toBe(0);
  expect(earned("humanities-linguistics-24", { ...thesis, name: "卒業論文（日本語学）" })).toBe(0);
  expect(earned("bioresources-24", course("CE21918", "卒業研究Ⅰ", 5, "A", 2025))).toBe(0);
});

test("医療科学の専攻別必修と日本芸術の共通必修を区別する", () => {
  const intro = course("HE35071", "医療科学概論", 1);
  const languages = [course("HE40061", "医科学専門語学I", 3), course("HE40071", "医科学専門語学II", 3)];
  expect(earned("medical-science-26", intro, ...languages)).toBe(1);
  expect(earned("international-medical-science-26", intro, ...languages)).toBe(6);
  expect(earned("international-medical-science-26", course("HE39023", "卒業研究", 4))).toBe(0);
  expect(earned("japanese-art-22", course("1125102", "通常", 1),
    course("1122502", "Japan-Expert", 1), course("1228721", "学問への誘い", 1))).toBe(3);
});

test("2026年度のスポーツキャリア形成は旧3科目の不足分に限定する", () => {
  const old = course("W160361", "スポーツキャリア形成I", 1, "A", 2025);
  const a = course("W160361", "スポーツキャリア形成A", 1, "A", 2026);
  const b = course("W160381", "スポーツキャリア形成B", 1, "A", 2026);
  const extra = course("W160631", "スポーツキャリア形成", 1, "A", 2026);
  expect(earned("physical-education-22", old, a, b)).toBe(3);
  expect(earned("physical-education-22", old, extra)).toBe(1);
  expect(earned("physical-education-22", a, b, extra)).toBe(3);
  expect(earned("physical-education-26", old, extra)).toBe(0);
  expect(earned("physical-education-26", a, b)).toBe(2);
});

test("読み替え組の一方だけが番号確認済みでも、両方の合格を要求する", () => {
  const base = gradRequirementData["mast-25"];
  const rule = { ...base, courses: { ...base.courses,
    compulsory: ["本体//['旧A', '旧B']"], compulsoryCourseIds: { 旧A: ["XX00001"] },
  } };
  const run = (items: Course[]) => checkCompulsory(items, rule).compulsoryResults[0].passed;
  const a = course("XX00001", "変更後の表記", 1);
  const b = course("YY00001", "旧B", 1);
  expect(run([a, b])).toBe(true);
  expect(run([a])).toBe(false);
  expect(run([course("YY00002", "旧A", 1), b])).toBe(false);
  expect(run([a, course("YY00001", "旧B", 1, "D")])).toBe(false);
  // 本体と同じ表示名でも、確認済みの旧Aの番号を優先する。
  expect(run([{ ...a, name: "本体" }])).toBe(false);
});
