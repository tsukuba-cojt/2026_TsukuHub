import type { Choice, Link, Missing } from "./annualLinks";
import { selectMinimumOverflowSubset } from "./checkCompulsory";
import { groupEquivalentCourses } from "./courseIdentity";
import { categoryByGroup } from "./requirementGroups";
import type {
  AllocationTrace, CompulsoryResult, Course, GradRequirement, GraduationStudentContext, GroupTuple, SelectResult,
} from "./types";
import { isFailed, isPassed, sumUnits } from "./utils";

type Candidate = { course: Course; choices: Choice[] };
const rank = (c: Course) => isPassed(c.grade) ? 0 : isFailed(c.grade) ? 2 : 1;
const compare = (a: Course, b: Course) => rank(a) - rank(b) || b.unit - a.unit ||
  a.year - b.year || a.id.localeCompare(b.id) || a.grade.localeCompare(b.grade);

// Only explicitly interchangeable, disjoint credit buckets in the same group
// are emitted as choices. Retain one witness for every reachable capped vector.
export function distribute(candidates: Candidate[], results: SelectResult[], groups?: GroupTuple[]) {
  const assigned = new Map<Course, Choice>();
  const variable = candidates.filter(c => c.choices.length > 1);
  const keys = [...new Set(variable.flatMap(c => c.choices.map(x => x.index)))]
    .sort((a, b) => results[a].message.localeCompare(results[b].message));
  const keySet = new Set(keys);
  const base = keys.map(() => 0);
  const fixedEarnedByRule = new Map<number, number>();
  const fixedProspectiveByRule = new Map<number, number>();
  const add = (units: number[], choice: Choice, course: Course) => {
    const pos = keys.indexOf(choice.index);
    if (pos >= 0 && !isFailed(course.grade)) {
      units[pos] = Math.min(results[choice.index].maximum, units[pos] + course.unit);
    }
  };
  const addFixed = (target: Map<number, number>, index: number, course: Course) => {
    if (!keySet.has(index) && !isFailed(course.grade)) {
      target.set(index, Math.min(results[index].maximum, (target.get(index) ?? 0) + course.unit));
    }
  };
  for (const { course, choices } of candidates) {
    if (choices.length !== 1) continue;
    assigned.set(course, choices[0]);
    if (isPassed(course.grade)) {
      add(base, choices[0], course);
      addFixed(fixedEarnedByRule, choices[0].index, course);
    }
    addFixed(fixedProspectiveByRule, choices[0].index, course);
  }
  if (!variable.length) return assigned;
  const pending = [...base];
  for (const [c, choice] of assigned) if (!isPassed(c.grade)) add(pending, choice, c);
  const fixedGroupSum = (byRule: Map<number, number>) => {
    const byGroup = new Map<number, number>();
    for (const [idx, u] of byRule) {
      const g = results[idx].group;
      byGroup.set(g, (byGroup.get(g) ?? 0) + u);
    }
    return byGroup;
  };
  const fixedEarnedByGroup = fixedGroupSum(fixedEarnedByRule);
  const fixedProspectiveByGroup = fixedGroupSum(fixedProspectiveByRule);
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
  const groupMetrics = (units: number[], fixedByGroup: Map<number, number>) => {
    if (!groups?.length) return { groupDeficit: 0, totalUnits: units.reduce((s, u) => s + u, 0) };
    let groupDeficit = 0;
    let totalUnits = 0;
    for (const [groupNo, groupMin, groupMax] of groups) {
      const variableSum = keys.reduce((s, k, i) => results[k].group === groupNo ? s + units[i] : s, 0);
      const capped = Math.min(groupMax, (fixedByGroup.get(groupNo) ?? 0) + variableSum);
      groupDeficit += Math.max(0, groupMin - capped);
      totalUnits += capped;
    }
    return { groupDeficit, totalUnits };
  };
  const best = states.sort((a, b) => {
    const da = deficit(a.earned), db = deficit(b.earned);
    if (da !== db) return da - db;
    const ga = groupMetrics(a.earned, fixedEarnedByGroup), gb = groupMetrics(b.earned, fixedEarnedByGroup);
    if (ga.groupDeficit !== gb.groupDeficit) return ga.groupDeficit - gb.groupDeficit;
    if (ga.totalUnits !== gb.totalUnits) return gb.totalUnits - ga.totalUnits;
    const pda = deficit(a.prospective), pdb = deficit(b.prospective);
    if (pda !== pdb) return pda - pdb;
    const pga = groupMetrics(a.prospective, fixedProspectiveByGroup);
    const pgb = groupMetrics(b.prospective, fixedProspectiveByGroup);
    if (pga.groupDeficit !== pgb.groupDeficit) return pga.groupDeficit - pgb.groupDeficit;
    return pgb.totalUnits - pga.totalUnits;
  })[0];
  variable.forEach(({ course }, i) => assigned.set(course, best.path[i]));
  return assigned;
}

