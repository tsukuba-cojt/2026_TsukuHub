/** Compare each registered offering with and without the exact lookup. */
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const base = "src/features/graduationCheck/";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const { names, rules } = read(base + "data/selectionIds.json");
const catalog = new Map();
const links = new Map();
for (const year of [2023, 2024, 2025, 2026]) {
  for (const row of read(`public/data/courses/tsukuba-${year}.json`).courses) {
    catalog.set(year + row.course_number, row);
  }
  for (const group of read(`public/data/graduation/tsukuba-${year}-cross-listings.json`).groups) {
    for (const code of group) links.set(year + code, group.filter(other => other !== code));
  }
}
const server = await createServer({ configFile: false, logLevel: "silent", server: { middlewareMode: true, watch: null } });
try {
  const load = file => server.ssrLoadModule("/" + base + file + ".ts");
  const { gradRequirementData } = await load("data/gradRequirementData");
  const { allocateCourses } = await load("courseAllocation");
  const { resolveSelections } = await load("selectionIndex");
  const totals = { offerings: 0, exact: 0, changes: 0, unresolved: 0, regressions: 0 };
  const category = ({ assigned }) => assigned.kind === "select" ? assigned.category : assigned.kind;
  const changes = new Set();
  let recovered = 0;
  let renamedRegressions = 0;
  for (const [rule, groups] of Object.entries(rules)) {
    const requirement = structuredClone(gradRequirementData[rule]);
    for (const row of requirement.courses.select) {
      if (row[6]) delete row[6].maximumIncludedCourses;
    }
    for (const [expected, years, entries] of groups) {
      for (const year of years.split(",").map(Number)) {
        const courses = entries.map(([id, index]) => {
          const row = catalog.get(year + id);
          if (row.course_name !== names[index]) throw Error(year + id);
          return { id, name: names[index], year, unit: Number(row.credits), grade: "A",
            equivalentCourseIds: links.get(year + id) };
        });
        const exact = resolveSelections(courses, rule, requirement);
        totals.offerings += courses.length;
        totals.exact += exact.size;
        const before = new Map(allocateCourses(courses, requirement).allocationTraces.map(t => [t.course, category(t)]));
        for (const t of allocateCourses(courses, requirement, undefined, exact).allocationTraces) {
          const prev = before.get(t.course);
          const next = category(t);
          if (prev !== next) totals.changes++;
          if (next !== expected) totals.unresolved++;
          if (prev === expected && next !== expected) totals.regressions++;
          if (prev !== next || next !== expected) {
            changes.add([rule, t.course.id, expected, prev, next].join("\t"));
          }
        }
        const renamed = courses.map(c => ({ ...c, name: "表記差（検証用）" }));
        const renamedExact = resolveSelections(renamed, rule, requirement);
        const previous = new Map(allocateCourses(renamed, requirement).allocationTraces.map(t => [t.course, category(t)]));
        for (const t of allocateCourses(renamed, requirement, undefined, renamedExact).allocationTraces) {
          if (previous.get(t.course) !== expected && category(t) === expected) recovered++;
          if (previous.get(t.course) === expected && category(t) !== expected) renamedRegressions++;
        }
      }
    }
  }
  console.log(totals);
  console.log({ recovered, renamedRegressions });
  for (const line of changes) console.log(line);
  if (totals.unresolved || renamedRegressions) process.exitCode = 1;
} finally {
  await server.close();
}
