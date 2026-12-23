/**
 * 区分別の単位集計。科目の割り当て規則は扱わない。
 *
 * This file contains code derived from Mimori256/Graduation-Checker
 * (https://github.com/Mimori256/Graduation-Checker), MPL-2.0.
 * See LICENSE in this directory.
 */

import { categoryLabels, categoryOrder } from "./categoryMapping";
import { courseCountRequirementItems } from "./courseCount";
import { countCompulsoryUnits } from "./checkCompulsory";
import { listRequirementGroups } from "./requirementGroups";
import { requirementItemStatus } from "./requirementStatus";
import type {
  CategoryKey,
  CategoryResult,
  Course,
  CompulsoryResult,
  GradRequirement,
  RequirementItemProgress,
  SelectResult,
  UnitProgress,
} from "./types";
import { isPassed, sumUnits } from "./utils";

export const makeProgress = (
  requiredUnits: number,
  earnedUnits: number,
  prospectiveUnits: number
): UnitProgress => {
  const percent = requiredUnits > 0 ? (earnedUnits / requiredUnits) * 100 : 0;
  const prospectivePercent =
    requiredUnits > 0 ? (prospectiveUnits / requiredUnits) * 100 : 0;
  return {
    requiredUnits,
    earnedUnits,
    prospectiveUnits,
    percent,
    percentClamped: Math.min(percent, 100),
    prospectivePercent,
    prospectivePercentClamped: Math.min(prospectivePercent, 100),
  };
};

export type GraduationProgressResult = {
  categories: CategoryResult[];
  summary: UnitProgress & {
    shortageUnits: number;
    prospectiveShortageUnits: number;
    isSatisfied: boolean;
    isProspectivelySatisfied: boolean;
    unsatisfiedRequirementCount: number;
    prospectivelyUnsatisfiedRequirementCount: number;
  };
  requirementItems: RequirementItemProgress[];
  unmappedGroupUnits: Record<string, number>;
};

const compulsoryRequirementItems = (
  compulsoryResults: CompulsoryResult[]
): RequirementItemProgress[] =>
  compulsoryResults.map((result, index) => {
    const minimumUnits = result.minimumUnit ?? null;
    const maximumUnits = result.creditSplit ? 1 : Infinity;
    const earnedUnits = Math.min(sumUnits(result.courses, false), maximumUnits);
    const prospectiveUnits = Math.min(sumUnits(result.courses, true), maximumUnits);
    const alternativeNames = result.alternative?.split(", ") ?? null;
    const hasPassedAlternatives = (includeTaking: boolean) =>
      alternativeNames?.every((name) =>
        result.courses.some(
          (course) =>
            course.name === name &&
            (includeTaking ? course.grade !== "D" && course.grade !== "F" : isPassed(course.grade))
        )
      ) ?? false;
    const isSatisfied = result.isCourseGroup
      ? earnedUnits >= (minimumUnits ?? 0)
      : alternativeNames === null
        ? result.earnedAlternative ?? result.courses.some((course) => isPassed(course.grade))
        : hasPassedAlternatives(false);
    const isProspectivelySatisfied = result.isCourseGroup
      ? prospectiveUnits >= (minimumUnits ?? 0)
      : alternativeNames === null
        ? result.passed
        : hasPassedAlternatives(true);

    return {
      id: `compulsory-${index}`,
      kind: "compulsory",
      label: result.name,
      category: "compulsory",
      minimumUnits,
      maximumUnits: result.isCourseGroup ? minimumUnits : null,
      earnedUnits:
        minimumUnits === null ? earnedUnits : Math.min(earnedUnits, minimumUnits),
      prospectiveUnits:
        minimumUnits === null
          ? prospectiveUnits
          : Math.min(prospectiveUnits, minimumUnits),
      isSatisfied,
      isProspectivelySatisfied,
      courses: result.courses,
      isManualClassification: result.isManualClassification === true,
    };
  });

// 関連Cの上限は単一科目にも5区分全体にも同じ言語別集計を使う。
export function selectCredits(result: SelectResult, taking: boolean, courses = result.courses) {
  if (!result.languageBuckets) return { units: sumUnits(courses, taking), met: true };
  const eligible = new Set(courses);
  let units = 0, met = false;
  for (const [key, rows] of Object.entries(result.languageBuckets)) {
    const credits = Math.min(4, sumUnits(rows.filter(c => eligible.has(c)), taking));
    units += credits;
    if (credits >= 4 && (key === "31" || key === result.approvedLanguage)) met = true;
  }
  return { units, met };
}

