import type { Course, GradRequirement } from "./types";
import { isFailed, isPassed } from "./utils";

/** 年度をまたぐ再履修と、固定カタログが示す同一授業を連結する。名称だけでは統合しない。 */
export const groupEquivalentCourses = (
  courses: readonly Course[],
  revisions?: ReadonlyMap<number, Record<string, number>>,
): Course[][] => {
  const identity = (id: string, year: number) => id + "/" + (revisions?.get(year)?.[id] ?? 0);
  const parent = new Map<string, string>();
  const find = (id: string): string => {
    const current = parent.get(id);
    if (current === undefined) { parent.set(id, id); return id; }
    if (current === id) return id;
    const root = find(current);
    parent.set(id, root);
    return root;
  };
  const ids = courses.map((course, index) => course.id.trim() ? identity(course.id.trim(), course.year) : `unnumbered:${index}`);
  courses.forEach((course, index) => {
    const root = find(ids[index]);
    for (const equivalent of course.equivalentCourseIds ?? []) {
      if (equivalent.trim()) parent.set(find(identity(equivalent.trim(), course.year)), root);
    }
  });
  const groups = new Map<string, Course[]>();
  courses.forEach((course, index) => {
    const root = find(ids[index]);
    const group = groups.get(root) ?? [];
    group.push(course);
    groups.set(root, group);
  });
  return [...groups.values()];
};

/** 必修照合と自動集計で、開講年度ごとに同じ番号表を参照する。 */
export const compulsoryNameLookup = (requirement: GradRequirement) => {
  const confirmed = new Map(Object.entries(requirement.courses.compulsoryCourseIds ?? {})
    .flatMap(([name, ids]) => ids.map((id) => [id, name] as const)));
  return (course: Course) => {
    const id = course.id.trim();
    const name = confirmed.get(id);
    if (!name) return undefined;
    const annual = requirement.courses.compulsoryCourseIdsByYear?.[course.year]?.[name];
    return !annual || annual.includes(id) ? name : undefined;
  };
};

/** 卒業単位だけを対象とする。成績原本とGPA用レコードは変更しない。 */
export const uniqueCreditCourses = (
  courses: Course[],
  requirement: GradRequirement,
  uncounted: ReadonlySet<Course>,
): Course[] => {
  const confirmedName = compulsoryNameLookup(requirement);
  const biology = requirement.header.department === "生物学類";
  const years = new Map<number, Course[]>();
  const retained = new Set<Course>();
  const code = (c: Course) => c.id.trim().toUpperCase();
  for (const course of courses) {
    // 不合格の履歴、番号なしの個別認定、未分類は原本のまま残す。
    if (!code(course) || isFailed(course.grade) || uncounted.has(course)) {
      retained.add(course);
      continue;
    }
    const bucket = years.get(course.year) ?? [];
    bucket.push(course);
    years.set(course.year, bucket);
  }

  const rank = (a: Course, b: Course) => Number(isPassed(b.grade)) - Number(isPassed(a.grade)) ||
    Number(!!confirmedName(b)) - Number(!!confirmedName(a)) ||
    b.unit - a.unit || b.year - a.year || a.id.localeCompare(b.id);
  const singles = new Map<string, Course>();
  for (const bucket of years.values()) {
    for (const group of groupEquivalentCourses(bucket)) {
      // 同一開講年度のKdBで連結された異番号は1件。番号再利用による別名称は保持。
      const linked = new Set(group.map(code)).size > 1;
      for (const course of group.sort(rank)) {
        const id = code(course);
        // 生物学類の細則注2と、確認済みの単一必修に限り、年度をまたいで再履修を除く。
        const key = confirmedName(course) ?? JSON.stringify([
          id, course.name, course.unit, biology ? null : course.year,
        ]);
        const previous = singles.get(key);
        if (!previous || rank(course, previous) < 0) singles.set(key, course);
        if (linked) break;
      }
    }
  }
  for (const course of singles.values()) retained.add(course);
  return courses.filter((course) => retained.delete(course));
};
