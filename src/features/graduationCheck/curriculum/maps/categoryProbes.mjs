/** Audit-only. Reuse compare.mjs results where a single-course probe is equivalent. */
import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";

const read = file => JSON.parse(readFileSync(file, "utf8"));
const category = assigned => assigned.kind === "select" ? assigned.category : assigned.kind;
const key = (id, year, course) => JSON.stringify([id, Number(year), course.id, course.name, course.unit]);
const cache = new Map(read(".tmp/map-details.json").map(r =>
  [key(r.id, r.year, r.course), category(r.assigned)]));
const links = new Map();
for (const year of [2023, 2024, 2025, 2026]) {
  const data = read("public/data/graduation/tsukuba-" + year + "-cross-listings.json");
  if (data.academic_year !== year) throw new Error("Incorrect academic year");
  for (const group of data.groups) {
    for (const id of group) links.set(year + id, group.filter(other => other !== id));
  }
}
const server = await createServer({ configFile:false, logLevel:"silent", server:{ middlewareMode:true, watch:null } });
try {
  const base = "/src/features/graduationCheck/";
  const { checkGraduation } = await server.ssrLoadModule(base + "tests/legacyEngine.ts");
  const { gradRequirementData } = await server.ssrLoadModule(base + "data/gradRequirementData.ts");
  const results = read(".tmp/official-categories.json").map(([, , year, rule, id, name, credits]) => {
    const unit = Number(credits);
    if (!name || !credits || !Number.isFinite(unit)) return ["", "none"];
    const course = { id, name, year:Number(year), unit, grade:"A" };
    const saved = cache.get(key(rule, year, course));
    const equivalentCourseIds = links.get(year + id);
    const hasLimit = gradRequirementData[rule].courses.select.some(r => r[6]?.maximumIncludedCourses);
    if (saved && !equivalentCourseIds && !hasLimit) return [saved, "compare"];
    if (equivalentCourseIds) course.equivalentCourseIds = equivalentCourseIds;
    const report = checkGraduation([course], rule, undefined, "five-category");
    return [category(report.details.allocationTraces[0].assigned), "five-category"];
  });
  writeFileSync(".tmp/category-probes.json", JSON.stringify(results));
} finally {
  await server.close();
}
