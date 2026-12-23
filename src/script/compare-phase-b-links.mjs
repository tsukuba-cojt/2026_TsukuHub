// Phase A の対応表・定義・配分処理を同一コミットから取得。基準JSONには書き込まない。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "vite";

const base = "e94ad2e8ac1111394a5428ab8175911f01aaf593";
const root = "src/features/graduationCheck";
const links = "public/data/graduation/links";
const read = file => JSON.parse(readFileSync(file, "utf8"));
const routes = readdirSync(links).filter(n => /-20\d\d\.json$/.test(n)).sort();
const compiled = id => {
  const [dep, major, year] = id.split("/");
  return root + "/curriculum/compiled/" + year + "/" + dep + "/" + major + ".json";
};
const files = [...routes, ...[2022, 2023, 2024, 2025, 2026].map(y => y + ".json")].map(f => links + "/" + f);
files.push(...routes.map(f => compiled(read(links + "/" + f).snapshotId)), root + "/allocateLinks.ts");
const raw = execFileSync("git", ["cat-file", "--batch"], {
  input: files.map(f => base + ":" + f + "\n").join(""), maxBuffer: 64 * 1024 * 1024,
});
let pos = 0;
const previous = new Map();
for (const file of files) {
  const end = raw.indexOf(10, pos), len = Number(raw.toString("utf8", pos, end).trim().split(" ").at(-1));
  assert(Number.isInteger(len), file);
  previous.set(file, raw.toString("utf8", end + 1, end + 1 + len));
  pos = end + len + 2;
}
const old = name => JSON.parse(previous.get(name));
const vite = await createServer({ configFile: false, server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true },
  plugins: [{ name: "phase-a", resolveId(id) { if (id === "phase-a.ts") return process.cwd().replaceAll("\\", "/") + "/" + root + "/phase-a.ts"; },
    load(id) { if (id.endsWith("/phase-a.ts")) return previous.get(root + "/allocateLinks.ts"); } }] });
const { allocateLinks } = await vite.ssrLoadModule("/" + root + "/allocateLinks.ts");
const { allocateLinks: priorAllocation } = await vite.ssrLoadModule("phase-a.ts");
const { calculateGraduationProgress } = await vite.ssrLoadModule("/" + root + "/progress.ts");
const { categoryByGroup } = await vite.ssrLoadModule("/" + root + "/requirementGroups.ts");
await vite.close();
const byYear = new Map();
const totals = { routes: routes.length, offerings: 0, positions: 0, changedTables: 0, changedOfferings: 0,
  before: {}, after: {}, transitions: {}, categories: {}, added: 0, removed: 0, causes: {}, unexplained: 0,
  specialist: { rows: 0, slots: 0, disconnected: [], states: {}, comparative: {} },
  samples: { changed: 0, creditDelta: [0, 0, 0, 0, 0] } };
