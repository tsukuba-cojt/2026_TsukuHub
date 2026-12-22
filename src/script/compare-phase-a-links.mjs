// Phase A の分類差分。旧・新の select 配列の添字は互換でないため、それぞれの定義で復元する。
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const [oldLinks, oldCompiled, option] = process.argv.slice(2);
assert(oldLinks && oldCompiled, "旧 links と旧 compiled のディレクトリが必要です");
const newLinks = "public/data/graduation/links";
const newCompiled = "src/features/graduationCheck/curriculum/compiled";
const read = (...parts) => JSON.parse(readFileSync(join(...parts), "utf8"));
const paths = dir => readdirSync(dir).filter(name => /-20[0-9]{2}\.json$/.test(name)).sort();
const files = paths(oldLinks);
assert.deepEqual(paths(newLinks), files);
assert.equal(files.length, 198);

const groupLabels = new Map([
  ["専門科目選択", "専門選択"], ["専門基礎科目選択", "専門基礎選択"],
  ["共通科目選択", "共通選択"], ["関連科目選択", "関連選択"],
]);
function decode(blocks, def, size) {
  const groups = new Map(def.groups.map(([id, , , label]) => [id, groupLabels.get(label)]));
  const rows = Array(size).fill({ raw: '"unrelated"', category: "未分類" });
  for (const [link, ranges] of blocks) {
    const category = typeof link === "string" || link.courseKey ? "未分類"
      : link.slot !== undefined || link.replace ? "必修" : groups.get(def.select[link.choices[0].index][5]);
    assert(category);
    const entry = { raw: JSON.stringify(link), category, conditional: Boolean(link.courseKey) };
    for (let i = 0; i < ranges.length; i += 2) rows.fill(entry, ranges[i], ranges[i + 1] + 1);
  }
  return rows;
}

const totals = { routes: files.length, changedRoutes: 0, offerings: 0, changedOfferings: 0,
  examined: 0, changedLinks: 0, categoryChanges: 0, routesWithCategoryChanges: 0,
  offeringsWithCategoryChanges: 0, conditional: 0, transitions: {} };
const dictionaries = new Map();
for (const file of files) {
  const before = read(oldLinks, file), after = read(newLinks, file);
  assert.equal(before.snapshotId, after.snapshotId);
  assert.equal(before.auditStatus, after.auditStatus);
  assert.deepEqual(Object.keys(before.years), Object.keys(after.years));
  if (JSON.stringify(before) !== JSON.stringify(after)) totals.changedRoutes++;
  const [dep, major, year] = after.snapshotId.split("/");
  const get = dir => read(dir, year, dep, major + ".json").snapshot.requirement.courses;
  const previous = get(oldCompiled), current = get(newCompiled);
  let changed = false;
  for (const [offering, data] of Object.entries(after.years)) {
    const prior = before.years[offering];
    if (!dictionaries.has(offering)) {
      const dict = read(newLinks, offering + ".json");
      assert.deepEqual(dict.ids, read(oldLinks, offering + ".json").ids);
      dictionaries.set(offering, dict);
    }
    const { ids, version } = dictionaries.get(offering);
    assert(prior.version === version && data.version === version);
    totals.offerings++;
    totals.examined += ids.length;
    if (JSON.stringify(prior.blocks) !== JSON.stringify(data.blocks)) totals.changedOfferings++;
    const left = decode(prior.blocks, previous, ids.length), right = decode(data.blocks, current, ids.length);
    let count = 0;
    for (let i = 0; i < ids.length; i++) {
      const from = left[i], to = right[i];
      if (from.raw === to.raw && from.category === to.category) continue;
      totals.changedLinks++;
      if (to.conditional) totals.conditional++;
      if (option === "--details") console.log(JSON.stringify({
        route: after.snapshotId, offering, code: ids[i], from: from.category, to: to.category,
        before: JSON.parse(from.raw), after: JSON.parse(to.raw),
      }));
      if (from.category === to.category) continue;
      const key = from.category + "→" + to.category;
      totals.transitions[key] = (totals.transitions[key] ?? 0) + 1;
      count++;
    }
    if (count) {
      changed = true;
      totals.offeringsWithCategoryChanges++;
      totals.categoryChanges += count;
    }
  }
  if (changed) totals.routesWithCategoryChanges++;
}
assert.equal(totals.offerings, 500);
console.log(JSON.stringify(totals));
