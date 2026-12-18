import type { AllocationTrace, CategoryKey } from "../../types";

/** 照合専用。年度・所属ごとに根拠を確認した対応だけを呼び出し側から渡す。 */
export const auditTranscriptCategories = (
  traces: readonly AllocationTrace[],
  expected: (year: number, value: string) => CategoryKey | undefined = () => undefined,
) => traces.flatMap(({ course, assigned }) => {
  const raw = course.transcriptCourseCategory;
  if (!raw) return [];
  const category = assigned.kind === "select" ? assigned.category
    : assigned.kind === "compulsory" ? "compulsory" : null;
  const reference = expected(course.year, raw);
  return [{
    year: course.year, id: course.id, raw, category,
    status: !reference ? "unknown" : category === reference ? "match" : "needs_review",
  }];
});
