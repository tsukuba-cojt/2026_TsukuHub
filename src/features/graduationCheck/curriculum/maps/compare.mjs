import { readFileSync, writeFileSync } from "node:fs";
import { createServer } from "vite";

const sample = process.argv.includes("--sample");
const documents = JSON.parse(readFileSync(sample ? ".tmp/map-sample.json" : ".tmp/maps.json", "utf8"));
const reviews = JSON.parse(readFileSync(new URL("../rule-reviews.json", import.meta.url), "utf8"));
const catalogs = new Map();
for (const year of [2023, 2024, 2025, 2026]) {
  const data = JSON.parse(readFileSync("public/data/courses/tsukuba-" + year + ".json", "utf8"));
  if (data.academic_year !== year) throw new Error("Unexpected KdB year");
  catalogs.set(year, new Map(data.courses.map(c => [c.course_number, c.course_name])));
}
const out = process.argv.includes("--report") && !sample ? new URL("./", import.meta.url) : ".tmp/";
const save = (name, lines) => writeFileSync(typeof out === "string" ? out + name : new URL(name, out), lines.join("\n") + "\n");
const inventory = ["year\tlabel\tkind\tfile\tpages\tsha256\turl\trows\tdistinctCodes\tkdbNameMatches\tcreditConflicts"];
const byMap = new Map();
for (const doc of documents) {
  const codes = new Map();
  for (const r of doc.rows) {
    if (!codes.has(r.code) || r.nameMatches) codes.set(r.code, r);
  }
  const rows = [...codes.values()];
  inventory.push([doc.year,doc.label,doc.kind,doc.path,doc.pages,doc.sha256,doc.url,doc.rows.length,
    rows.length, rows.filter(r => r.nameMatches).length,
    rows.filter(r => r.kdb && r.creditsCandidate && Number(r.creditsCandidate) !== Number(r.kdb[1])).length].join("\t"));
  if (doc.kind.includes("マップ")) byMap.set(doc.year + doc.label, rows);
}
save("sources.tsv", inventory);

const server = await createServer({ configFile:false, logLevel:"silent", server:{ middlewareMode:true, watch:null } });
try {
  const load = path => server.ssrLoadModule("/src/features/graduationCheck/" + path + ".ts");
  const { supportedDepartments } = await load("data/supportedDepartments");
  const { gradRequirementData } = await load("data/gradRequirementData");
  const { allocateCourses } = await load("courseAllocation");
  const results = ["department\tmajor\tadmissionYear\trule\ttotal\tcompulsory\tselect\tgroupRanges\tmapYear\tmatchedKdbRows\tcompulsoryHits\tselectHits\tunassigned\tnameCollisions\tmissingNames\tchangedRule\tkdbNames\tkdbMissingNames\tidConflicts\tstatus"];
  const details = [];
  for (const department of supportedDepartments) for (const major of department.majors) {
    let previous;
    for (const entry of major.requirements) for (const year of entry.admissionYears) {
      const id = entry.requirementId;
      const req = gradRequirementData[id];
      const rules = req.courses;
      const rows = byMap.get(year + department.label);
      if (sample && !rows) continue;
      const verified = rows?.filter(r => r.nameMatches) ?? [];
      const counts = { compulsory:0, select:0, uncounted:0 };
      const hits = new Map();
      for (const r of verified) {
        const course = { id:r.code, name:r.kdb[0], year, unit:Number(r.kdb[1]), grade:"A" };
        const { assigned, selectCandidates } = allocateCourses([course], req).allocationTraces[0];
        counts[assigned.kind]++;
        if (assigned.kind === "compulsory") {
          if (!hits.has(assigned.label)) hits.set(assigned.label, []);
          hits.get(assigned.label).push(r.code);
        }
        details.push({ department:department.key, major:major.key, year, id, page:r.page, course, assigned, selectCandidates });
      }
      const missing = rules.compulsory.filter(n => !n.includes("::") && !hits.has(n.split("//")[0]));
      const collisions = [...hits].filter(([name, ids]) => ids.length > 1 && rules.compulsory.includes(name));
      const catalog = catalogs.get(year);
      const names = new Set(catalog?.values());
      const direct = rules.compulsory.filter(n => !n.includes("::")).map(n => n.split("//")[0]);
      const conflicts = Object.entries(rules.compulsoryCourseIds ?? {}).flatMap(([name, ids]) =>
        ids.some(code => catalog?.get(code) === name) ? [] : [name]);
      const review = reviews.reviews[[department.key,major.key,year].join("/")];
      results.push([department.label,major.label,year,id,rules.compulsorySumUnit+rules.selectMinimumUnit,
        rules.compulsorySumUnit,rules.selectMinimumUnit,rules.groups.map(g=>g.slice(1,3).join("-")).join("/"),
        rows ? year : "outside", ...(!verified.length ? Array(6).fill("-") : [verified.length,counts.compulsory,
          counts.select,counts.uncounted,collisions.map(([n])=>n).join("|"),missing.length]),
        previous && previous !== id ? previous+"→"+id : "",
        ...(catalog ? [direct.filter(n => names.has(n)).length, direct.filter(n => !names.has(n)).join("|"),
          conflicts.join("|")] : ["-", "-", "-"]), review?.status ?? reviews.defaultStatus].join("\t"));
      previous = id;
    }
  }
  save("comparison.tsv", results);
  writeFileSync(".tmp/map-details.json", JSON.stringify(details));
  console.log(results.length-1, "routes,", details.length, "single-course probes");
} finally {
  await server.close();
}
