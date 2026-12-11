import type { CircleResearchFile } from "../types/circle";

export function validateCircleResearch(file: unknown): CircleResearchFile;
export function generateCircleImportSql(input: unknown): string;
export function generateCircleDeleteSql(input: unknown, options?: { previewOnly?: boolean }): string;
