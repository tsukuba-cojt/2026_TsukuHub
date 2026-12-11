import { describe, expect, it } from "vitest";
import { generateCircleDeleteSql, generateCircleImportSql, validateCircleResearch } from "./generate-circle-import-sql.mjs";

const fixture = () => ({
  schema_version: 2,
  university_slug: "tsukuba",
  circles: [{
    research_key: "tsukuba-test-001",
    name: "サンプルサークル",
    aliases: [],
    category: null,
    organization_type: null,
    organization_type_original: null,
    activity_status: "unknown",
    last_activity_on: null,
    tsukuba_relationship: "筑波大学の学生団体",
    description: null,
    members_count: null,
    activity_days: null,
    activity_time: null,
    activity_place: null,
    fee_description: null,
    atmosphere_description: null,
    additional_info: null,
    tags: { feature: ["初心者歓迎"], atmosphere: [] },
    links: [{ label: "公式サイト", url: "https://example.com/" }],
    grade_members: [], affiliation_ratios: [], notices: [],
    sources: [{ url: "https://example.com/", checked_on: "2026-12-04", information_year: 2026, supports: ["name"] }],
    review_notes: [] as string[],
  }],
});

describe("circle test-data deletion SQL generation", () => {
  it("generates a preview without DELETE statements or a commit", () => {
    const sql = generateCircleDeleteSql(fixture(), { previewOnly: true });
    expect(sql).not.toMatch(/\bdelete from\b/i);
    expect(sql).not.toMatch(/^commit;/m);
    expect(sql).toContain("rollback;");
    expect(sql).toContain("as deletable_circles");
  });

  it("matches unchanged ownerless imports and protects other FK references", () => {
    const sql = generateCircleDeleteSql(fixture());
    expect(sql).toContain("where slug = payload->>'university_slug'");
    expect(sql).toContain("item->>'research_key' = c.research_key");
    expect(sql).toContain("c.version = 1 + jsonb_array_length");
    expect(sql).toContain("count(*) from public.circle_editors e where e.circle_id = c.id) = 0");
    expect(sql).not.toContain("circle_initial_research");
    expect(sql).toContain("to_jsonb(c) @> jsonb_build_object");
    expect(sql).toContain("item->'tags'->'feature'");
    expect(sql).toContain("= item->'links'");
    expect(sql).toContain("pg_catalog.pg_constraint");
    expect(sql).toContain("has_related_data:");
    for (const statement of sql.matchAll(/delete from public\.[\s\S]*?returning/g)) {
      expect(statement[0]).toContain("target.eligible");
    }
    expect([...sql.matchAll(/delete from public\./g)]).toHaveLength(1);
    expect(sql).toMatch(/commit;\s*$/);
    expect(sql).not.toMatch(/\btruncate\s+(table|public\.)|delete from auth\.|delete from public\.circle_editors/i);
  });

  it("does not allow source text to terminate either deletion DO delimiter", () => {
    const file = fixture();
    file.circles[0].review_notes = ["$circle_delete_check$; O'Brien; $$"];
    const sql = generateCircleDeleteSql(file);
    expect(sql).toContain("do $circle_delete_check_$");
    expect(sql).toContain("end;\n$circle_delete_check_$;");
    const match = sql.match(/payload jsonb := (\$circle_delete_data_[a-z0-9_]+\$)([\s\S]*?)\1::jsonb;/);
    expect(match).not.toBeNull();
    expect(JSON.parse(match![2])).toEqual(file);
  });
});

function readEmbeddedData(sql: string) {
  const match = sql.match(/payload jsonb := (\$circle_data_[a-z0-9_]+\$)([\s\S]*?)\1::jsonb;/);
  expect(match).not.toBeNull();
  return JSON.parse(match![2]);
}

describe("circle INSERT SQL generation", () => {
  it("keeps unknown values distinct from zero and preserves internal source data", () => {
    const file = fixture();
    expect(readEmbeddedData(generateCircleImportSql(file))).toEqual(file);
    const zero = structuredClone(file);
    Object.assign(zero.circles[0], { members_count: 0 });
    expect(readEmbeddedData(generateCircleImportSql(zero)).circles[0].members_count).toBe(0);
  });

  it("keeps quotes and SQL-looking external text inside the JSON literal", () => {
    const file = fixture();
    file.circles[0].review_notes = ["O'Brien; $circle_import$; $$; DROP TABLE circles; --"];
    const sql = generateCircleImportSql(file);
    expect(sql).toContain("do $circle_import_$");
    expect(sql).toContain("end;\n$circle_import_$;");
    expect(readEmbeddedData(sql)).toEqual(file);
  });

  it("checks the documented schema and skips all children for existing research keys", () => {
    const sql = generateCircleImportSql(fixture());
    expect(sql.indexOf("if missing_columns is not null")).toBeLessThan(sql.indexOf("insert into public.circles"));
    expect(sql).toMatch(/research_key = item->>'research_key'[\s\S]*?continue;/);
    expect(sql).toContain("lock table public.circles in share row exclusive mode");
    expect(sql).not.toMatch(/create (?:temporary )?table|alter table|create policy|grant |insert into auth\./i);
    expect(sql).not.toContain("circle_import_summary");
    expect(sql).not.toContain("circle_account_provisions");
    expect(sql).not.toContain("insert into public.circle_editors");
    expect(sql).toContain("20261211100000_circle_owner_optional.sql");
    expect(sql).not.toContain("circle_initial_research");
    expect(sql).toContain("else 'draft' end");
    expect(sql).toContain("then 'archived'");
  });

  it("rejects duplicate identities and unsupported child data instead of dropping information", () => {
    const file = fixture();
    file.circles.push(structuredClone(file.circles[0]));
    expect(() => validateCircleResearch(file)).toThrow("research_key");
    const grades = fixture();
    Object.assign(grades.circles[0], { grade_members: [{ program: "undergraduate", grade: 1, count: 2 }] });
    expect(() => validateCircleResearch(grades)).toThrow("grade_members");
  });

  it("rejects invalid enums, counts, dates, links and excessive text before producing SQL", () => {
    for (const patch of [
      { category: "arts" }, { members_count: -1 }, { members_count: 2147483648 },
      { last_activity_on: "2026-02-30" }, { activity_place: "あ".repeat(51) },
      { links: [{ label: "公式サイト", url: "javascript:alert(1)" }] },
    ]) {
      const file = fixture();
      Object.assign(file.circles[0], patch);
      expect(() => generateCircleImportSql(file)).toThrow();
    }
  });
});