const count = (group, key) => { group[key] = (group[key] ?? 0) + 1; };
const specialty = /専門(語学|英語|外国語)/;
const details = [];
function decode(data, dict, rule, after) {
  const groups = categoryByGroup(rule);
  const result = Array(dict.ids.length).fill({ status: "unclassified", options: [], category: "-", link: "unrelated" });
  for (const [link, ranges] of data.blocks) {
    let status = "unclassified", category = "-";
    const options = [];
    if (typeof link === "object") {
      if (link.slot !== undefined) options.push("c" + link.slot);
      for (const slot of link.alternativeSlots ?? link.replace ?? []) options.push("c" + slot);
      for (const ch of link.choices) options.push("s" + ch.index);
      if (link.courseKey || link.condition === "englishPe" || link.admissionOnly ||
          link.substituteLanguage && !link.choices.length) status = "unclassified";
      else {
        const required = !link.substituteLanguage && (link.slot !== undefined || link.replace);
        category = required ? "compulsory" : groups.get(rule.courses.select[link.choices[0].index][5]);
        status = after && (link.alternativeSlots || !required && link.choices.length > 1) ? "provisional"
          : link.notice && !link.substituteLanguage || link.condition || link.label === "比較文化第一専門外国語" ? "personal" : "confirmed";
      }
    } else if (link === "excluded") status = "excluded";
    const record = { link, category, status, options };
    for (let i = 0; i < ranges.length; i += 2) result.fill(record, ranges[i], ranges[i + 1] + 1);
  }
  return result;
}
const state = (r, notice) => r.status === "confirmed" && notice ? "personal" : r.status;
function reason(code, link) {
  if (/^(1109502|1111302|1130(0[1-9]|1[0-9]|20)2|1228([34][0-9]|55|2[12])1)$/.test(code)) return "FYS・誘い";
  if (/^(2161403|22613[4-9]3|2505373)$/.test(code)) return "体育";
  if (/^3[1-7]/.test(code)) return link?.substituteLanguage ? "日本語母語代替" : "外国語";
  if (/^(AC53|EC1[34]|EB12[1-4]22|FG|FF[2-5]00[567]1|W86[23]|HC20142|GE50[78])/.test(code)) return code.slice(0, 2);
}
for (const name of routes) {
  const file = links + "/" + name, a = old(file), b = read(file), route = b.snapshotId;
  assert.equal(a.snapshotId, route);
  assert.equal(a.auditStatus, b.auditStatus);
  assert.deepEqual(Object.keys(a.years), Object.keys(b.years));
  if (JSON.stringify(a) !== JSON.stringify(b)) totals.changedTables++;
  const left = old(compiled(route)).snapshot.requirement, right = read(compiled(route)).snapshot.requirement;
  for (const [year, data] of Object.entries(b.years)) {
    const prior = a.years[year];
    totals.offerings++;
    if (JSON.stringify(prior.blocks) !== JSON.stringify(data.blocks)) totals.changedOfferings++;
    if (!byYear.has(year)) {
      const file = links + "/" + year + ".json", dict = read(file);
      assert.deepEqual(old(file).ids, dict.ids);
      const names = new Map(read("public/data/courses/tsukuba-" + year + ".json").courses.map(c =>
        [c.course_number, c.course_name.normalize("NFKC").replace(/\s/g, "")]));
      byYear.set(year, { dict, names });
    }
    const { dict, names } = byYear.get(year);
    assert(data.version === dict.version && prior.version === dict.version);
    const from = decode(prior, dict, left, false), to = decode(data, dict, right, true);
    const sample = [], slots = new Set();
    for (const [i, code] of dict.ids.entries()) {
      const x = from[i], y = to[i], note = dict.sectionsByCode[code], title = names.get(code);
      const before = state(x, note), after = state(y, note);
      totals.positions++;
      count(totals.before, before);
      count(totals.after, after);
      if (after !== before) count(totals.transitions, before + "→" + after);
      if (x.category !== y.category) count(totals.categories, x.category + "→" + y.category);
      const added = y.options.filter(t => !x.options.includes(t)).length;
      const removed = x.options.filter(t => !y.options.includes(t)).length;
      totals.added += added;
      totals.removed += removed;
      if (x.category !== y.category || added || removed || (before === "excluded") !== (after === "excluded")) {
        const cause = reason(code, y.link);
        count(totals.causes, cause ?? "要調査");
        if (!cause) totals.unexplained++;
        if (!cause || process.argv.includes("--details")) details.push({ route, year, code, title, before, after,
          previous: x.options, current: y.options, cause });
      }
      if (y.link.slot !== undefined) slots.add(y.link.slot);
      if (specialty.test(title)) {
        totals.specialist.rows++;
        count(totals.specialist.states, after);
        if (route === "comparative-culture/comparative-culture/2023" && /^AC5[23]/.test(code))
          count(totals.specialist.comparative, y.category + "/" + after);
      }
      if (/^(AC52|AC53|AC67|EC1[34]|EB12|W86|FG181|FG[2-5]02|FF[2-5]00|31[HJKL]A0[12]2|3[23]([HJK]1012|51112)|21111[2389]3|22112[67]3|231(3283|3293|4283)|1207011|1401011|3920)/.test(code) &&
          (x.category !== "-" || y.category !== "-") && dict.credits[i] > 0)
        sample.push([{ id: code, name: title, unit: dict.credits[i], grade: "A", year: Number(year) }, x.link, y.link]);
    }
    right.courses.compulsory.forEach((label, i) => {
      if (!specialty.test(label)) return;
      totals.specialist.slots++;
      if (!slots.has(i)) totals.specialist.disconnected.push({ route, year, label });
    });
    const run = (rows, rule, fn, col) => {
      const allocation = fn(new Map(rows.map(r => [r[0], r[col]])), rule);
      return calculateGraduationProgress(rule, allocation.compulsoryResults, allocation.selectResults, "five-category")
        .categories.map(c => c.earnedUnits);
    };
    const oldUnits = run(sample, left, priorAllocation, 1), units = run(sample, right, allocateLinks, 2);
    assert.deepEqual(units, run([...sample].reverse(), right, allocateLinks, 2), route + year);
    if (units.some((u, i) => u !== oldUnits[i])) totals.samples.changed++;
    units.forEach((u, i) => { totals.samples.creditDelta[i] += u - oldUnits[i]; });
  }
}
// 単独候補1000件と複数候補200件。選択上限を超える入力のDPの目安。
if (process.argv.includes("--benchmark")) {
  const rule = read(compiled("medicine/medicine/2026")).snapshot.requirement;
  const choice = index => ({ index, included: [], limits: [], counts: [], tracks: [] });
  const input = new Map(Array.from({ length: 1200 }, (_, i) => [
    { id: "T" + i, name: "計測", unit: 1, grade: i % 10 === 0 ? "履修中" : "A", year: 2026 },
    { choices: (i < 200 ? [2, 5] : [0]).map(choice) },
  ]));
  globalThis.gc?.();
  const start = performance.now(), heap = process.memoryUsage().heapUsed;
  const result = allocateLinks(input, rule);
  totals.benchmark = { courses: result.allocationTraces.length, ms: Math.round(performance.now() - start),
    heapDeltaMiB: (process.memoryUsage().heapUsed - heap) / 1048576 };
}
assert.equal(totals.routes, 198);
assert.equal(totals.offerings, 500);
if (process.argv.includes("--details")) writeFileSync(".tmp/phase-b-changes.json", JSON.stringify(details));
console.log(JSON.stringify(totals, null, 2));
assert.equal(totals.unexplained, 0);
