import { expect, it, vi } from "vitest";
import { CIRCLE_BATCH_SIZE, listCircles, type CircleFilters } from "./circleService";

const request = vi.hoisted(() => vi.fn<typeof fetch>());
vi.mock("../lib/supabase", async () => {
  const { createClient } = await import("@supabase/supabase-js");
  return { supabase: createClient("https://example.com", "test-key", {
    auth: { persistSession: false }, global: { fetch: request },
  }) };
});

it("requests one 60-row batch and applies filters and null-last ordering to the whole result", async () => {
  request.mockImplementation(async () => new Response(JSON.stringify([]), {
    headers: { "Content-Type": "application/json", "Content-Range": "60-119/290" },
  }));
  const filters: CircleFilters = { name: "バレー", activity: "水曜", category: "sports", tags: ["初心者歓迎", "少人数"] };
  const signal = new AbortController().signal;
  const result = await listCircles("university", filters, "members", CIRCLE_BATCH_SIZE, signal);

  expect(request).toHaveBeenCalledTimes(1);
  const [input, init] = request.mock.calls[0];
  const { searchParams } = new URL(String(input));
  expect(searchParams.get("offset")).toBe("60");
  expect(searchParams.get("limit")).toBe("60");
  expect(searchParams.get("order")).toBe("members_count.desc.nullslast,name.asc,id.asc");
  expect(searchParams.get("university_id")).toBe("eq.university");
  expect(searchParams.get("name")).toBe("ilike.%バレー%");
  expect(searchParams.get("category")).toBe("eq.sports");
  expect(searchParams.get("activity_days")).toBe("ilike.%水曜%");
  expect(searchParams.get("select")).toContain("tag_filter_0:circle_tags!inner(),tag_filter_1:circle_tags!inner()");
  expect(searchParams.get("tag_filter_0.name")).toBe("eq.初心者歓迎");
  expect(searchParams.get("tag_filter_1.name")).toBe("eq.少人数");
  expect(new Headers(init?.headers).get("Prefer")).toBe("count=exact");
  expect(result.total).toBe(290);
});
