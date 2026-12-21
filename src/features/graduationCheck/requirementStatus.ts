import type { CategoryResult, RequirementItemProgress } from "./types";

export function requirementItemStatus(item: RequirementItemProgress, prospective = false) {
  const field = prospective ? "prospectiveStatus" : "status";
  if (item.requiresReview || item.attributeEvaluation?.[field] === "unknown" ||
    item.courseCount?.[field] === "unknown") return "unknown";
  return (prospective ? item.isProspectivelySatisfied : item.isSatisfied) ? "satisfied" : "unsatisfied";
}

export function categoryRequirementMessage(category: CategoryResult): string {
  const messages = [];
  if (category.unsatisfiedRequirementCount > 0) {
    messages.push(`個別条件 ${category.unsatisfiedRequirementCount}件未充足`);
  }
  if (category.reviewRequirementCount) messages.push(`${category.reviewRequirementCount}件要確認`);
  return messages.join("・");
}