const selectRequirementItems = (
  selectResults: SelectResult[],
  categoryByGroup: Map<number, Exclude<CategoryKey, "compulsory">>
): RequirementItemProgress[] =>
  selectResults.flatMap((result, index) => {
    const earned = selectCredits(result, false), projected = selectCredits(result, true);
    const earnedUnits = Math.min(earned.units, result.maximum);
    const prospectiveUnits = Math.min(
      projected.units,
      result.maximum
    );
    const minimumCount = result.minimumCourseCount ?? 0;
    const passed = result.courses.filter(c => isPassed(c.grade)).length;
    const prospective = result.courses.filter(c => isPassed(c.grade) || c.grade === "履修中").length;
    const parent: RequirementItemProgress = {
      id: `select-${index}`,
      kind: "select",
      label: result.message,
      category: categoryByGroup.get(result.group) ?? null,
      minimumUnits: result.minimum,
      maximumUnits: result.maximum,
      earnedUnits,
      prospectiveUnits,
      isSatisfied: earned.met && earnedUnits >= result.minimum && passed >= minimumCount,
      isProspectivelySatisfied: projected.met && prospectiveUnits >= result.minimum && prospective >= minimumCount,
      ...(minimumCount ? { courseCount: {
        minimum: minimumCount, earned: passed, prospective, unknown: 0, prospectiveUnknown: 0,
        status: passed >= minimumCount ? "satisfied" as const : "unsatisfied" as const,
        prospectiveStatus: prospective >= minimumCount ? "satisfied" as const : "unsatisfied" as const,
      } } : {}),
      courses: result.courses,
      isManualClassification: result.isManualClassification === true,
    };
    const included = (result.minimumIncludedResults ?? []).map(
      (includedResult, includedIndex): RequirementItemProgress => {
        const includedEarned = sumUnits(includedResult.courses, false);
        const includedProspective = sumUnits(includedResult.courses, true);
        const unknownUnits = sumUnits(includedResult.unknownCourses ?? [], false);
        const prospectiveUnknownUnits = sumUnits(includedResult.unknownCourses ?? [], true);
        const status = (known: number, unknown: number) => known >= includedResult.minimum
          ? "satisfied" as const : known + unknown >= includedResult.minimum ? "unknown" as const : "unsatisfied" as const;
        return {
          id: `select-${index}-included-${includedIndex}`,
          kind: "select",
          label: includedResult.label,
          category: categoryByGroup.get(result.group) ?? null,
          minimumUnits: includedResult.minimum,
          maximumUnits: null,
          earnedUnits: includedEarned,
          prospectiveUnits: includedProspective,
          isSatisfied: includedEarned >= includedResult.minimum,
          isProspectivelySatisfied:
            includedProspective >= includedResult.minimum,
          courses: [...includedResult.courses, ...(includedResult.unknownCourses ?? [])],
          isManualClassification: false,
          ...(includedResult.unknownCourses ? { attributeEvaluation: {
            status: status(includedEarned, unknownUnits),
            prospectiveStatus: status(includedProspective, prospectiveUnknownUnits),
            unknownUnits, prospectiveUnknownUnits,
          } } : {}),
        };
      },
    );
    return [parent, ...included];
  });

