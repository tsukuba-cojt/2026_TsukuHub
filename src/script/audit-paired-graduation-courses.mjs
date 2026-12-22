import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";

const { values: options } = parseArgs({ options: {
  output: { type: "string" },
  candidates: { type: "string" },
  evidence: { type: "string" },
  maps: { type: "string" },
  font: { type: "string" },
} });
const root = "src/features/graduationCheck/curriculum";
const links = "public/data/graduation/links";
const read = path => JSON.parse(readFileSync(path, "utf8"));
const save = (path, value) => writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
const normalize = text => text.normalize("NFKC").toLowerCase()
  .replace(/[‐‑–—−]/g, "-").replace(/\s+/g, "").replace(/([\p{Script=Han}\p{Script=Katakana}])・(?=[a-z0-9])/gu, "$1");
const component = /^(.*?)[-・/:(]*(春学期|秋学期|春期|秋期|前編|後編|前期|後期|上巻|下巻|上|下|[ivx]{1,5}(?:-?[a-c])?|[a-c](?:-?[ivx]{1,5})?|\d{1,2})(?:[)期])?(?:\([^()]+\))?$/i;
function numbered(title) {
  const n = normalize(title);
  const match = component.exec(n);
  if (!match || match[1].length < 2 || /[a-z]$/.test(match[1]) && !/[-:/ (]/.test(title)) return null;
  const stem = match[1].replace(/[-・/:(]+$/, "");
  const part = match[2].replace(/-/g, "");
  return stem.length < 2 ? null : { stem, part };
}
const tsv = path => {
  const [header, ...lines] = readFileSync(path, "utf8").trimEnd().split(/\r?\n/);
  const fields = header.split("\t");
  return lines.map(line => Object.fromEntries(line.split("\t").map((value, i) => [fields[i], value])));
};
function add(map, key, value) {
  const items = map.get(key) ?? [];
  items.push(value);
  map.set(key, items);
}
const requiredEvidence = new Map();
for (const row of tsv(root + "/maps/required-evidence.tsv")) {
  add(requiredEvidence, row.route + "/" + row.offering, row);
}
const mapEvidence = new Map();
for (const row of tsv(root + "/maps/course-categories.tsv")) {
  if (!row.kdbYear || !row.mapPDF || !row.mapPages) continue;
  add(mapEvidence, [row.department, row.major, row.admissionYear, row.kdbYear].join("/"), row);
}
const commonAudit = read(root + "/audits/common-course-cross-audit.json");
const phaseOne = new Map(commonAudit.routes.map(route => [route.snapshotId, route]));
const report = read(root + "/links-report.json");
const mapDirectory = options.maps ?? process.env.TSUKUBA_MAPS;
const officialColumns = new Map();
if (mapDirectory) {
  const source = JSON.parse(execFileSync(process.env.PYTHON || "python", [
    "-B", "-X", "utf8", root + "/maps/annual_evidence.py", "--maps", mapDirectory,
    ...(options.font ? ["--font", options.font] : []),
  ], { maxBuffer: 64 * 1024 * 1024 }));
  for (const { reg, columns } of source.routes) {
    officialColumns.set([reg.department, reg.major, reg.year].join("/"), columns
      .filter(column => column.section < 2 && ["必", "選"].includes(column.kind))
      .map(column => ({ ...column, text: normalize(column.text) })));
  }
}
const hashes = read("src/features/graduationCheck/data/annualAssetHashes.json");
function asset(name) {
  const value = read(links + "/" + name + ".json");
  assert.equal(createHash("sha256").update(JSON.stringify(value)).digest("hex"), hashes[name], name);
  return value;
}
const catalogs = new Map();
for (const { admissionYear: year } of read(root + "/compiled/manifest.json").years) {
  const dictionary = asset(year);
  const catalog = read("public/data/courses/tsukuba-" + year + ".json");
  const byCode = new Map(catalog.courses.map(row => [row.course_number, row]));
  assert.equal(byCode.size, catalog.courses.length);
  assert.equal(dictionary.ids.length, byCode.size);
  assert.equal(dictionary.version, report.catalogs[year].version);
  assert.equal(createHash("sha256").update(JSON.stringify(catalog)).digest("hex"), report.catalogs[year].catalogHash);
  const rows = dictionary.ids.map((code, i) => {
    const row = byCode.get(code);
    assert(row, year + "/" + code);
    const credits = Number(row.credits);
    assert.equal(dictionary.credits[i], Number.isFinite(credits) ? credits : null);
    return {
      code, title: row.course_name, credits: dictionary.credits[i], semester: row.semester,
      revision: dictionary.revisions[code] ?? 0,
      sections: dictionary.sectionsByCode?.[code],
      numbered: numbered(row.course_name),
    };
  });
  catalogs.set(year, { dictionary, rows, positions: new Map(rows.map((row, i) => [row.code, i])) });
}
const stages = new Map();
const routes = [];
const candidates = [];
const facts = new Map();
const familyCounts = {};
let compared = 0;
let authoritativelyIndexed = 0;
const auditPath = root + "/audits/paired-course-audit.json";
const evidence = read(options.evidence ?? auditPath);
const lookup = new Set(evidence.cases
  .flatMap(item => item.probes.map(probe => probe.route + "/" + probe.offering)));

function classification(link, def) {
  if (typeof link === "string") return link;
  if (link.slot !== undefined || link.replace) return "compulsory";
  const groups = { 専門科目選択: "specialized", 専門基礎科目選択: "specializedFoundation",
    共通科目選択: "common", 関連科目選択: "related" };
  return [...new Set(link.choices.map(choice =>
    groups[def.groups.find(group => group[0] === def.select[choice.index][5])?.[3]] ?? "unmapped"))].sort().join("+");
}
const commonCode = code => /^[1-6]/.test(code);
const relevant = category => /compulsory|specialized/.test(category);

for (const { admissionYear, indexFile, snapshotCount } of read(root + "/compiled/manifest.json").years) {
  const index = read(root + "/compiled/" + indexFile);
  assert.equal(index.entries.length, snapshotCount);
  for (const entry of index.entries) {
    const route = entry.snapshotId;
    const { snapshot } = read(root + "/compiled/" + admissionYear + "/" + entry.fileName);
    assert.equal(snapshot.snapshotId, route);
    assert.equal(snapshot.snapshotSha256, report.routes[route].sha256);
    const [, major] = route.split("/");
    const data = asset(major + "-" + admissionYear);
    assert.equal(data.snapshotId, route);
    assert.equal(data.requirementId, snapshot.requirementId);
    const stage = phaseOne.get(route);
    assert(stage, route);
    const def = snapshot.requirement.courses;
    assert.deepEqual(Object.keys(data.years).map(Number),
      [...catalogs.keys()].filter(year => year >= admissionYear));
    const scope = { route, department: snapshot.department.label, major: snapshot.major.label, admissionYear,
      regulation: admissionYear + ".pdf p." + report.routes[route].page };
    const sourceColumns = officialColumns.get([scope.department, scope.major, admissionYear].join("/")) ?? [];
    const routeStats = { ...scope, offerings: [] };
    routes.push(routeStats);
    const definitions = def.compulsory.map(value => {
      const [main, alternatives] = value.split("//");
      return { main, alternatives: alternatives ? JSON.parse(alternatives.replaceAll("'", '"')) : [] };
    });
    const previous = new Map();
    for (const [offering, annual] of Object.entries(data.years)) {
      const year = Number(offering);
      const { dictionary, rows, positions } = catalogs.get(year);
      assert.equal(annual.version, dictionary.version);
      assert.equal(rows.length, report.routes[route].years[year].examined);
      const matched = Array(rows.length).fill("unrelated");
      for (const [link, runs] of annual.blocks) {
        assert.equal(runs.length % 2, 0);
        for (let i = 0; i < runs.length; i += 2) {
          const [start, end] = [runs[i], runs[i + 1]];
          assert(start >= 0 && start <= end && end < rows.length);
          for (let j = start; j <= end; j++) {
            assert.equal(matched[j], "unrelated");
            matched[j] = link;
          }
        }
      }
      compared += rows.length;
      const categories = matched.map(link => classification(link, def));
      const linked = new Map();
      const families = new Map();
      const titles = new Map();
      const common = { englishRequired: 0, secondLanguageBasicRequired: 0, kokugoIIRequired: 0 };
      const secondLanguageCategories = {};
      const stats = { year, compared: rows.length, candidates: 0 };
      routeStats.offerings.push(stats);
      const describe = i => {
        const { numbered: _, ...row } = rows[i];
        return { ...row, currentCategory: categories[i], link: matched[i] };
      };
      const candidate = (kind, key, indexes, extra = {}) => {
        stats.candidates++;
        familyCounts[kind] = (familyCounts[kind] ?? 0) + 1;
        if (options.candidates) candidates.push({ ...scope, offering: year, kind, key,
          courses: [...new Set(indexes)].map(describe), confirmation: "unverified",
          correctCategory: null, cause: null, proposal: "原本の欄、注記、対象番号を確認する", ...extra });
      };
      let filledCommon = 0;
      for (let i = 0; i < rows.length; i++) {
        const { code, title, numbered: part } = rows[i];
        if (commonCode(code)) {
          const basic = /^3[2-7]/.test(code) && /^基礎.+語(?:ai|aii|bi)$/.test(normalize(title));
          if (basic) secondLanguageCategories[categories[i]] = (secondLanguageCategories[categories[i]] ?? 0) + 1;
          if (categories[i] === "compulsory") {
            if (/^31[HJKL]/.test(code)) common.englishRequired++;
            if (basic) common.secondLanguageBasicRequired++;
            if (/^520/.test(code) && normalize(title) === "国語ii") common.kokugoIIRequired++;
            filledCommon++;
          }
          continue;
        }
        if (part) add(families, part.stem, i);
        if (matched[i].slot !== undefined) add(linked, matched[i].slot, i);
        add(titles, normalize(title), i);
      }
      stats.commonRecheck = { ...common, allCommonRequiredNumbers: filledCommon, secondLanguageCategories };
      for (const [stem, indexes] of families) {
        if (new Set(indexes.map(i => rows[i].numbered.part)).size < 2) continue;
        if (indexes.some(i => relevant(categories[i])) && new Set(indexes.map(i => categories[i])).size > 1) {
          candidate("different-component-classification", stem, indexes);
        }
        // PDF列の抽出は検索手掛かり。科目番号・正しい配分先は原本を確認して確定する。
        for (const column of sourceColumns) {
          if (!column.text.includes(stem)) continue;
          const named = indexes.filter(i => column.text.includes(normalize(rows[i].title)));
          if (new Set(named.map(i => rows[i].numbered.part)).size < 2) continue;
          const expectedCategory = column.section === 0 ? "specialized" : "specializedFoundation";
          const missing = named.filter(i => column.kind === "必"
            ? categories[i] !== "compulsory"
            : !categories[i].split("+").includes(expectedCategory));
          if (missing.length) candidate("official-column-component-disagrees", stem, named,
            { column: { section: column.section, obligation: column.kind }, missing: missing.map(i => rows[i].code) });
        }
      }
      for (const [title, indexes] of titles) {
        if (indexes.length < 2) continue;
        const compulsory = indexes.filter(i => categories[i] === "compulsory");
        if (compulsory.length && compulsory.length < indexes.length) candidate("same-title-different-number", title, indexes);
        if (compulsory.length > 1 && new Set(compulsory.map(i => matched[i].slot)).size > 1) {
          candidate("same-title-different-required-slot", title, compulsory);
        }
      }
      definitions.forEach(({ main, alternatives }, slot) => {
        const actual = linked.get(slot) ?? [];
        const expected = alternatives.map(name => titles.get(normalize(name)) ?? []).filter(list => list.length);
        const missing = expected.filter(items => !items.some(i => matched[i].slot === slot));
        if (missing.length && alternatives.length >= 2) candidate("explicit-component-unlinked", main, [...actual, ...missing.flat()], { slot });
        const members = new Map();
        for (const i of actual) {
          const part = rows[i].numbered;
          if (part && matched[i].member === undefined) add(members, normalize(rows[i].title), i);
        }
        if (main.includes("::") && [...members.values()].some(list => list.length > 1)) {
          candidate("numbered-required-component-without-member", main, actual, { slot });
        }
        const identifiers = def.compulsoryCourseIdsByYear?.[year]?.[main.split("::")[0]] ??
          def.compulsoryCourseIds?.[main.split("::")[0]] ?? [];
        if (identifiers.length && actual.length === 0 && identifiers.some(code => !commonCode(code))) {
          const found = identifiers.map(code => positions.get(code)).filter(i => i !== undefined);
          candidate("configured-number-without-required-link", main, found, { slot, configuredNumbers: identifiers });
        }
        if (actual.some(i => rows[i].numbered) || alternatives.length) {
          const set = new Set(actual.map(i => rows[i].code));
          const prior = previous.get(slot);
          if (prior?.size && set.size && ![...set].some(code => prior.has(code))) {
            candidate("required-number-changed-between-offerings", main, actual, { slot, previousNumbers: [...prior] });
          }
          previous.set(slot, set);
        }
      });
      for (const row of requiredEvidence.get(route + "/" + year) ?? []) {
        if (commonCode(row.id)) continue;
        authoritativelyIndexed++;
        const i = positions.get(row.id);
        if (i === undefined || "compulsory-" + matched[i].slot !== row.slot) {
          candidate("required-evidence-disagrees-with-link", row.label, i === undefined ? [] : [i], { evidence: row });
        }
      }
      for (const row of mapEvidence.get([scope.department, scope.major, admissionYear, year].join("/")) ?? []) {
        if (commonCode(row.code)) continue;
        const i = positions.get(row.code);
        if (i === undefined || !rows[i].numbered || normalize(rows[i].title) !== normalize(row.name) ||
          Number(row.units) !== rows[i].credits) continue;
        if (row.obligation === "必修" && categories[i] !== "compulsory") {
          candidate("map-required-labelled-course", row.name, [i], { map: row.mapPDF, pages: row.mapPages });
        }
      }
      for (let i = 0; i < def.select.length; i++) {
        const rule = def.select[i];
        const requiredNames = rule[6]?.minimumIncludedUnits?.flatMap(item => item.courseNames ?? []) ?? [];
        const missing = requiredNames.filter(name => numbered(name)).flatMap(name =>
          (titles.get(normalize(name)) ?? []).filter(pos => !matched[pos].choices?.some(choice => choice.index === i && choice.included.length)));
        if (missing.length) candidate("select-included-component-unlinked", rule[4], missing, { ruleIndex: i });
      }
      if (lookup.has(route + "/" + year)) facts.set(route + "/" + year, { describe, positions, scope });
      if (year === admissionYear) {
        const phaseSnapshot = stage.currentLinkSnapshot;
        stages.set(route, {
          route,
          phaseOneRuleIds: stage.appliedCommonRuleIds,
          firstOffering: stats.commonRecheck,
          phaseOneReported: { englishRequired: phaseSnapshot.enReqComp, secondLanguageBasicRequired: phaseSnapshot.lang2BasicComp,
            kokugoIIRequired: phaseSnapshot.kokugo2Comp },
          independentComparison: {
            englishRequiredCountMatches: common.englishRequired === phaseSnapshot.enReqComp,
            secondLanguageBasicRequiredCountMatches: common.secondLanguageBasicRequired === phaseSnapshot.lang2BasicComp,
            kokugoIIRequiredCountMatches: common.kokugoIIRequired === phaseSnapshot.kokugo2Comp,
          },
        });
      }
    }
  }
}
assert.equal(routes.length, 198);
assert.equal(routes.length, Object.keys(report.routes).length);
assert.equal(compared, report.totals.examined);
const cases = evidence.cases.map(({ probes, ...item }) => ({
  ...item, probes: probes.map(({ route, offering, codes, scenarios }) => {
    const { describe, positions, scope } = facts.get(route + "/" + offering);
    return { ...scope, offering, codes, ...(scenarios ? { scenarios } : {}), courses: codes.map(code => {
      assert(positions.has(code), route + "/" + offering + "/" + code);
      return describe(positions.get(code));
    }) };
  }),
}));
if (cases.some(item => item.probes.some(probe => probe.scenarios?.length))) {
  const { createServer } = await import("vite");
  const server = await createServer({ configFile: false, logLevel: "silent", server: { middlewareMode: true, watch: null, ws: false } });
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async url => {
    assert(typeof url === "string" && /^\/data\/[\w/.-]+\.json$/.test(url) && !url.includes(".."));
    return new Response(readFileSync("public" + url));
  };
  try {
    const { checkGraduationWithCatalog } = await server.ssrLoadModule("/src/features/graduationCheck/checkGraduation.ts");
    const { requirementItemStatus } = await server.ssrLoadModule("/src/features/graduationCheck/requirementStatus.ts");
    const { supportedDepartments } = await server.ssrLoadModule("/src/features/graduationCheck/data/supportedDepartments.ts");
    const supported = supportedDepartments.flatMap(({ key, majors }) => majors.flatMap(major =>
      major.requirements.flatMap(rule => rule.admissionYears.map(year => [key, major.key, year].join("/")))));
    assert.deepEqual(supported.sort(), routes.map(item => item.route).sort());
    for (const item of cases) for (const probe of item.probes) {
      if (!probe.scenarios?.length) continue;
      probe.runtime = [];
      for (const { label, codes, requirement } of probe.scenarios) {
        const courses = codes.map(id => {
          const row = probe.courses.find(course => course.code === id);
          assert(row, id);
          return { id, name: row.title, unit: row.credits, year: probe.offering, grade: "A" };
        });
        const checked = await checkGraduationWithCatalog(courses, report.routes[probe.route].requirementId, "tsukuba", probe.admissionYear);
        const rule = checked.details.requirementItems.find(entry => entry.label === requirement);
        if (requirement) assert(rule, probe.route + ": " + requirement);
        probe.runtime.push({ label, codes,
          categoryUnits: Object.fromEntries(checked.categories.map(group => [group.category, group.earnedUnits])),
          ...(rule ? { requirement: { label: rule.label, earned: rule.earnedUnits, minimum: rule.minimumUnits,
            calculatedSatisfied: rule.isSatisfied, status: requirementItemStatus(rule), courses: rule.courses.map(course => course.id) } } : {}),
          unclassified: checked.details.uncountedCourses.map(course => course.id),
        });
      }
    }
  } finally {
    globalThis.fetch = originalFetch;
    await server.close();
  }
}
const count = (items, key) => Object.fromEntries([...new Set(items.map(item => item[key]))]
  .map(value => [value, items.filter(item => item[key] === value).length]));
const result = {
  schemaVersion: 1, baseline: evidence.baseline, analysisDate: evidence.analysisDate,
  phaseOneReviewedCases: evidence.phaseOneReviewedCases,
  totals: { routes: routes.length, offerings: routes.reduce((sum, route) => sum + route.offerings.length, 0),
    compared, officialPdfRoutesExtracted: officialColumns.size, specialistRequiredEvidenceRows: authoritativelyIndexed,
    candidateOccurrences: Object.values(familyCounts).reduce((a, b) => a + b, 0),
    candidatesBySignal: familyCounts, verifiedCasesByStatus: count(cases, "status"),
    confirmedByCause: count(cases.filter(item => item.status === "confirmed_misclassification"), "cause"),
  },
  phaseOneRecheck: [...stages.values()], routes, cases,
};
if (options.candidates) save(options.candidates, candidates);
if (options.output) save(options.output, result);
else console.log(JSON.stringify(result.totals, null, 2));
