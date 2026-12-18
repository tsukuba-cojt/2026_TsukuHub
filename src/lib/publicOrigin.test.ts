import { afterEach, expect, it, vi } from "vitest";
import { Capacitor } from "@capacitor/core";
import { publicOrigin } from "./publicOrigin";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps the current Web origin, including a development port", () => {
  vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(false);
  vi.stubGlobal("window", { location: { origin: "http://localhost:5173" } });
  expect(publicOrigin()).toBe("http://localhost:5173");
});

it("uses a public HTTPS origin for email links on iOS", () => {
  vi.spyOn(Capacitor, "isNativePlatform").mockReturnValue(true);
  vi.stubGlobal("window", { location: { origin: "capacitor://localhost" } });
  expect(publicOrigin()).toBe("https://tsukuhub.com");
});