export function allocateLinks(matches: Map<Course, Link | Missing>, requirement: GradRequirement,
  context?: GraduationStudentContext, minimumCourses?: Record<number, number>,
  revisions?: ReadonlyMap<number, Record<string, number>>) {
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
    if (typeof link === "string" || (link.courseKey && link.courseKey !== context?.courseKey)) {
      item.reason = typeof link === "string" ? link : "ambiguous";
      uncountedCourses.push(course);
    } else {
      links.set(course, link);
      item.selectCandidates = link.choices.map(({ index }) => {
        const { group, message } = selectResults[index];
        return { ruleIndex: index, group, label: message, category: categories.get(group) ?? null };
      });
    }
  }
  // Only automatic matches participate. Reused numbers have distinct KdB revisions.
  const kept: Course[] = [];
  for (const group of groupEquivalentCourses([...links.keys()], revisions)) {
    const ordered = group.sort((a, b) => rank(a) - rank(b) ||
      Number(links.get(a)?.slot === undefined) - Number(links.get(b)?.slot === undefined) || compare(a, b));
    kept.push(ordered[0]);
    for (const duplicate of ordered.slice(1)) trace.delete(duplicate);
  }
  const altMembersBySlot = def.compulsory.map((entry, i) => {
    const alt = entry.split("//")[1];
    if (!alt || compulsoryResults[i].isCourseGroup) return null;
    return JSON.parse(alt.replaceAll("'", '"')) as string[];
  });
  const satisfiesNonGroup = (slot: number, eligible: Course[]) => {
    const members = altMembersBySlot[slot];
    if (!members) return eligible.length > 0;
    const labels = new Set(eligible.map(c => links.get(c)!.label));
    return labels.has(compulsoryResults[slot].name) || members.every(name => labels.has(name));
  };
  const replacements: Course[] = [];
  // 初修外国語は1言語でそろえる。取得済みの種類数、次に履修中を含む種類数で選ぶ。
  const languages = new Map<string, { earned: Set<number>; prospective: Set<number> }>();
  for (const course of kept) {
    const { language, member } = links.get(course)!;
    if (!language || member === undefined || isFailed(course.grade)) continue;
    const units = languages.get(language) ?? { earned: new Set<number>(), prospective: new Set<number>() };
    if (isPassed(course.grade)) units.earned.add(member);
    units.prospective.add(member);
    languages.set(language, units);
  }
  const chosenLanguage = [...languages].sort(([a, first], [b, second]) =>
    second.earned.size - first.earned.size || second.prospective.size - first.prospective.size || a.localeCompare(b))[0]?.[0];
  const overflowBuckets = new Map<number, Course[]>();
  const seen = new Set<string>();
  for (const course of kept.sort(compare)) {
    const { slot, choices, label, replace, member, language } = links.get(course)!;
    if (language && language !== chosenLanguage) {
      candidates.push({ course, choices });
      continue;
    }
    if (member !== undefined && !isFailed(course.grade)) {
      const key = slot !== undefined
        ? "slot-member/" + slot + "/" + member
        : "select-member/" + choices.map(c => c.index).join(",") + "/" + member;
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
      if (choices.length > 0 && result.isCourseGroup && result.minimumUnit !== undefined) {
        const list = overflowBuckets.get(slot) ?? [];
        list.push(course);
        overflowBuckets.set(slot, list);
        continue;
      }
      if (!choices.length || !result.passed) {
        result.courses.push(course);
        result.passed = result.isCourseGroup
          ? sumUnits(result.courses, true) >= result.minimumUnit!
          : satisfiesNonGroup(slot, result.courses.filter(c => !isFailed(c.grade)));
        trace.get(course)!.assigned = { kind: "compulsory", label: result.name };
        continue;
      }
    }
    candidates.push({ course, choices });
  }
  for (const [slot, bucket] of overflowBuckets) {
    const result = compulsoryResults[slot];
    const chosen = new Set(selectMinimumOverflowSubset(bucket, result.minimumUnit!));
    for (const course of bucket) {
      if (chosen.has(course)) {
        result.courses.push(course);
        trace.get(course)!.assigned = { kind: "compulsory", label: result.name };
      } else {
        candidates.push({ course, choices: links.get(course)!.choices });
      }
    }
    result.passed = sumUnits(result.courses, true) >= result.minimumUnit!;
  }
  candidates.sort((a, b) => compare(a.course, b.course));
  // The generated label identifies the member of a required set, independently of CSV titles.
  compulsoryResults.forEach((result, i) => {
    if (!altMembersBySlot[i]) return;
    result.earnedAlternative = satisfiesNonGroup(i, result.courses.filter(c => isPassed(c.grade)));
    result.passed = satisfiesNonGroup(i, result.courses.filter(c => !isFailed(c.grade)));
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
  const assigned = distribute(candidates, selectResults, def.groups);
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
