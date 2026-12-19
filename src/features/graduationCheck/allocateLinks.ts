import type { Choice, Link, Missing } from "./annualLinks";
import { groupEquivalentCourses } from "./courseIdentity";
import { categoryByGroup } from "./requirementGroups";
import type {
  AllocationTrace, CompulsoryResult, Course, GradRequirement, GraduationStudentContext, SelectResult,
} from "./types";
import { isFailed, isPassed, sumUnits } from "./utils";

type Candidate = { course: Course; choices: Choice[] };
const rank = (c: Course) => isPassed(c.grade) ? 0 : isFailed(c.grade) ? 2 : 1;
const compare = (a: Course, b: Course) => rank(a) - rank(b) || b.unit - a.unit ||
  a.year - b.year || a.id.localeCompare(b.id) || a.grade.localeCompare(b.grade);

// Only explicitly interchangeable, disjoint credit buckets in the same group
// are emitted as choices. Retain one witness for every reachable capped vector.
export function distribute(candidates: Candidate[], results: SelectResult[]) {
  const assigned = new Map<Course, Choice>();
  const variable = candidates.filter(c => c.choices.length > 1);
  const keys = [...new Set(variable.flatMap(c => c.choices.map(x => x.index)))]
    .sort((a, b) => results[a].message.localeCompare(results[b].message));
  const base = keys.map(() => 0);
  const add = (units: number[], choice: Choice, course: Course) => {
    const pos = keys.indexOf(choice.index);
    if (pos >= 0 && !isFailed(course.grade)) {
      units[pos] = Math.min(results[choice.index].maximum, units[pos] + course.unit);
    }
  };
  for (const { course, choices } of candidates) {
    if (choices.length !== 1) continue;
    assigned.set(course, choices[0]);
    if (isPassed(course.grade)) add(base, choices[0], course);
  }
  if (!variable.length) return assigned;
  const pending = [...base];
  for (const [c, choice] of assigned) if (!isPassed(c.grade)) add(pending, choice, c);
  type State = { earned: number[]; prospective: number[]; path: Choice[] };
  let states: State[] = [{ earned: base, prospective: pending, path: [] }];
  for (const { course, choices } of variable) {
    const next = new Map<string, State>();
    for (const state of states) for (const choice of [...choices].sort((a, b) =>
      keys.indexOf(a.index) - keys.indexOf(b.index))) {
      const earned = [...state.earned], prospective = [...state.prospective];
      if (isPassed(course.grade)) add(earned, choice, course);
      add(prospective, choice, course);
      const key = earned.join() + "/" + prospective.join();
      if (!next.has(key)) next.set(key, { earned, prospective, path: [...state.path, choice] });
    }
    states = [...next.values()];
  }
  const deficit = (units: number[]) => units.reduce((s, u, i) => s + Math.max(0, results[keys[i]].minimum - u), 0);
  const best = states.sort((a, b) => deficit(a.earned) - deficit(b.earned) ||
    deficit(a.prospective) - deficit(b.prospective))[0];
  variable.forEach(({ course }, i) => assigned.set(course, best.path[i]));
  return assigned;
}

