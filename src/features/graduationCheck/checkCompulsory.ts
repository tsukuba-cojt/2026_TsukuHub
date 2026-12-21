/**
 * 必修科目の判定
 *
 * This file is derived from Mimori256/Graduation-Checker
 * (https://github.com/Mimori256/Graduation-Checker), src/features/checkCompulsory.ts.
 * Licensed under the Mozilla Public License, v. 2.0 (MPL-2.0).
 * If a copy of the MPL was not distributed with this file, You can obtain one
 * at https://mozilla.org/MPL/2.0/.
 *
 * 必修要件の3記法（要件データ側）:
 * - "科目名"                     … 確認済み番号を優先し、未登録なら科目名の完全一致
 * - "科目名//['代替1', '代替2']"  … 本体が見つからない場合、代替科目群すべての合格で充足
 * - "タグ::単位数"               … courseCodeTypes のタグに該当する科目群で指定単位以上
 *
 * マッチした科目は候補リストから消し込み、選択科目の判定で二重計上しない。
 */

import { courseCodeTypes } from "./data/courseCodeTypes";
import { compulsoryNameLookup } from "./courseIdentity";
import type { CompulsoryResult, Course, GradRequirement } from "./types";
import {
  beginWithMatch,
  isFailed,
  isPassed,
  sumUnits,
} from "./utils";

/**
 * 認定（認）で総合評価がつく必修英語は、CSV上の科目番号が要件の科目番号と
 * 一致しないため、科目名から科目番号プレフィックスへ読み替える。
 */
const certifiedEnglishIds: Record<string, string> = {
  "English Reading Skills I": "31H",
  "English Presentation Skills I": "31J",
  "English Reading Skills II": "31K",
  "English Presentation Skills II": "31L",
};

const normalizeCertifiedCourses = (courses: Course[]): Course[] =>
  courses.map((course) =>
    course.grade === "認" && certifiedEnglishIds[course.name] !== undefined
      ? { ...course, id: certifiedEnglishIds[course.name] }
      : course
  );

/**
 * 必修タグ超過分の選択振替（overflowTags）において、単位を分割せずに
 * 必修必要単位を満たしつつキャップ切り捨てによる端数損失を最小化する部分集合を選ぶ。
 */
