import hashes from "./data/annualAssetHashes.json";
export class GraduationCatalogError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "GraduationCatalogError";
  }
}

/** The application bundle pins each JSON payload independently of HTTP caching. */
export async function verifyAsset(name: string, payload: unknown) {
  if (!globalThis.crypto?.subtle)
    throw new GraduationCatalogError("対応表を検証できません。HTTPSでページを開いてください。");
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const actual = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
  if (actual !== (hashes as Record<string, string>)[name])
    throw new GraduationCatalogError("卒業要件の対応表と授業データの版が一致しません。ページを再読み込みしてください。");
}
