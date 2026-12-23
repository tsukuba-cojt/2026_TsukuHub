import { uuidPattern, type AnalyticsPage } from "./model";

const visitorKey = "tsukuhub.analytics.visitor.v1";
const tabKey = newId();
let visitor: Promise<string> | undefined;

export function newId(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

async function withBrowserLock<T>(name: string, action: () => T): Promise<T> {
  if (typeof navigator.locks?.request === "function") {
    try { return await navigator.locks.request(name, action); } catch { /* restricted contexts */ }
  }
  return action();
}

export function getVisitorId(): Promise<string> {
  visitor ??= withBrowserLock(visitorKey, () => {
    const generated = newId();
    try {
      const existing = localStorage.getItem(visitorKey);
      if (existing && uuidPattern.test(existing)) return existing;
      localStorage.setItem(visitorKey, generated);
      return localStorage.getItem(visitorKey) ?? generated;
    } catch {
      return generated;
    }
  });
  return visitor;
}

// Suppress simultaneous duplicate views in different tabs only. Intentional navigation
// in the same tab is counted, including returning to a previously visited screen.
export const duplicateWindowMs = 2_000;
export async function claimPageView(page: AnalyticsPage): Promise<boolean> {
  const key = `tsukuhub.analytics.pv.${page}`;
  return withBrowserLock(key, () => {
    try {
      const now = Date.now();
      const raw = localStorage.getItem(key);
      const previous = raw ? JSON.parse(raw) as { tab?: unknown; at?: unknown } : null;
      if (previous && typeof previous.tab === "string" && previous.tab !== tabKey &&
        typeof previous.at === "number" && now >= previous.at && now - previous.at < duplicateWindowMs) return false;
      localStorage.setItem(key, JSON.stringify({ tab: tabKey, at: now }));
    } catch { /* Browser storage disabled: deduplicate within the tab only. */ }
    return true;
  });
}
