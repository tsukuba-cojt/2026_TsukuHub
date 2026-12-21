import { GraduationCatalogError, verifyAsset } from "./verifyAsset";
export { GraduationCatalogError } from "./verifyAsset";
import type { Course } from "./types";

type GraduationCrossListingFile = {
  schema_version: "graduation-cross-listings-1.0.0";
  university: string;
  academic_year: number;
  groups: string[][];
  instruction_method_policy?: "biology-name-and-method-v1";
  instruction_methods?: Record<string, Course["catalogInstructionMethod"] | null>;
  bioresources_method_policy?: "bioresources-name-and-method-v1";
  bioresources_core_courses?: string[];
};

export type GraduationCatalogVerification = {
  source: "transcript_academic_year";
  verifiedAcademicYears: number[];
  unsupportedAcademicYears: number[];
};

const SUPPORTED_ACADEMIC_YEARS = new Set([2022, 2023, 2024, 2025, 2026]);
type CatalogIndex = {
  groups: Map<string, readonly string[]>;
  instructionMethods: Map<string, NonNullable<Course["catalogInstructionMethod"]>>;
  bioresourcesCore: Set<string>;
};
const crossListingIndexCache = new Map<string, Promise<CatalogIndex>>();

const loadCrossListingIndex = (
  universitySlug: string,
  academicYear: number,
) => {
  const key = `${universitySlug}:${academicYear}`;
  const cached = crossListingIndexCache.get(key);
  if (cached) return cached;

  const request = fetch(
    `/data/graduation/${universitySlug}-${academicYear}-cross-listings.json`,
  )
    .then(async (response) => {
      if (!response.ok) {
        throw new GraduationCatalogError(
          `${academicYear}年度の卒業要件用授業データを取得できませんでした。`,
        );
      }
      const payload = (await response.json()) as GraduationCrossListingFile;
      if (
        payload.schema_version !== "graduation-cross-listings-1.0.0" ||
        payload.academic_year !== academicYear ||
        payload.university !== universitySlug
      ) {
        throw new GraduationCatalogError(
          `${academicYear}年度の卒業要件用授業データの形式が一致しません。`,
        );
      }
      if (universitySlug === "tsukuba") await verifyAsset(`tsukuba-${academicYear}-cross-listings`, payload);
      const index = new Map<string, readonly string[]>();
      for (const group of payload.groups) {
        for (const courseCode of group) index.set(courseCode, group);
      }
      const instructionMethods: CatalogIndex["instructionMethods"] = new Map();
      if (payload.instruction_method_policy === "biology-name-and-method-v1") {
        for (const [code, method] of Object.entries(payload.instruction_methods ?? {})) {
          if (!/^EB(?:1[5-9]|[2-9])/.test(code) && payload.bioresources_method_policy !== "bioresources-name-and-method-v1") continue;
          if (method === "experiment" || method === "practicum" || method === "other" ||
            (payload.bioresources_method_policy === "bioresources-name-and-method-v1" && (method === "lecture" || method === "seminar"))) {
            instructionMethods.set(code, method);
          }
        }
      }
      const bioresourcesCore = new Set(payload.bioresources_method_policy === "bioresources-name-and-method-v1"
        ? (payload.bioresources_core_courses ?? []).filter((code) => /^EC2/.test(code)) : []);
      return { groups: index, instructionMethods, bioresourcesCore };
    })
    .catch((error) => {
      crossListingIndexCache.delete(key);
      throw error;
    });
  crossListingIndexCache.set(key, request);
  return request;
};

/**
 * 成績はブラウザ外へ送らず、年度別の静的JSONをローカル照合して同一授業番号を補う。
 * 対応範囲外の年度は従来どおり成績CSVの情報だけで判定する。
 */
export const attachCatalogEquivalencies = async (
  courses: readonly Course[],
  universitySlug: string,
): Promise<{
  courses: Course[];
  verification: GraduationCatalogVerification;
}> => {
  const transcriptAcademicYears = [
    ...new Set(courses.map((course) => course.year)),
  ].sort((left, right) => left - right);
  const academicYears = transcriptAcademicYears.filter((year) =>
    SUPPORTED_ACADEMIC_YEARS.has(year),
  );
  const unsupportedAcademicYears = transcriptAcademicYears.filter(
    (year) => !SUPPORTED_ACADEMIC_YEARS.has(year),
  );
  const indexes = new Map(
    await Promise.all(
      academicYears.map(async (year) => [
        year,
        await loadCrossListingIndex(universitySlug, year),
      ] as const),
    ),
  );

  return {
    courses: courses.map((course) => {
      const courseCode = course.id.trim();
      const index = indexes.get(course.year);
      const group = index?.groups.get(courseCode);
      // 再照合時に旧年度や別カタログ由来の属性を持ち越さない。
      const prepared = { ...course };
      delete prepared.equivalentCourseIds;
      delete prepared.catalogInstructionMethod;
      delete prepared.catalogBioresourcesCore;
      if (group) prepared.equivalentCourseIds = group.filter(
          (equivalentCourseCode) => equivalentCourseCode !== courseCode,
        );
      const instructionMethod = index?.instructionMethods.get(courseCode);
      if (instructionMethod) prepared.catalogInstructionMethod = instructionMethod;
      if (index?.bioresourcesCore.has(courseCode)) prepared.catalogBioresourcesCore = true;
      return prepared;
    }),
    verification: {
      source: "transcript_academic_year",
      verifiedAcademicYears: academicYears,
      unsupportedAcademicYears,
    },
  };
};