export function allocateLinks(matches: Map<Course, Link | Missing>, requirement: GradRequirement,
  context?: GraduationStudentContext, minimumCourses?: Record<number, number>) {
  const def = requirement.courses;
  const categories = categoryByGroup(requirement);
  const compulsoryResults = def.compulsory.map((entry): CompulsoryResult => {
    const [name, units] = entry.split("//")[0].split("::");
    return {
      name, isCourseGroup: !!units, minimumUnit: units ? Number(units) : undefined,
      courses: [], passed: false
    };
  });
  const selectResults = def.select.map(([codes, minimum, maximum, isExcludeRequirement, message, group, opts]): SelectResult =>
  ({
    codes, minimum, maximum, isExcludeRequirement, message, group, courses: [], mapped: true,
    minimumIncludedResults: opts?.minimumIncludedUnits?.map(sub => ({ ...sub, courses: [], unknownCourses: [] }))
  }));
  for (const [i, n] of Object.entries(minimumCourses ?? {})) selectResults[Number(i)].minimumCourseCount = n;
  const trace = new Map<Course, AllocationTrace>();
  const candidates: Candidate[] = [];
  const uncountedCourses: Course[] = [];
  const links = new Map<Course, Link>();
  for (const [course, link] of matches) {
    const item: AllocationTrace = { course, assigned: { kind: "uncounted" }, selectCandidates: [] };
    trace.set(course, item);
    if (typeof link === "string") {
      item.reason = link;
      uncountedCourses.push(course);
    } else {
      links.set(course, link);
      item.selectCandidates = link.choices.map(({ index }) => {
        const { group, message } = selectResults[index];
        return { ruleIndex: index, group, label: message, category: categories.get(group) ?? null };
      });
    }
  }
  // Same-year cross-listings share one credit. No equivalence is inferred from a title.
  const kept: Course[] = [];
  for (const year of new Set([...links.keys()].map(c => c.year))) {
    const rows = [...links.keys()].filter(c => c.year === year);
    for (const group of groupEquivalentCourses(rows)) {
      const ordered = group.sort((a, b) => rank(a) - rank(b) ||
        Number(links.get(a)?.slot === undefined) - Number(links.get(b)?.slot === undefined) || compare(a, b));
      kept.push(ordered[0]);
      for (const duplicate of ordered.slice(1)) trace.delete(duplicate);
    }
  }
  const replacements: Course[] = [];
  const seen = new Set<string>();
  for (const course of kept.sort(compare)) {
    const { slot, choices, label, replace, member } = links.get(course)!;
    if (member !== undefined && !isFailed(course.grade)) {
      const key = "member/" + member;
      if (seen.has(key)) { trace.delete(course); continue; }
      seen.add(key);
    }
    if (replace) {
      replacements.push(course);
      continue;
    }
    if (slot !== undefined) {
      const result = compulsoryResults[slot];
      const key = JSON.stringify([slot, result.isCourseGroup ? course.id.trim() : label]);
      if (!isFailed(course.grade) && seen.has(key)) { trace.delete(course); continue; }
      if (!isFailed(course.grade)) seen.add(key);
      if (!choices.length || !result.passed) {
        result.courses.push(course);
        result.passed = result.isCourseGroup
          ? sumUnits(result.courses, true) >= result.minimumUnit!
          : result.courses.some(c => !isFailed(c.grade));
        trace.get(course)!.assigned = { kind: "compulsory", label: result.name };
        continue;
      }
    }
    if (requirement.header.department === "生物学類" && !isFailed(course.grade)) {
      const key = course.id.trim();
      if (seen.has(key)) { trace.delete(course); continue; }
      seen.add(key);
    }
    candidates.push({ course, choices });
  }
  // The generated label identifies the member of a required set, independently of CSV titles.
  compulsoryResults.forEach((result, i) => {
    const alt = def.compulsory[i].split("//")[1];
    if (!alt || result.isCourseGroup) return;
    const members = JSON.parse(alt.replaceAll("'", '"')) as string[];
    const satisfies = (eligible: Course[]) => {
      const labels = new Set(eligible.map(c => links.get(c)!.label));
      return labels.has(result.name) || members.every(name => labels.has(name));
    };
    result.earnedAlternative = satisfies(result.courses.filter(c => isPassed(c.grade)));
    result.passed = satisfies(result.courses.filter(c => !isFailed(c.grade)));
  });
  // 2026年度の体育専門学群。旧科目の履修歴は読み替え前に固定する。
  const original = compulsoryResults.map(r => r.courses.length);
  for (const course of replacements) {
    const { replace, onlyIfNone } = links.get(course)!;
    const target = replace!.find(i => !compulsoryResults[i].passed);
    const item = trace.get(course)!;
    if (target === undefined || (onlyIfNone && replace!.some(i => original[i])) || isFailed(course.grade)) {
      item.reason = "excluded";
      uncountedCourses.push(course);
      continue;
    }
    const result = compulsoryResults[target];
    result.courses.push(course);
    result.passed = true;
    item.assigned = { kind: "compulsory", label: result.name };
  }
  const assigned = distribute(candidates, selectResults);
  const used = new Map<string, number>();
  for (const { course } of candidates) {
    const choice = assigned.get(course)!;
    const { index, limits, included, tracks, counts } = choice;
    const opts = def.select[index][6];
    const result = selectResults[index];
    const item = trace.get(course)!;
    if (limits.some(i => (used.get(index + "/" + i) ?? 0) >= opts!.maximumIncludedCourses![i].maximum)) {
      item.reason = "excluded";
      uncountedCourses.push(course);
      continue;
    }
    for (const i of limits) used.set(index + "/" + i, (used.get(index + "/" + i) ?? 0) + 1);
    for (const i of counts) {
      const lists = result.countCourses ??= [];
      (lists[i] ??= []).push(course);
    }
    result.courses.push(course);
    item.assigned = { kind: "select", ...item.selectCandidates.find(r => r.ruleIndex === index)! };
    for (const i of included) {
      const sub = opts!.minimumIncludedUnits![i];
      const child = result.minimumIncludedResults![i];
      const track = def.studentCourseOptions?.find(o => o.key === context?.courseKey);
      if (sub.studentCourse && track && !tracks.includes(track.key)) continue;
      if (sub.instructionMethods && course.catalogInstructionMethod &&
        !sub.instructionMethods.includes(course.catalogInstructionMethod)) continue;
      if ((sub.studentCourse && !track) || (sub.instructionMethods && !course.catalogInstructionMethod) ||
        (sub.bioresourcesCore && !course.catalogBioresourcesCore)) child.unknownCourses!.push(course);
      else child.courses.push(course);
    }
  }
  return { compulsoryResults, selectResults, allocationTraces: [...trace.values()], uncountedCourses };
}
