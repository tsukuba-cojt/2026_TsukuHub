// Offline audit of a published association. Never evaluate matchers against a transcript.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";

const [routeId, offering, number] = process.argv.slice(2);
const curriculum = "src/features/graduationCheck/curriculum";
const assets = "public/data/graduation/links";
const read = path => JSON.parse(readFileSync(path + ".json", "utf8"));
const report = read(curriculum + "/links-report");
const route = report.routes[routeId];
assert(route && route.years[offering] && number,
  "Example: node src/script/inspect-graduation-link.mjs coins/coins-ss/2026 2026 GB26403");
const [department, major, admission] = routeId.split("/");
const { snapshot } = read([curriculum, "compiled", admission, department, major].join("/"));
const data = read(assets + "/" + major + "-" + admission);
const dict = read(assets + "/" + offering);
const { version, blocks } = data.years[offering];
assert(data.snapshotId === routeId && version === dict.version && route.sha256 === snapshot.snapshotSha256);
const code = number.trim();
const position = dict.ids.indexOf(code);
const block = blocks.find(([,runs]) => runs.some((start,i) =>
  i % 2 === 0 && start <= position && position <= runs[i+1]));
const link = block?.[0] ?? (position < 0 ? "missing-code" : "unrelated");
const course = read("public/data/courses/tsukuba-" + offering).courses.find(c => c.course_number === code);
const def = snapshot.requirement.courses;
const slots = link.replace instanceof Array ? link.replace : link.slot === undefined ? [] : [link.slot];
const requirements = [
  ...slots.map(i => ({ id: "compulsory-" + i, condition: def.compulsory[i] })),
  ...(link.choices ?? []).map(({index, included, counts}) => {
    const rule = def.select[index];
    return {
      id: "select-" + index, group: def.groups.find(g => g[0] === rule[5]),
      condition: rule, minimumCourses: data.minimumCourses?.[index],
      children: included.map(i => "select-" + index + "-included-" + i),
      counts: counts.map(i => def.courseCountRequirements[i]),
    };
  }),
];
const [header,...rows] = readFileSync(curriculum + "/maps/course-categories.tsv", "utf8").split(/\r?\n/);
const fields = header.split("\t");
const evidence = rows.filter(row => row.startsWith([snapshot.department.label,snapshot.major.label,admission,""].join("\t")))
  .map(row => row.split("\t")).filter(values => values[fields.indexOf("code")] === code)
  .map(values => Object.fromEntries(["mapPDF","mapPages","officialSection","obligation","evidence"]
    .map(k => [k,values[fields.indexOf(k)]])));
console.log(JSON.stringify({
  routeId, offering, code, title: course?.course_name, credits: course?.credits,
  regulation: admission + ".pdf p." + route.page, rule: route.requirementId,
  sourceHash: report.catalogs[offering].sha256, evidence, link, requirements,
  review: route.review, issues: route.issues,
}, null, 2));
