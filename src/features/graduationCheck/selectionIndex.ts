import source from "./data/selectionIds.json";
import { compulsoryNameLookup } from "./courseIdentity";
import { categoryByGroup } from "./requirementGroups";
import { matchesSelectRequirement } from "./selectMatcher";
import type { Course, GradRequirement, RequirementId, SelectRequirementTuple } from "./types";

type Entry = {
  category: "specialized" | "specializedFoundation";
  years: number[];
  name: string;
};
type Group = [Entry["category"], string, [string, number][]];
const groups = source.rules as Partial<Record<RequirementId, Group[]>>;
const indexes = new Map<RequirementId, Map<string, Entry>>();

// ルールは学類・専攻・入学年度で解決済み。開講年は成績ごとに確認する。
export const lookupSelection = (id: RequirementId, course: Course): Entry | undefined => {
  let index = indexes.get(id);
  if (!index) {
    index = new Map();
    for (const [category, yearList, entries] of groups[id] ?? []) {
      const years = yearList.split(",").map(Number);
      for (const [code, nameIndex] of entries) {
        index.set(code, { category, years, name: source.names[nameIndex] });
      }
    }
    indexes.set(id, index);
  }
  const entry = index.get(course.id.trim().toUpperCase());
  return entry?.years.includes(course.year) ? entry : undefined;
};

export type ExactSelections = ReadonlyMap<Course, SelectRequirementTuple>;

export const resolveSelections = (
  courses: Course[],
  id: RequirementId,
  requirement: GradRequirement,
): ExactSelections => {
  const exact = new Map<Course, SelectRequirementTuple>();
  const confirmed = compulsoryNameLookup(requirement);
  const categories = categoryByGroup(requirement);
  for (const course of courses) {
    if (confirmed(course)) continue;
    const entry = lookupSelection(id, course);
    if (!entry) continue;
    // 公式名で既存の配分先を探す。成績原本・単位数・同等科目情報は維持。
    const official = { ...course, id: course.id.trim().toUpperCase(), name: entry.name };
    const candidates = requirement.courses.select.filter((rule) => {
      const category = categories.get(rule[5]);
      if (rule[3] || category === "related") return false;
      // 2023年度細則 pp.100–101 の専門選択。旧名称リストに記載漏れ。
      const missing = official.id === "HE36121" && category === "specialized" &&
        (id === "medical-science-22" || id === "international-medical-science-22");
      return matchesSelectRequirement(official, rule, missing);
    });
    // 複数の正の規則に該当する場合は既存の配分順と上限に委ねる。
    if (candidates.length !== 1) continue;
    const rule = candidates[0];
    if (categories.get(rule[5]) !== entry.category) continue;
    if (rule[6]?.excludeCourseNames?.includes(course.name)) continue;
    exact.set(course, rule);
  }
  return exact;
};