export const calculateGraduationProgress = (
  requirement: GradRequirement,
  compulsoryResults: CompulsoryResult[],
  selectResults: SelectResult[],
  evaluationMode: "five-category" | "detailed" = "detailed",
  reviewRequirementIds?: readonly string[],
): GraduationProgressResult => {
  if (evaluationMode === "five-category") {
    return calculateFiveCategoryProgress(requirement, compulsoryResults, selectResults, reviewRequirementIds);
  }
  const { compulsorySumUnit, selectMinimumUnit, enforceSelectMinimums } =
    requirement.courses;
  const groups = listRequirementGroups(requirement);
  const categoriesByGroup = new Map(
    groups.flatMap((group) =>
      group.category === null ? [] : [[group.groupNo, group.category] as const]
    )
  );
  const requirementItems = [
    ...compulsoryRequirementItems(compulsoryResults).filter((_, i) => !compulsoryResults[i].conditional),
    ...selectRequirementItems(selectResults, categoriesByGroup),
    ...courseCountRequirementItems(requirement, selectResults),
  ];
  const groupUnits = groups.map((group) => {
    const results = selectResults.filter(
      (result) => result.group === group.groupNo
    );
    const count = (includeTaking: boolean) => {
      const units = results.map((result) => ({
        minimum: result.minimum,
        units: Math.min(selectCredits(result, includeTaking).units, result.maximum),
        isManualClassification: result.isManualClassification === true,
      }));
      const total = units.reduce((sum, result) => sum + result.units, 0);
      if (!enforceSelectMinimums) return Math.min(total, group.maximum);

      // 既存APIでは、このフラグを持つ要件だけ小区分不足を区分進捗へ
      // 反映している。5区分だけを選ぶ手動分類には小区分を特定する情報がないため、
      // 手動分類分はこの減算へ混ぜず、既存要件の進捗へ別途加算する。
      const automaticUnits = units.filter(
        (result) => !result.isManualClassification
      );
      const manuallyClassifiedUnits = units
        .filter((result) => result.isManualClassification)
        .reduce((sum, result) => sum + result.units, 0);
      const automaticTotal = automaticUnits.reduce(
        (sum, result) => sum + result.units,
        0
      );
      const minimumShortage = automaticUnits.reduce(
        (sum, result) => sum + Math.max(result.minimum - result.units, 0),
        0
      );
      const progressMaximum =
        minimumShortage > 0
          ? Math.max(group.minimum - minimumShortage, 0)
          : group.maximum;
      const automaticProgress = Math.min(automaticTotal, progressMaximum);
      return Math.min(
        automaticProgress + manuallyClassifiedUnits,
        group.maximum
      );
    };
    return { ...group, earned: count(false), prospective: count(true) };
  });

  for (const [index, constraint] of (requirement.courses.aggregateRequirements ?? []).entries()) {
    const sourceGroups = groupUnits.filter((group) => constraint.sourceGroups.includes(group.groupNo));
    const earned = sourceGroups.reduce((sum, group) => sum + group.earned, 0);
    const prospective = sourceGroups.reduce((sum, group) => sum + group.prospective, 0);
    requirementItems.push({
      id: `aggregate-${index}`, kind: "select", label: constraint.label,
      category: categoriesByGroup.get(constraint.group) ?? null,
      minimumUnits: constraint.minimum, maximumUnits: constraint.maximum ?? null,
      earnedUnits: Math.min(earned, constraint.maximum ?? Infinity),
      prospectiveUnits: Math.min(prospective, constraint.maximum ?? Infinity),
      isSatisfied: earned >= constraint.minimum, isProspectivelySatisfied: prospective >= constraint.minimum,
      courses: selectResults.filter((result) => constraint.sourceGroups.includes(result.group)).flatMap((result) => result.courses),
      isManualClassification: false,
    });
  }
  const compulsoryEarned = countCompulsoryUnits(compulsoryResults, false);
  const compulsoryProspective = countCompulsoryUnits(compulsoryResults, true);
  const categories: CategoryResult[] = [
    (() => {
      const items = requirementItems.filter(
        (item) => item.category === "compulsory"
      );
      const unsatisfiedRequirementCount = items.filter(
        (item) => !item.isSatisfied
      ).length;
      const prospectivelyUnsatisfiedRequirementCount = items.filter(
        (item) => !item.isProspectivelySatisfied
      ).length;
      return {
      category: "compulsory",
      label: categoryLabels.compulsory,
      ...makeProgress(compulsorySumUnit, compulsoryEarned, compulsoryProspective),
      isSatisfied:
        compulsoryEarned >= compulsorySumUnit &&
        unsatisfiedRequirementCount === 0,
      isProspectivelySatisfied:
        compulsoryProspective >= compulsorySumUnit &&
        prospectivelyUnsatisfiedRequirementCount === 0,
      unsatisfiedRequirementCount,
      prospectivelyUnsatisfiedRequirementCount,
      };
    })(),
  ];
  const unmappedGroupUnits: Record<string, number> = {};
  for (const group of groupUnits) {
    if (group.category === null) {
      unmappedGroupUnits[group.label] = group.prospective;
      continue;
    }
    const items = requirementItems.filter(
      (item) => item.category === group.category
    );
    const unsatisfiedRequirementCount = items.filter(
      (item) => !item.isSatisfied
    ).length;
    const prospectivelyUnsatisfiedRequirementCount = items.filter(
      (item) => !item.isProspectivelySatisfied
    ).length;
    categories.push({
      category: group.category,
      label: categoryLabels[group.category],
      maxUnits: group.maximum,
      ...makeProgress(group.minimum, group.earned, group.prospective),
      isSatisfied:
        group.earned >= group.minimum && unsatisfiedRequirementCount === 0,
      isProspectivelySatisfied:
        group.prospective >= group.minimum &&
        prospectivelyUnsatisfiedRequirementCount === 0,
      unsatisfiedRequirementCount,
      prospectivelyUnsatisfiedRequirementCount,
    });
  }

  const requiredTotal = compulsorySumUnit + selectMinimumUnit;
  const selectEarned = Math.min(
    groupUnits.reduce((total, group) => total + group.earned, 0),
    selectMinimumUnit
  );
  const selectProspective = Math.min(
    groupUnits.reduce((total, group) => total + group.prospective, 0),
    selectMinimumUnit
  );
  const summary = makeProgress(
    requiredTotal,
    compulsoryEarned + selectEarned,
    compulsoryProspective + selectProspective
  );
  const unsatisfiedRequirementCount = requirementItems.filter(
    (item) => !item.isSatisfied
  ).length;
  const prospectivelyUnsatisfiedRequirementCount = requirementItems.filter(
    (item) => !item.isProspectivelySatisfied
  ).length;
  const groupsSatisfied = groupUnits.every(
    (group) => group.earned >= group.minimum
  );
  const groupsProspectivelySatisfied = groupUnits.every(
    (group) => group.prospective >= group.minimum
  );

  return {
    categories,
    summary: {
      ...summary,
      shortageUnits: Math.max(compulsorySumUnit - compulsoryEarned, 0) + selectMinimumUnit - selectEarned,
      prospectiveShortageUnits: Math.max(compulsorySumUnit - compulsoryProspective, 0) + selectMinimumUnit - selectProspective,
      isSatisfied:
        compulsoryEarned >= compulsorySumUnit && selectEarned >= selectMinimumUnit &&
        groupsSatisfied &&
        unsatisfiedRequirementCount === 0,
      isProspectivelySatisfied:
        compulsoryProspective >= compulsorySumUnit && selectProspective >= selectMinimumUnit &&
        groupsProspectivelySatisfied &&
        prospectivelyUnsatisfiedRequirementCount === 0,
      unsatisfiedRequirementCount,
      prospectivelyUnsatisfiedRequirementCount,
    },
    requirementItems,
    unmappedGroupUnits,
  };
};

