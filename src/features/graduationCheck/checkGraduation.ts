/**
 * 卒業要件チェックのオーケストレータ。各段階の実装は専用モジュールへ委譲する。
 *
 * This file is derived from Mimori256/Graduation-Checker
 * (https://github.com/Mimori256/Graduation-Checker), MPL-2.0.
 * See LICENSE in this directory.
 */

import { loadAnnualLinks } from "./annualLinks";
import { allocateLinks } from "./allocateLinks";
import { GraduationCatalogError } from "./graduationCatalog";
import { gradRequirementData } from "./data/requirementDefinitions";
import { supportedDepartments } from "./data/supportedDepartments";
import { attachCatalogEquivalencies } from "./graduationCatalog";
import { calcARatePercent, calcGpa, GPA_MAX } from "./gpa";
import { calculateGraduationProgress } from "./progress";
import { requirementItemStatus } from "./requirementStatus";
import { isFailed } from "./utils";
import type { CategoryKey, Course, GraduationCheckReport, GraduationStudentContext, RequirementId } from "./types";

export const listStudentCourseOptions = (requirementId: RequirementId | null) =>
  requirementId === null ? [] : gradRequirementData[requirementId].courses.studentCourseOptions ?? [];

/** 運用対象で使うルール版の一覧。対応入学年度は supportedDepartments で管理する。 */
export const listSupportedRequirements = () =>
  [...new Set(supportedDepartments.flatMap((department) => department.majors.flatMap(
    (major) => major.requirements.map((entry) => entry.requirementId),
  )))].map((id) => ({
    id,
    ...gradRequirementData[id].header,
  }));

/** 学類名・入学年度から要件データの候補キーを返す。 */
export const resolveRequirementIds = (
  department: string,
  admissionYear: number | string
): RequirementId[] => {
  const normalize = (name: string) => name.replaceAll("・", "");
  const year = Number(admissionYear);
  if (!Number.isFinite(year)) return [];

  const supported = supportedDepartments.find(
    (candidate) => normalize(candidate.label) === normalize(department)
  );
  return (
    supported?.majors.flatMap((major) =>
      major.requirements
        .filter((requirement) => requirement.admissionYears.includes(year))
        .map((requirement) => requirement.requirementId)
    ) ?? []
  );
};

/** 入学年度はルール版の末尾から推測しない。 */
export async function checkGraduationWithCatalog(
  courses: Course[], requirementId: RequirementId, universitySlug: string,
  admissionYear: number, studentContext?: GraduationStudentContext, csvErrorCount = 0,
): Promise<GraduationCheckReport> {
  if (universitySlug !== "tsukuba") throw new GraduationCatalogError("対象大学の対応表がありません。");
  const requirement = gradRequirementData[requirementId];
  const prepared = await attachCatalogEquivalencies(courses, universitySlug);
  const source = await loadAnnualLinks(prepared.courses, requirementId, admissionYear, requirement);
  if (csvErrorCount) {
    source.issues.push("CSVの" + csvErrorCount + "行を集計できませんでした。");
    source.review = true;
  }
  const gpa = calcGpa(courses);
  return {
    evaluationMode: "five-category",
    studentContext,
    allocationSource: source,
    ...evaluateAllocation(source, requirementId, admissionYear, studentContext),
    requirement: { id: requirementId, ...requirement.header, enrollYear: admissionYear },
    catalogVerification: prepared.verification,
    gpa: { value: gpa.value, max: GPA_MAX, targetUnits: gpa.targetUnits, aRatePercent: calcARatePercent(courses) },
  };
}

export function evaluateAllocation(source: NonNullable<GraduationCheckReport["allocationSource"]>,
  requirementId: RequirementId, admissionYear: number, studentContext?: GraduationStudentContext,
  manual?: ReadonlyMap<Course, CategoryKey>) {
  const { matches, sections, revisions, minimumCourses, conditionalRequired } = source;
  const requirement = gradRequirementData[requirementId];
  const allocation = allocateLinks(matches, requirement, studentContext, minimumCourses, revisions, admissionYear, manual);
  const pending = new Set(source.reviewRequirementIds);
  const sectionNotices = allocation.allocationTraces.flatMap(item => {
    const { course, assigned } = item;
    if (assigned.kind === "uncounted" || isFailed(course.grade)) return [];
    const section = sections.get(course) ?? (assigned.label === "比較文化第一専門外国語"
      ? "学類の掲示で所属班を確認してください。" : undefined);
    item.notice = [section, item.notice].filter(Boolean).join(" ") || undefined;
    const link = matches.get(course);
    if (item.status === "provisional" || assigned.label === "比較文化第一専門外国語" ||
      (typeof link === "object" && (link.condition && studentContext?.[link.condition] === undefined ||
        link.designatedTrack && !studentContext?.courseKey))) {
      if (assigned.kind === "select") pending.add("select-" + assigned.ruleIndex);
      else for (const option of item.requiredCandidates ?? []) pending.add("compulsory-" + option.slot);
    }
    if (!item.notice) return [];
    if (item.status === "confirmed") item.status = "personal";
    const status = item.status === "provisional" ? "暫定分類" : "分類済み";
    const credit = assigned.label === "比較文化第一専門外国語"
      ? "必修に" + course.unit + "単位を" + (course.grade === "履修中" ? "見込み計上" : "計上済み")
      : status;
    return [course.year + "年度 " + course.id + " " + course.name + " → " + assigned.label +
      "（" + credit + "）。\n" + item.notice];
  });
  for (const i of conditionalRequired ?? []) allocation.compulsoryResults[i].conditional = true;
  const reviewRequirementIds = [...pending];
  const progress = calculateGraduationProgress(requirement, allocation.compulsoryResults,
    allocation.selectResults, "five-category", reviewRequirementIds);
  const needsReview = source.review || sectionNotices.length > 0 || allocation.uncountedCourses.length > 0 ||
    allocation.allocationTraces.some(t => t.status === "provisional") ||
    progress.requirementItems.some(item =>
      requirementItemStatus(item) === "unknown" || requirementItemStatus(item, true) === "unknown");
  return {
    needsReview, sectionNotices, reviewRequirementIds, auditStatus: source.auditStatus, reviewReasons: source.issues,
    summary: {
      ...progress.summary,
      isSatisfied: !needsReview && progress.summary.isSatisfied,
      isProspectivelySatisfied: !needsReview && progress.summary.isProspectivelySatisfied,
    },
    categories: progress.categories,
    details: { ...allocation, requirementItems: progress.requirementItems, unmappedGroupUnits: progress.unmappedGroupUnits },
  };
}
