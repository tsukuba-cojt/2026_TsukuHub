import type { GradRequirement } from "./types";

/** 配列順序は対応表の参照先を決める。オブジェクトのキー順序は無視する。 */
export function serializeRequirement(requirement: GradRequirement): string {
  return JSON.stringify(requirement.courses, (_, value: unknown) => {
    if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
    return Object.fromEntries(Object.entries(value).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  });
}
