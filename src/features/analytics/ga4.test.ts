import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("GA4", () => {
  it("loads once, disables automatic pageviews, and sends only fixed page metadata", async () => {
    vi.stubEnv("VITE_GA4_MEASUREMENT_ID", "G-TESTID");
    const fakeWindow: { location: { origin: string; href: string }; dataLayer?: unknown[] } = {
      location: { origin: "https://example.test", href: "https://example.test/tsukuba/class/private-id?email=person@example.test" },
    };
    const append = vi.fn();
    vi.stubGlobal("window", fakeWindow);
    vi.stubGlobal("document", { createElement: () => ({}), head: { append }, title: "Private name" });
    const { sendGaEvent, setGaPage } = await import("./ga4");
    sendGaEvent("page_view", "class_detail");
    setGaPage("class_search");
    sendGaEvent("page_view", "class_search");
    sendGaEvent("class_search_used", "class_search");
    expect(append).toHaveBeenCalledTimes(1);
    const commands = fakeWindow.dataLayer?.map((entry) => Array.from(entry as ArrayLike<unknown>)) ?? [];
    expect(commands.find((row) => row[0] === "config")?.[2]).toMatchObject({ send_page_view: false, allow_google_signals: false });
    expect(commands.filter((row) => row[0] === "event" && row[1] === "page_view")).toHaveLength(2);
    const payload = JSON.stringify(commands);
    expect(payload).toContain("/campus/class_detail");
    expect(payload).not.toMatch(/private-id|person@example.test|Private name|user_id/);
  });
});
