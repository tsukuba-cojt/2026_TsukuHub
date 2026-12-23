import { supportedDepartments } from "./data/supportedDepartments";
import { GraduationCatalogError } from "./graduationCatalog";
import { verifyAsset } from "./verifyAsset";
import { serializeRequirement } from "./requirementVersion";
import type { Course, GradRequirement, RequirementId } from "./types";

export type Choice = {
  strength?: number;
  index: number;
  included: number[];
  limits: number[];
  counts: number[];
  tracks: string[];
};
export type Link = {
  alternativeSlots?: number[];
  overflowOnly?: boolean;
  evidence?: string;
  notice?: string;
  plan?: string;
  previous?: string;
  nativeAlternative?: boolean;
  activity?: "annual" | "intensive" | "full";
  languageCount?: number;
  splitWith?: number;
  creditLanguage?: string;
  designatedTrack?: string;
  condition?: "transition" | "transfer" | "autumn" | "englishPe";
  admissionOnly?: boolean;
  designatedSeminar?: boolean;
  substituteLanguage?: string;
  courseKey?: string;
  member?: number;
  language?: string;
  slot?: number;
  label?: string;
  replace?: number[];
  onlyIfNone?: boolean;
  choices: Choice[];
};
export type Missing = "invalid" | "missing-year" | "missing-code" | "excluded" | "ambiguous" | "conflict" | "unrelated";
type Block = [Link | Missing, number[]];
type Route = {
  schema: number;
  snapshotId: string;
  requirementId: RequirementId;
  requirementSha256: string;
  auditStatus: "approved" | "needs_review" | "unsupported";
  issues: string[];
  review: boolean;
  reviewRequirementIds: string[];
  conditionalRequired?: number[];
  minimumCourses?: Record<number, number>;
  years: Record<number, { version: string; blocks: Block[] }>;
};
type Dictionary = {
  schema: number;
  year: number;
  version: string;
  ids: string[];
  credits: (number | null)[];
  revisions: Record<string, number>;
  sectionsByCode?: Record<string, string>;
};

async function load<T>(name: string): Promise<T> {
  const response = await fetch("/data/graduation/links/" + name + ".json");
  if (!response.ok) throw new GraduationCatalogError("卒業要件の対応表を取得できませんでした。");
  const data = await response.json();
  await verifyAsset(name, data);
  return data as T;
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
  validate(route.schema === 2 && route.snapshotId === [dep.key, major.key, year].join("/") &&
    route.requirementId === id && typeof route.review === "boolean" &&
    Array.isArray(route.reviewRequirementIds) && /^[a-f0-9]{64}$/.test(route.requirementSha256));
  if (!globalThis.crypto?.subtle) {
    throw new GraduationCatalogError("対応表を検証できません。HTTPSでページを開いてください。");
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(serializeRequirement(requirement)));
  validate(route.requirementSha256 === Array.from(new Uint8Array(digest), byte =>
    byte.toString(16).padStart(2, "0")).join(""));
  const reviewIds = new Set(route.reviewRequirementIds);
  const issues = new Set(route.issues);
  const revisions = new Map<number, Record<string, number>>();
  const matches = new Map<Course, Link | Missing>();
  const sections = new Map<Course, string>();
  const def = requirement.courses;
  await Promise.all([...new Set(courses.map(c => c.year))].map(async offering => {
    const data = route.years[offering];
    const rows = courses.filter(c => c.year === offering);
    if (!data || offering < year) {
      for (const c of rows) matches.set(c, "missing-year");
      return;
    }
    const dict = await load<Dictionary>(String(offering));
    validate(dict.schema === 2 && dict.version === data.version && dict.year === offering);
    revisions.set(offering, dict.revisions);
    const index = new Map(dict.ids.map((code, i) => [code, i]));
    const links: (Link | Missing)[] = [];
    for (const [link, runs] of data.blocks) {
      if (typeof link !== "string") {
        if (link.splitWith !== undefined)
          validate(link.slot !== undefined && link.splitWith !== link.slot && def.compulsory[link.splitWith]);
        if (link.alternativeSlots) validate(link.slot !== undefined && link.alternativeSlots.every(i => def.compulsory[i]));
        if (link.courseKey) validate(def.studentCourseOptions?.some(option => option.key === link.courseKey));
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
    // 国際総合履修ガイド 2023–25 p.24 / 2026 p.23。特例の許可は成績から分からない。
    const theses = new Set<number>();
    const independentPapers = new Set<number>();
    for (const c of rows) {
      const code = c.id.trim();
      const pos = index.get(code);
      const link = !code ? "invalid" : pos === undefined ? "missing-code" : links[pos] ?? "unrelated";
      const section = dict.sectionsByCode?.[code];
      if (typeof link !== "string" && section) sections.set(c, section);
      if (typeof link !== "string" && pos !== undefined && dict.credits[pos] !== c.unit) {
        issues.add(`${offering}年度 ${code} の単位数がKdBと一致しません（成績 ${c.unit}、KdB ${dict.credits[pos] ?? "不明"}）。`);
        if (link.slot !== undefined) reviewIds.add("compulsory-" + link.slot);
        for (const slot of link.replace ?? link.alternativeSlots ?? []) reviewIds.add("compulsory-" + slot);
        for (const choice of link.choices) reviewIds.add("select-" + choice.index);
      }
      if (dep.key === "international" && typeof link !== "string") {
        if (link.label === "卒業論文" && link.slot !== undefined) theses.add(link.slot);
        // member 2 は生成時に確定した独立論文。CSVの名称や接頭辞を使わない。
        if (link.slot === undefined && link.member === 2) for (const choice of link.choices) independentPapers.add(choice.index);
      }
      matches.set(c, link);
    }
    if (theses.size && independentPapers.size) {
      for (const slot of theses) reviewIds.add("compulsory-" + slot);
      for (const index of independentPapers) reviewIds.add("select-" + index);
      issues.add(`${offering}年度の独立論文と卒業論文の同年度履修について、特例の適用を確認してください。`);
    }
  }));
  return {
    matches: new Map(courses.map(c => [c, matches.get(c) ?? "invalid"] as const)),
    sections,
    revisions,
    auditStatus: route.auditStatus,
    issues: [...issues].sort(),
    review: route.review || route.auditStatus !== "approved" || issues.size > 0,
    reviewRequirementIds: [...reviewIds].sort(),
    minimumCourses: route.minimumCourses,
    conditionalRequired: route.conditionalRequired,
  };
}
