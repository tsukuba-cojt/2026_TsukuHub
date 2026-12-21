import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { supportedDepartments } from "../data/supportedDepartments";
import { gradRequirementData } from "../data/requirementDefinitions";
import { categoryByGroup } from "../requirementGroups";
import { serializeRequirement } from "../requirementVersion";
import type { Link, Missing } from "../annualLinks";

type AnnualCatalog = {
  courses: { course_number: string; academic_year: number }[];
};
type Route = {
  snapshotId: string;
  requirementId: string;
  requirementSha256: string;
  schema: number;
  years: Record<string, { version: string; blocks: [Link | Missing, number[]][] }>;
};

function load<T>(file: string): T {
  return JSON.parse(readFileSync(file + ".json", "utf8"));
}

test("全開講年度の辞書と全入学年度の参照先、集計を独立に再検証する", () => {
  const root = "public/data/graduation/links/";
  const sizes = new Map<number, number>();
  const ids = new Map<number, string[]>();
  const [head, ...rows] = readFileSync("src/features/graduationCheck/curriculum/maps/course-categories.tsv", "utf8")
    .trimEnd().split(/\r?\n/);
  const columns = head.split("\t");
  const evidence = new Map<string, string>();
  const categories = new Map([["専門科目", "specialized"], ["専門基礎科目", "specializedFoundation"],
    ["共通科目", "common"], ["関連科目", "related"]]);
  for (const row of rows) {
    const cells = row.split("\t");
    const get = (name: string) => cells[columns.indexOf(name)];
    if (!get("obligation") || !get("officialSection") || !get("evidence") || !get("kdbYear")) continue;
    const key = ["department", "major", "admissionYear", "kdbYear", "code"].map(get).join("/");
    evidence.set(key, get("obligation") === "必修" ? "compulsory" : categories.get(get("officialSection"))!);
  }
  let compared = 0;
  const versions = new Map<number, string>();
  for (const year of [2022, 2023, 2024, 2025, 2026]) {
    const kdb = load<AnnualCatalog>("public/data/courses/tsukuba-" + year);
    const dict = load<{ ids: string[]; version: string }>(root + year);
    expect(kdb.courses.every(c => c.academic_year === year)).toBe(true);
    expect(dict.ids).toEqual(kdb.courses.map(c => c.course_number).sort());
    expect(new Set(dict.ids).size).toBe(dict.ids.length);
    expect(createHash("sha256").update(JSON.stringify(dict.ids)).digest("hex").slice(0, 16)).toBe(dict.version);
    sizes.set(year, dict.ids.length);
    ids.set(year, dict.ids);
    versions.set(year, dict.version);
  }
  let examined = 0, links = 0, confirmed = 0, routes = 0;
  for (const dep of supportedDepartments) for (const major of dep.majors) {
    for (const entry of major.requirements) for (const year of entry.admissionYears) {
      const route = load<Route>(root + major.key + "-" + year);
      const def = gradRequirementData[entry.requirementId].courses;
      const groups = categoryByGroup(gradRequirementData[entry.requirementId]);
      expect(route.schema).toBe(1);
      expect(route.snapshotId).toBe([dep.key, major.key, year].join("/"));
      expect(route.requirementId).toBe(entry.requirementId);
      expect(route.requirementSha256, route.snapshotId + " の対応表を再生成してください").toBe(
        createHash("sha256").update(serializeRequirement(gradRequirementData[entry.requirementId])).digest("hex"),
      );
      expect(Object.keys(route.years).map(Number)).toEqual([...sizes.keys()].filter(y => y >= year));
      const admission = year;
      routes++;
      for (const [key, data] of Object.entries(route.years)) {
        const year = Number(key);
        expect(data.version).toBe(versions.get(year));
        const used = new Uint8Array(sizes.get(year)!);
        examined += used.length;
        for (const [value, runs] of data.blocks) {
          let n = 0;
          for (let i = 0; i < runs.length; i += 2) {
            const first = runs[i], last = runs[i + 1];
            if (!(first >= 0 && last >= first && last < used.length)) throw Error(route.snapshotId);
            for (let j = first; j <= last; j++) if (used[j]++) throw Error("重複 " + route.snapshotId);
            n += last - first + 1;
          }
          if (typeof value === "string") continue;
          confirmed += n;
          const slots = value.replace ?? (value.slot === undefined ? [] : [value.slot]);
          if (slots.some(i => !def.compulsory[i]) || value.choices.some(x => !def.select[x.index]) ||
            !slots.length && !value.choices.length) throw Error("参照不正 " + route.snapshotId);
          links += n * (slots.length + value.choices.length);
          const category = slots.length ? "compulsory" : groups.get(def.select[value.choices[0].index][5]);
          const base = [dep.label, major.label, admission, year].join("/");
          const numbers = ids.get(year)!;
          for (let i = 0; i < runs.length; i += 2) {
            for (let pos = runs[i]; pos <= runs[i + 1]; pos++) {
              const key = base + "/" + numbers[pos];
              const official = evidence.get(key);
              if (official === undefined) continue;
              if (category !== official) throw Error(key + " " + category + " / " + official);
              compared++;
            }
          }
        }
      }
    }
  }
  expect(compared).toBeGreaterThan(0);
  const report = load<{ totals: Record<string, number> }>("src/features/graduationCheck/curriculum/links-report");
  expect(report.totals).toMatchObject({ routes, examined, confirmed, links });
}, 30000);
