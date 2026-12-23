import type { Choice, Link, Missing } from "./annualLinks";
import { selectMinimumOverflowSubset } from "./checkCompulsory";
import { groupEquivalentCourses } from "./courseIdentity";
import { categoryByGroup } from "./requirementGroups";
import type {
  AllocationTrace, CategoryKey, CompulsoryResult, Course, GradRequirement, GraduationStudentContext, GroupTuple, SelectResult,
} from "./types";
import { isFailed, isPassed, sumUnits } from "./utils";

type SearchChoice = Choice & { component?: string };
type Candidate = { course: Course; choices: SearchChoice[] };
const rank = (c: Course) => isPassed(c.grade) ? 0 : isFailed(c.grade) ? 2 : 1;
const compare = (a: Course, b: Course) => rank(a) - rank(b) || b.unit - a.unit ||
  a.year - b.year || a.id.localeCompare(b.id) || a.grade.localeCompare(b.grade);

// 単独候補を先に固定。分岐する科目だけを探索し、上限到達後の等価な状態をまとめる。
// 選択欄の末尾に探索専用の必修欄を置き、実際の要件IDには書き込まない。
export function distribute(candidates: Candidate[], results: SelectResult[], groups?: GroupTuple[],
  requiredStart = results.length, rules?: GradRequirement["courses"]["select"], context?: GraduationStudentContext,
  manualByGroup?: ReadonlyMap<number, Course[]>) {
  const assigned = new Map<Course, Choice>();
  const variable = candidates.filter(c => c.choices.length > 1)
    .sort((a, b) => compare(a.course, b.course));
  const keys = [...new Set(variable.flatMap(c => c.choices.map(x => x.index)))].sort((a, b) => a - b);
  const included = new Map<string, number>(), limits = new Map<string, number>();
  const caps = results.map(r => r.maximum);
  // 選択と必修をまたぐ場合は、実際に必修を選んだ経路だけで構成を消費する。
  const components = new Map<string, number>();
  for (const { choices } of variable) for (const { component } of choices) {
    if (component && !components.has(component)) {
      components.set(component, caps.length);
      caps.push(1);
    }
  }
  const componentIndex = (choice: SearchChoice) =>
    choice.component === undefined ? undefined : components.get(choice.component);
  for (const k of keys) {
    results[k].minimumIncludedResults?.forEach(({ minimum }, i) => {
      included.set(k + "/" + i, caps.length);
      caps.push(minimum);
    });
    rules?.[k]?.[6]?.maximumIncludedCourses?.forEach(({ maximum }, i) => {
      limits.set(k + "/" + i, caps.length);
      caps.push(maximum);
    });
  }
  const add = (units: number[], choice: SearchChoice, course: Course) => {
    if (isFailed(course.grade)) return;
    const pos = componentIndex(choice);
    if (pos !== undefined) units[pos] = 1;
    const { index } = choice;
    const counters = choice.limits.map(i => limits.get(index + "/" + i)).filter(i => i !== undefined);
    if (counters.some(i => units[i] >= caps[i])) return;
    for (const i of counters) units[i]++;
    units[index] = Math.min(caps[index], units[index] + course.unit);
    for (const j of choice.included) {
      const condition = rules?.[index]?.[6]?.minimumIncludedUnits?.[j];
      if (condition?.studentCourse && (!context?.courseKey || !choice.tracks.includes(context.courseKey))) continue;
      if (condition?.instructionMethods && (!course.catalogInstructionMethod ||
          !condition.instructionMethods.includes(course.catalogInstructionMethod))) continue;
      if (condition?.bioresourcesCore && !course.catalogBioresourcesCore) continue;
      const i = included.get(index + "/" + j);
      if (i !== undefined) units[i] = Math.min(caps[i], units[i] + course.unit);
    }
  };
  const earned = caps.map(() => 0), projected = [...earned];
  for (const { course, choices } of candidates) {
    if (choices.length !== 1) continue;
    assigned.set(course, choices[0]);
    if (isPassed(course.grade)) add(earned, choices[0], course);
    add(projected, choices[0], course);
  }
  if (!variable.length) return assigned;
  const manualCredits = (taking: boolean) => new Map(
    [...manualByGroup ?? []].map(([group, courses]) => [group, sumUnits(courses, taking)]),
  );
  const manualEarned = manualCredits(false), manualProjected = manualCredits(true);
  const metrics = (units: number[], manual: ReadonlyMap<number, number>) => {
    let required = 0, individual = 0, group = 0, total = 0;
    const byGroup = new Map(manual);
    results.forEach((r, i) => {
      const deficit = Math.max(0, r.minimum - units[i]);
      if (i >= requiredStart) required += deficit;
      else {
        individual += deficit;
        byGroup.set(r.group, (byGroup.get(r.group) ?? 0) + units[i]);
        if (!groups?.length) total += units[i];
      }
    });
    for (const [id, min, max] of groups ?? []) {
      const n = Math.min(max, byGroup.get(id) ?? 0);
      group += Math.max(0, min - n);
      total += n;
    }
    for (const i of included.values()) individual += caps[i] - units[i];
    return [required, group, individual, -total];
  };
  type Path = { option?: Choice; previous?: Path };
  type State = { earned: number[]; projected: number[]; path?: Path; strength: number; score?: number[] };
  const score = (s: State) => s.score ??= [...metrics(s.earned, manualEarned), ...metrics(s.projected, manualProjected), -s.strength];
  const priority = (a: State, b: State) => {
    const x = score(a), y = score(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i];
    return 0;
  };
  let states: State[] = [{ earned, projected, strength: 0 }];
  for (const { course, choices } of variable) {
    const next = new Map<string, State>();
    const ordered = [...choices].sort((a, b) => a.index - b.index);
    for (const state of states) {
      const valid = ordered.filter(option => {
        const pos = componentIndex(option);
        return pos === undefined || !state.projected[pos] || isFailed(course.grade);
      });
      // 全て同一構成の取得済み別班なら、この経路では自動算入しない。
      for (const option of valid.length ? valid : [undefined]) {
        const e = [...state.earned], p = [...state.projected];
        if (option) {
          if (isPassed(course.grade)) add(e, option, course);
          add(p, option, course);
        }
        const key = e.join() + "/" + p.join();
        const strength = state.strength + (option?.strength ?? 0);
        if ((next.get(key)?.strength ?? -Infinity) < strength)
          next.set(key, { earned: e, projected: p, path: { option, previous: state.path }, strength });
      }
    }
    states = [...next.values()];
    if (states.length > 512) states = states.sort(priority).slice(0, 512);
  }
  let path = states.sort(priority)[0].path;
  for (let i = variable.length - 1; i >= 0 && path; i--, path = path.previous)
    if (path.option) assigned.set(variable[i].course, path.option);
  return assigned;
}

