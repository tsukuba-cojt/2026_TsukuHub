import { supportedDepartments } from "./data/supportedDepartments";
import { GraduationCatalogError } from "./graduationCatalog";
import { serializeRequirement } from "./requirementVersion";
import type { Course, GradRequirement, RequirementId } from "./types";

export type Choice = {
  index: number;
  included: number[];
  limits: number[];
  counts: number[];
  tracks: string[];
};
export type Link = { member?: number; slot?: number; label?: string; replace?: number[]; onlyIfNone?: boolean; choices: Choice[] };
export type Missing = "invalid" | "missing-year" | "missing-code" | "excluded" | "ambiguous" | "conflict" | "unrelated";
type Block = [Link | Missing, number[]];
type Route = {
  schema: number;
  snapshotId: string;
  requirementId: RequirementId;
  requirementSha256: string;
  review: boolean;
  reviewRequirementIds: string[];
  conditionalRequired?: number[];
  minimumCourses?: Record<number, number>;
  years: Record<number, { version: string; blocks: Block[] }>;
};
type Dictionary = { schema: number; year: number; version: string; ids: string[] };

async function load<T>(name: string): Promise<T> {
  const response = await fetch("/data/graduation/links/" + name + ".json");
  if (!response.ok) throw new GraduationCatalogError("卒業要件の対応表を取得できませんでした。");
  return response.json();
}

function validate(valid: unknown): asserts valid {
  if (!valid) throw new GraduationCatalogError("卒業要件の対応表と年度・要件の定義が一致しません。");
}

export async function loadAnnualLinks(
  courses: Course[], id: RequirementId, year: number, requirement: GradRequirement,
) {
  const routes = supportedDepartments.flatMap(dep => dep.majors.filter(major =>
    major.requirements.some(r => r.requirementId === id && r.admissionYears.includes(year))
  ).map(major => ({ dep, major })));
  validate(routes.length === 1);
  const [{ dep, major }] = routes;
  const route = await load<Route>(major.key + "-" + year);
  validate(route.schema === 1 && route.snapshotId === [dep.key, major.key, year].join("/") &&
    route.requirementId === id && typeof route.review === "boolean" &&
    Array.isArray(route.reviewRequirementIds) && /^[a-f0-9]{64}$/.test(route.requirementSha256));
  if (!globalThis.crypto?.subtle) {
    throw new GraduationCatalogError("対応表を検証できません。HTTPSでページを開いてください。");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serializeRequirement(requirement)));
  validate(route.requirementSha256 === Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")).join(""));
  const matches = new Map<Course, Link | Missing>();
  const def = requirement.courses;
  await Promise.all([...new Set(courses.map(c => c.year))].map(async offering => {
    const data = route.years[offering];
    const rows = courses.filter(c => c.year === offering);
    if (!data || offering < year) {
      for (const c of rows) matches.set(c, "missing-year");
      return;
    }
    const dict = await load<Dictionary>(String(offering));
    validate(dict.schema === 1 && dict.version === data.version && dict.year === offering);
    const index = new Map(dict.ids.map((code, i) => [code, i]));
    const links: (Link | Missing)[] = [];
    for (const [link, runs] of data.blocks) {
      if (typeof link !== "string") {
        if (link.replace) validate(link.replace.length && link.replace.every(slot => def.compulsory[slot]));
        else validate(link.slot !== undefined ? def.compulsory[link.slot] : link.choices.length);
        for (const choice of link.choices) validate(def.select[choice.index]);
      }
      for (let i = 0; i < runs.length; i += 2) {
        const start = runs[i], end = runs[i + 1];
        validate(Number.isInteger(start) && Number.isInteger(end) && start >= 0 && start <= end && end < dict.ids.length);
        for (let j = start; j <= end; j++) {
          validate(!links[j]);
          links[j] = link;
        }
      }
    }
    for (const c of rows) {
      const code = c.id.trim();
      const pos = index.get(code);
      matches.set(c, !code ? "invalid" : pos === undefined ? "missing-code" : links[pos] ?? "unrelated");
    }
  }));
  return {
    matches: new Map(courses.map(c => [c, matches.get(c) ?? "invalid"] as const)),
    review: route.review,
    reviewRequirementIds: route.reviewRequirementIds,
    minimumCourses: route.minimumCourses,
    conditionalRequired: route.conditionalRequired,
  };
}
