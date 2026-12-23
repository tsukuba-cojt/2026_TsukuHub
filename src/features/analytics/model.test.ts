import { describe, expect, it } from "vitest";
import { classifyPage, countPresence, createNavigationDeduplicator } from "./model";

describe("analytics page classification", () => {
  it("uses a fixed label for dynamic routes and strips query and fragment", () => {
    expect(classifyPage("/tsukuba/class/1234567?email=person@example.test#student-number", "tsukuba")).toBe("class_detail");
    expect(classifyPage("/tsukuba/life/sharing/private-id", "tsukuba")).toBe("sharing_detail");
    expect(classifyPage("/tsukuba/class/guides/any-value", "tsukuba")).toBe("class_guides");
    expect(classifyPage("/tsukuba/?" + "token=secret", "tsukuba")).toBe("home");
  });

  it("excludes account callbacks and admin, and safely labels unknown routes", () => {
    expect(classifyPage("/tsukuba/auth/confirm?token=secret", "tsukuba")).toBeNull();
    expect(classifyPage("/admin/analytics", "tsukuba")).toBeNull();
    expect(classifyPage("/tsukuba/unknown/private-id?email=a@example.test", "tsukuba")).toBe("other");
    expect(classifyPage("/tsukuba/circles/private-id/edit", "tsukuba")).toBe("circle_edit");
    expect(classifyPage("/osaka/class", "tsukuba")).toBeNull();
    expect(classifyPage("/tsukuba/constructor", "tsukuba")).toBe("other");
  });

  it("counts one foreground view per pathname while allowing real navigation back", () => {
    const visit = createNavigationDeduplicator();
    expect(visit("/tsukuba/class", "class_search", false)).toBeNull();
    expect(visit("/tsukuba/class", "class_search", true)).toBe("class_search");
    expect(visit("/tsukuba/class", "class_search", true)).toBeNull();
    expect(visit("/tsukuba/class/", "class_search", true)).toBeNull();
    expect(visit("/tsukuba/class", "class_search", false)).toBeNull();
    expect(visit("/tsukuba/class", "class_search", true)).toBeNull();
    expect(visit("/tsukuba/class/A", "class_detail", true)).toBe("class_detail");
    expect(visit("/tsukuba/class/B", "class_detail", true)).toBe("class_detail");
    expect(visit("/tsukuba/class", "class_search", true)).toBe("class_search");
  });
});

describe("Presence aggregation", () => {
  const a = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const b = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const c = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
  const now = 1_000_000;

  it("counts one browser using the latest activated visible page, not the heartbeat", () => {
    expect(countPresence({
      [a]: [
        { page: "home", active_at: now - 300, seen_at: now },
        { page: "class_search", active_at: now - 200, seen_at: now - 100 },
      ],
      [b]: [{ page: "class_search", active_at: now - 1000, seen_at: now - 200 }],
      [c]: [{ page: "home", active_at: 0, seen_at: now - 76_000 }],
      invalid: [{ page: "home", active_at: now, seen_at: now }],
    }, now)).toEqual([{ page: "class_search", count: 2 }]);
  });

  it("drops invalid pages and expired/future presence", () => {
    expect(countPresence({
      [a]: [{ page: "/private?email=anything", active_at: now, seen_at: now }],
      [b]: [{ page: "home", active_at: now + 100_000, seen_at: now + 100_000 }],
      [c]: [{ page: "home", active_at: 0, seen_at: now - 76_000 }],
    }, now)).toEqual([]);
  });
});