export function allocateLinks(matches: Map<Course, Link | Missing>, requirement: GradRequirement,
  context?: GraduationStudentContext, minimumCourses?: Record<number, number>,
  revisions?: ReadonlyMap<number, Record<string, number>>, admissionYear?: number,
  manual?: ReadonlyMap<Course, CategoryKey>) {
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
  const reject = (course: Course, reason: Missing, notice?: string) => {
    Object.assign(trace.get(course)!, { reason, notice, status: reason === "excluded" ? "excluded" : "unclassified" });
    uncountedCourses.push(course);
  };
  for (const [course, source] of matches) {
    const item: AllocationTrace = { course, assigned: { kind: "uncounted" }, selectCandidates: [] };
    trace.set(course, item);
    if (typeof source === "string") {
      reject(course, source, source === "excluded" ? "開講条件または所属・入学年度に適用される卒業要件により、自動算入の対象外です。" : undefined);
      continue;
    }
    let link = source;
    item.evidence = link.evidence;
    if (link.courseKey && link.courseKey !== context?.courseKey) {
      reject(course, "ambiguous", "所属コースの指定を確認してください。");
      continue;
    }
    if (link.previous && [...matches.keys()].some(row =>
      row.id.trim() === link.previous && isPassed(row.grade) && row.year < course.year)) {
      reject(course, "excluded", "旧科目 " + link.previous + " の修得者は新科目を履修できません。");
      continue;
    }
    if (link.substituteLanguage) {
      if (context?.nativeJapanese && context.firstLanguage === link.substituteLanguage) {
        link = { ...link, choices: [] };
      } else if (link.choices.length && (!context?.nativeJapanese || context.firstLanguage)) {
        link = { choices: link.choices };
      } else {
        reject(course, "ambiguous", link.notice);
        continue;
      }
    } else if (link.nativeAlternative && context?.nativeJapanese) {
      reject(course, "ambiguous", "代替履修時の日本語の算入先を確認してください。");
      continue;
    }
    if ((link.condition && context?.[link.condition] === false) ||
        (link.admissionOnly && admissionYear !== undefined && course.year !== admissionYear) ||
        (link.designatedTrack && context?.courseKey && context.courseKey !== link.designatedTrack)) {
      reject(course, "excluded", link.notice ?? "本人の所属・入学時期等が、この科目を算入できる条件と一致しません。");
      continue;
    }
    if (link.designatedSeminar && context?.autumnSeminar !== course.id.trim()) {
      reject(course, context?.autumnSeminar ? "excluded" : "ambiguous", link.notice);
      continue;
    }
    if (link.condition && context?.[link.condition] === undefined) {
      item.notice = link.notice ?? "対象者の条件を確認してください。";
      if (link.condition === "englishPe" || link.admissionOnly) {
        reject(course, "ambiguous", item.notice);
        continue;
      }
    } else if (!link.condition && (!link.designatedTrack || !context?.courseKey)) {
      item.notice = link.notice;
    }
    links.set(course, link);
    item.requiredCandidates = (link.slot === undefined ? link.replace ?? [] : [link.slot, ...link.alternativeSlots ?? []])
      .map(slot => ({ slot, label: compulsoryResults[slot].name }));
    item.selectCandidates = link.choices.map(({ index }) => {
      const { group, message } = selectResults[index];
      return { ruleIndex: index, group, label: message, category: categories.get(group) ?? null };
    });
  }
  // Only automatic matches participate. Reused numbers have distinct KdB revisions.
  const kept: Course[] = [];
  for (const group of groupEquivalentCourses([...links.keys()], revisions)) {
    const ordered = group.sort((a, b) => rank(a) - rank(b) ||
      Number(links.get(a)?.slot === undefined) - Number(links.get(b)?.slot === undefined) || compare(a, b));
    kept.push(ordered[0]);
    for (const duplicate of ordered.slice(1)) {
      trace.get(duplicate)!.duplicateOf = ordered[0];
      reject(duplicate, "excluded", "同一科目の再履修・同一授業のため、自動集計では代表の1件を使います。");
    }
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
  // 構成の種類数は別班で増やさない。言語枠は必修要件ごとに独立させる。
  kept.sort(compare);
  const plans = new Map<string, Map<string, Course[]>>();
  for (const course of kept) {
    const { slot, language, plan, activity } = links.get(course)!;
    const key = language ?? plan ?? activity;
    if (!key || isFailed(course.grade)) continue;
    const options = plans.get(String(slot)) ?? new Map<string, Course[]>();
    const list = options.get(key) ?? [];
    list.push(course);
    options.set(key, list);
    plans.set(String(slot), options);
  }
  const selected = new Set<Course>();
  const fullPlans = new Set<number>();
  for (const options of plans.values()) {
    const ranked = [...options].map(([key, rows]) => {
      const members = new Set<number>();
      const distinct = rows.filter(c => {
        const { member, activity } = links.get(c)!;
        if (activity === "intensive") return true;
        if (member === undefined) return true;
        if (members.has(member)) return false;
        members.add(member);
        return true;
      });
      const { activity, languageCount } = links.get(rows[0])!;
      const usable = activity ? distinct.slice(0, activity === "full" ? 1 : 2) : distinct;
      return { key, rows: activity ? usable : rows, languageCount,
        earned: sumUnits(usable, false), projected: sumUnits(usable, true) };
    }).sort((a, b) => b.earned - a.earned || b.projected - a.projected || a.key.localeCompare(b.key));
    const primary = ranked[0];
    const primaryLink = links.get(primary.rows[0])!;
    if (primaryLink.plan && primaryLink.slot !== undefined &&
        primary.earned >= (compulsoryResults[primaryLink.slot].minimumUnit ?? Infinity))
      fullPlans.add(primaryLink.slot);
    for (const option of ranked.slice(0, primary.languageCount ?? 1))
      for (const c of option.rows) selected.add(c);
  }
  const offset = selectResults.length;
  const optionForSlot = (i: number, course: Course): SearchChoice => {
    const { member, language } = links.get(course)!;
    return { index: offset + i, included: [], limits: [], counts: [], tracks: [],
      component: member === undefined ? undefined : JSON.stringify([i, language, member]) };
  };
  const specialistJapaneseEarned = kept.some(c =>
    links.get(c)?.label === "日本芸術専門日本語" && isPassed(c.grade));
  const overflowBuckets = new Map<number, Course[]>();
  const seen = new Set<string>();
  for (const course of kept) {
    const { slot, choices, label, replace, member, language } = links.get(course)!;
    const { activity, plan, alternativeSlots, overflowOnly, splitWith } = links.get(course)!;
    if ((language || plan || activity) && !selected.has(course) && !isFailed(course.grade)) {
      if (choices.length && (language || (plan && slot !== undefined && fullPlans.has(slot) && specialistJapaneseEarned)))
        candidates.push({ course, choices });
      else reject(course, "ambiguous", plan ? "レベル・新旧体系をまたぐ読替の確認が必要です。"
        : "発展体育の組合せまたは超過分を確認してください。");
      continue;
    }
    if (slot !== undefined && (alternativeSlots?.length || choices.length && !overflowOnly)) {
      candidates.push({ course, choices: [...[slot, ...alternativeSlots ?? []].map(i => optionForSlot(i, course)), ...choices] });
      continue;
    }
    if (member !== undefined && activity !== "intensive" && !isFailed(course.grade)) {
      const key = slot !== undefined
        ? "slot-member/" + slot + "/" + (language ?? "") + "/" + member
        : "select-member/" + choices.map(c => c.index).join(",") + "/" + member;
      if (seen.has(key)) {
        if (label === "体育" && choices.length) candidates.push({ course, choices });
        else reject(course, "excluded", "同じ構成科目の別班・同時期の重複です。");
        continue;
      }
      seen.add(key);
    }
    if (replace) {
      replacements.push(course);
      continue;
    }
    if (slot !== undefined) {
      const result = compulsoryResults[slot];
      const key = JSON.stringify([slot, result.isCourseGroup ? course.id.trim() : label]);
      if (!isFailed(course.grade) && seen.has(key)) {
        reject(course, "excluded", "同じ必修科目に配分済みの履修があるため、自動集計から除外しました。");
        continue;
      }
      if (!isFailed(course.grade)) seen.add(key);
      if (choices.length > 0 && result.isCourseGroup && result.minimumUnit !== undefined) {
        const list = overflowBuckets.get(slot) ?? [];
        list.push(course);
        overflowBuckets.set(slot, list);
        continue;
      }
      if (!choices.length || !result.passed) {
        if (splitWith !== undefined && !isFailed(course.grade)) {
          // 支援室確認の換算。1単位ずつを既存の別々の必修行へ割り当てる。
          const other = compulsoryResults[splitWith];
          for (const row of [result, other]) {
            row.isCourseGroup = true;
            row.minimumUnit = 1;
            row.creditSplit = true;
          }
          other.courses.push(course);
          other.passed = true;
        }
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
    const chosen = new Set(selectMinimumOverflowSubset(bucket, Math.max(0, result.minimumUnit! - sumUnits(result.courses, true))));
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
      reject(course, "excluded", "読み替えの条件を満たさないか、読み替え先の必修を取得済みです。");
      continue;
    }
    const result = compulsoryResults[target];
    result.courses.push(course);
    result.passed = true;
    item.assigned = { kind: "compulsory", label: result.name };
  }
  const mixed = candidates.some(row => row.choices.some(c => c.index >= offset));
  const search = [...candidates];
  const targets = [...selectResults];
  if (mixed) {
    compulsoryResults.forEach((r, slot) => {
      const minimum = r.minimumUnit ?? 1;
      targets.push({ courses: [], codes: [], isExcludeRequirement: false, group: -1, message: r.name, minimum, maximum: minimum });
      for (const course of r.courses) search.push({ course, choices: [optionForSlot(slot, course)] });
    });
  }
  // 手動単位は5分類の合計に寄与する。個別の必修・小区分には割り当てない。
  const manualByGroup = new Map<number, Course[]>();
  for (const [course, category] of manual ?? []) {
    const group = def.groups.find(([id]) => categories.get(id) === category)?.[0];
    if (group === undefined) continue;
    const courses = manualByGroup.get(group) ?? [];
    courses.push(course);
    manualByGroup.set(group, courses);
  }
  const assigned = distribute(search, targets, def.groups, offset, def.select, context, manualByGroup);
  const used = new Map<string, number>();
  for (const { course } of candidates) {
    const choice = assigned.get(course);
    if (!choice) {
      reject(course, "excluded", "候補の構成科目は別班で取得済みです。");
      continue;
    }
    const { index, limits, included, tracks, counts } = choice;
    if (index >= offset) {
      const result = compulsoryResults[index - offset];
      result.courses.push(course);
      result.passed = sumUnits(result.courses, true) >= (result.minimumUnit ?? 1);
      trace.get(course)!.assigned = { kind: "compulsory", label: result.name };
      continue;
    }
    const opts = def.select[index][6];
    const result = selectResults[index];
    const item = trace.get(course)!;
    if (!isFailed(course.grade) && limits.some(i => (used.get(index + "/" + i) ?? 0) >= opts!.maximumIncludedCourses![i].maximum)) {
      reject(course, "excluded", "この選択枠の算入科目数の上限を超えています。");
      continue;
    }
    if (!isFailed(course.grade)) for (const i of limits) used.set(index + "/" + i, (used.get(index + "/" + i) ?? 0) + 1);
    for (const i of counts) {
      const lists = result.countCourses ??= [];
      (lists[i] ??= []).push(course);
    }
    result.courses.push(course);
    const language = links.get(course)!.creditLanguage;
    if (language) {
      const buckets = result.languageBuckets ??= {};
      (buckets[language] ??= []).push(course);
      result.approvedLanguage = context?.approvedLanguage;
      if (language !== "31" && context?.approvedLanguage !== language)
        item.notice = "関連Cの必須外国語は原則英語です。他言語で満たすには認定が必要です。";
    }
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
  for (const item of trace.values()) {
    const link = links.get(item.course);
    if (item.assigned.kind === "uncounted") {
      item.status = item.reason === "excluded" ? "excluded" : "unclassified";
      continue;
    }
    if (link?.label === "体育" && !isFailed(item.course.grade) && link.activity &&
        (admissionYear === undefined || item.course.year < admissionYear + 2)) {
      item.notice = "発展体育の履修開始は原則3年次以降です。履修年次や例外の適用を確認してください。";
    }
    if (link?.label === "体育" && !isFailed(item.course.grade) && link.member !== undefined &&
        link.member % 2 && !context?.autumn && !kept.some(c =>
          links.get(c)?.slot === link.slot && links.get(c)?.member === link.member! - 1 &&
          isPassed(c.grade) && c.year <= item.course.year)) {
      item.notice = "春の修得後に秋を履修します。秋入学等の例外や取得時期を確認してください。";
    }
    const multiple = link && (link.alternativeSlots?.length || (link.choices.length > 1 &&
      (!link.overflowOnly || item.assigned.kind === "select")) ||
      (link.slot !== undefined && link.choices.length && !link.overflowOnly));
    item.status = multiple ? "provisional" : item.notice ? "personal" : "confirmed";
    if (multiple) {
      if (item.assigned.kind === "compulsory") {
        item.decision = "「" + item.assigned.label + "」の必修不足を優先し、取得済み単位と履修見込みを比較しました。";
      } else {
        const target = selectResults[item.assigned.ruleIndex];
        const range = target.minimum === target.maximum ? target.minimum : target.minimum + "〜" + target.maximum;
        item.decision = "この枠は" + range + "単位です。全科目の不足・内数条件・上限を比較し、同点時は根拠と要件順で選びました。";
      }
    }
  }
  return { compulsoryResults, selectResults, allocationTraces: [...trace.values()], uncountedCourses };
}
