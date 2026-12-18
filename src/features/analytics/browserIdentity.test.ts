import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("anonymous browser identity", () => {
  it("shares an ID and suppresses a duplicate view from a second tab", async () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
    });
    vi.stubGlobal("navigator", { locks: { request: async (_name: string, action: () => unknown) => action() } });
    const now = vi.spyOn(Date, "now").mockReturnValue(100_000);
    const firstTab = await import("./browserIdentity");
    const id = await firstTab.getVisitorId();
    expect(await firstTab.claimPageView("home")).toBe(true);
    vi.resetModules();
    const secondTab = await import("./browserIdentity");
    expect(await secondTab.getVisitorId()).toBe(id);
    expect(await secondTab.claimPageView("home")).toBe(false);
    now.mockReturnValue(100_000 + secondTab.duplicateWindowMs + 1);
    expect(await secondTab.claimPageView("home")).toBe(true);
    expect(await secondTab.claimPageView("home")).toBe(true);
  });
});