export const selectMinimumOverflowSubset = (
  courses: Course[],
  minimumUnit: number,
): Course[] => {
  const rank = (c: Course) => isPassed(c.grade) ? 0 : isFailed(c.grade) ? 2 : 1;
  const ordered = [...courses].sort(
    (a, b) => rank(a) - rank(b) || b.unit - a.unit || a.year - b.year || a.id.localeCompare(b.id) || a.grade.localeCompare(b.grade),
  );
  const minSubsetAtLeast = (items: Course[], need: number): Course[] => {
    if (need <= 1e-9) return [];
    const total = items.reduce((sum, item) => sum + item.unit, 0);
    if (total <= need + 1e-9) return items;
    const scale = 10;
    const needInt = Math.round(need * scale);
    const dp = new Map<number, Course[]>([[0, []]]);
    for (const item of items) {
      const unitInt = Math.round(item.unit * scale);
      for (const [sumInt, list] of [...dp.entries()]) {
        const nextSum = sumInt + unitInt;
        const prev = dp.get(nextSum);
        if (!prev || prev.length > list.length + 1) {
          dp.set(nextSum, [...list, item]);
        }
      }
    }
    const reachable = [...dp.keys()].filter((sumInt) => sumInt >= needInt).sort((a, b) => a - b);
    return reachable.length > 0 ? dp.get(reachable[0])! : items;
  };
  const passed = ordered.filter((course) => isPassed(course.grade));
  const taking = ordered.filter((course) => !isPassed(course.grade) && !isFailed(course.grade));
  const failed = ordered.filter((course) => isFailed(course.grade));
  const chosenPassed = minSubsetAtLeast(passed, minimumUnit);
  const remaining = minimumUnit - chosenPassed.reduce((sum, course) => sum + course.unit, 0);
  const chosenTaking = remaining > 1e-9 ? minSubsetAtLeast(taking, remaining) : [];
  const remainingAfterTaking = remaining - chosenTaking.reduce((sum, course) => sum + course.unit, 0);
  const chosen = new Set<Course>([
    ...chosenPassed,
    ...chosenTaking,
    ...(remainingAfterTaking > 1e-9 ? failed : []),
  ]);
  return ordered.filter((course) => chosen.has(course));
};
/** "微分積分A//['微積分1', '微積分2']" 形式から科目名と代替科目リストを取り出す */
const parseAlternative = (
  entry: string
): { name: string; alternatives: string[] | null } => {
  if (!entry.includes("//")) return { name: entry, alternatives: null };
  const [name, altText] = entry.split("//");
  return {
    name,
    alternatives: JSON.parse(altText.replace(/'/g, '"')) as string[],
  };
};

export type CheckCompulsoryResult = {
  compulsoryResults: CompulsoryResult[];
  /** 必修にマッチしなかった残りの科目（選択判定の候補） */
  remainingCourses: Course[];
};

export const checkCompulsory = (
  courseListSource: Course[],
  requirement: GradRequirement,
  reservedForSelection?: ReadonlyMap<Course, unknown>,
): CheckCompulsoryResult => {
  const normalized = normalizeCertifiedCourses(courseListSource);
  const courseList = reservedForSelection?.size
    ? normalized.filter((course) => !reservedForSelection.has(course))
    : normalized;
  const consumed = new Set<Course>();
  const compulsoryResults: CompulsoryResult[] = [];
  const confirmedName = compulsoryNameLookup(requirement);

  const takeByName = (name: string): Course[] => {
    const matched = courseList.filter((course) => {
      if (consumed.has(course)) return false;
      const ids = requirement.courses.compulsoryCourseIdsByYear?.[course.year]?.[name]
        ?? requirement.courses.compulsoryCourseIds?.[name];
      const id = course.id.trim().toUpperCase();
      if (ids && id) return ids.includes(id);
      return course.name === name && !confirmedName(course);
    });
    for (const course of matched) consumed.add(course);
    return matched;
  };

  for (const entry of requirement.courses.compulsory) {
    const { name, alternatives } = parseAlternative(entry);

    // "微積分系::2//['微積分1', '微積分2', '微分積分A']" 形式:
    // 指定した科目名群から、合計で必要単位以上を修得すれば充足する。
    if (name.includes("::") && alternatives !== null) {
      const [label, unitText] = name.split("::");
      const minimumUnit = Number.parseInt(unitText, 10);
      const matched = alternatives.flatMap((courseName) => takeByName(courseName));
      compulsoryResults.push({
        name: label,
        isCourseGroup: true,
        passed: sumUnits(matched, true) >= minimumUnit,
        minimumUnit,
        courses: matched,
        alternative: alternatives.join(", "),
      });
      continue;
    }

    // タグ記法（例: "情報::4"）— 科目番号タグに該当する科目群で指定単位以上
    if (name.includes("::")) {
      const [tag, unitText] = name.split("::");
      const minimumUnit = Number.parseInt(unitText, 10);
      const { codes, except } = courseCodeTypes[tag];
      let matched = courseList.filter(
        (course) =>
          !consumed.has(course) &&
          beginWithMatch(course.id, codes) &&
          !beginWithMatch(course.id, except)
      );
      if (requirement.courses.overflowTags?.includes(tag)) {
        // 単位は分割しない。必修必要単位を満たす最小超過の部分集合を選び、残余を選択へ渡す。
        matched = selectMinimumOverflowSubset(matched, minimumUnit);
      }
      for (const course of matched) consumed.add(course);
      compulsoryResults.push({
        name: tag,
        isCourseGroup: true,
        passed: sumUnits(matched, true) >= minimumUnit,
        minimumUnit,
        courses: matched,
      });
      continue;
    }

    // 確認済み番号を優先し、番号なしの認定や未確認の要件は従来の名称で照合
    const matched = takeByName(name);
    if (matched.length > 0) {
      compulsoryResults.push({
        name,
        isCourseGroup: false,
        passed: matched.some((course) => !isFailed(course.grade)),
        courses: matched,
      });
      continue;
    }

    // 本体が見つからない場合、代替科目群（すべての合格が必要）で判定
    if (alternatives !== null) {
      const groups = alternatives.map(takeByName);
      const altCourses = groups.flat();
      const allFound = groups.every((group) => group.length > 0);
      compulsoryResults.push({
        name,
        isCourseGroup: false,
        passed:
          allFound && altCourses.every((course) => !isFailed(course.grade)),
        courses: altCourses,
        alternative: alternatives.join(", "),
      });
      continue;
    }

    // 未履修
    compulsoryResults.push({
      name,
      isCourseGroup: false,
      passed: false,
      courses: [],
    });
  }

  const replacements = requirement.courses.compulsoryReplacements;
  if (replacements) {
    const original = compulsoryResults.filter((result) => replacements.names.includes(result.name));
    const eligible = new Set(replacements.ids);
    if (original.every((result) => result.courses.length === 0)) {
      for (const id of replacements.onlyIfNoneTaken) eligible.add(id);
    }
    const missing = original.filter((result) => !result.passed);
    const candidates = courseList.filter((c) =>
      !consumed.has(c) && c.year === replacements.year && !isFailed(c.grade)
    ).sort((a, b) => Number(isPassed(b.grade)) - Number(isPassed(a.grade)));
    for (const course of candidates) {
      if (!missing.length) break;
      if (!eligible.delete(course.id.trim().toUpperCase())) continue;
      const target = missing.shift()!;
      target.courses.push(course);
      target.passed = true;
      consumed.add(course);
    }
  }

  return {
    compulsoryResults,
    remainingCourses: normalized.filter((course) => !consumed.has(course)),
  };
};

/**
 * 必修判定結果の取得単位数。
 * タグ記法の科目群は必要単位数でキャップする（参考リポジトリ準拠）。
 * includeTaking=true で履修中を含む見込み単位、false で確定単位。
 */
export const countCompulsoryUnits = (
  compulsoryResults: CompulsoryResult[],
  includeTaking: boolean
): number => {
  let total = 0;
  for (const result of compulsoryResults) {
    const units = sumUnits(result.courses, includeTaking);
    total +=
      result.isCourseGroup && result.minimumUnit !== undefined
        ? Math.min(units, result.minimumUnit)
        : units;
  }
  return total;
};