/** 表示は5分類。対応表からの算入では小区分上限を適用し、達成可否は詳細条件で判定。 */
const calculateFiveCategoryProgress = (
  requirement: GradRequirement,
  compulsoryResults: CompulsoryResult[],
  selectResults: SelectResult[],
  reviewRequirementIds?: readonly string[],
): GraduationProgressResult => {
  const groups = listRequirementGroups(requirement);
  const mapped = selectResults.some(result => result.mapped);
  const automaticOnly = mapped || reviewRequirementIds !== undefined;
  const detailed = calculateGraduationProgress(requirement,
    automaticOnly ? compulsoryResults.filter(r => !r.isManualClassification) : compulsoryResults,
    automaticOnly ? selectResults.filter(r => !r.isManualClassification) : selectResults);
  const pending = new Set(reviewRequirementIds);
  const requirementItems = detailed.requirementItems.map(item =>
    pending.has(item.id) || pending.has(item.id.split("-included-")[0])
      ? { ...item, requiresReview: true, isSatisfied: false, isProspectivelySatisfied: false }
      : item);
  const itemCounts = (items: RequirementItemProgress[]) => ({
    unsatisfiedRequirementCount: items.filter(item => requirementItemStatus(item) === "unsatisfied").length,
    prospectivelyUnsatisfiedRequirementCount: items.filter(item => requirementItemStatus(item, true) === "unsatisfied").length,
    reviewRequirementCount: items.filter(item => requirementItemStatus(item) === "unknown").length,
    prospectivelyReviewRequirementCount: items.filter(item => requirementItemStatus(item, true) === "unknown").length,
  });
  const categories = categoryOrder.map((category): CategoryResult => {
    const categoryGroups = groups.filter((group) => group.category === category);
    const required = category === "compulsory" ? requirement.courses.compulsorySumUnit
      : categoryGroups.reduce((sum, group) => sum + group.minimum, 0);
    const maximum = categoryGroups.reduce((sum, group) => sum + group.maximum, 0);
    const countUnits = (includeTaking: boolean) => {
      if (category === "compulsory") {
        if (mapped) return countCompulsoryUnits(compulsoryResults, includeTaking);
        const courses = new Set(compulsoryResults.flatMap((result) => result.courses));
        return sumUnits([...courses], includeTaking);
      }
      let total = 0;
      const seen = new Set<Course>();
      for (const result of selectResults) {
        if (!categoryGroups.some((group) => group.groupNo === result.group)) continue;
        const unique = result.courses.filter((course) => {
          if (seen.has(course)) return false;
          seen.add(course);
          return true;
        });
        const units = selectCredits(result, includeTaking, unique).units;
        const capped = result.mapped || requirement.courses.cappedSelectGroups?.includes(result.group) ||
          requirement.courses.overflowTags?.some((tag) => result.codes.includes("*" + tag));
        total += capped ? Math.min(units, result.maximum) : units;
      }
      return Math.min(total, maximum);
    };
    const earned = countUnits(false);
    const prospective = countUnits(true);
    const counts = itemCounts(requirementItems.filter(item => item.category === category));
    return {
      category, label: categoryLabels[category],
      ...(category === "compulsory" ? {} : { maxUnits: maximum }),
      ...makeProgress(required, earned, prospective),
      isSatisfied: earned >= required,
      isProspectivelySatisfied: prospective >= required,
      ...counts,
    };
  });
  // 個別の最低単位を確保し、合同上限の超過分だけを対象区分から除く。
  for (const rule of requirement.courses.aggregateRequirements ?? []) {
    if (rule.maximum === undefined) continue;
    const inScope = new Set(groups.filter(g => rule.sourceGroups.includes(g.groupNo)).map(g => g.category));
    const target = categories.find(c => groups.some(g => g.groupNo === rule.group && g.category === c.category));
    if (!target) continue;
    const rest = categories.filter(c => c !== target && c.category !== "compulsory" && inScope.has(c.category));
    const cap = (field: "earnedUnits" | "prospectiveUnits") =>
      Math.min(target[field], Math.max(target.requiredUnits, rule.maximum! - rest.reduce((n, c) => n + c[field], 0)));
    Object.assign(target, makeProgress(target.requiredUnits, cap("earnedUnits"), cap("prospectiveUnits")));
  }
  const required = requirement.courses.compulsorySumUnit + requirement.courses.selectMinimumUnit;
  const totals = (prospective: boolean) => {
    const field = prospective ? "prospectiveUnits" : "earnedUnits";
    const compulsory = categories[0][field];
    const selected = Math.min(requirement.courses.selectMinimumUnit,
      categories.slice(1).reduce((sum, category) => sum + category[field], 0));
    // 必修の超過分で選択の不足を埋めない。選択全体と各区分の不足は重複する。
    const compulsoryShortage = Math.max(0, categories[0].requiredUnits - compulsory);
    const categoryShortage = categories.slice(1).reduce((sum, category) =>
      sum + Math.max(0, category.requiredUnits - category[field]), 0);
    return {
      units: compulsory + selected,
      shortage: compulsoryShortage + Math.max(requirement.courses.selectMinimumUnit - selected, categoryShortage),
    };
  };
  const earned = totals(false);
  const prospective = totals(true);
  const summary = makeProgress(required, earned.units, prospective.units);
  const counts = itemCounts(requirementItems);
  const shortageUnits = earned.shortage;
  const prospectiveShortageUnits = prospective.shortage;
  return {
    categories,
    summary: {
      ...summary, shortageUnits, prospectiveShortageUnits, ...counts,
      isSatisfied: shortageUnits === 0 && !counts.unsatisfiedRequirementCount && !counts.reviewRequirementCount &&
        (!automaticOnly || detailed.summary.isSatisfied),
      isProspectivelySatisfied: prospectiveShortageUnits === 0 && !counts.prospectivelyUnsatisfiedRequirementCount &&
        !counts.prospectivelyReviewRequirementCount && (!automaticOnly || detailed.summary.isProspectivelySatisfied),
    },
    requirementItems,
    unmappedGroupUnits: detailed.unmappedGroupUnits,
  };
};
