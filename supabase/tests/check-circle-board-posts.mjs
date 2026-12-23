// Run against an installed PGlite package without connecting to Supabase.
//   node supabase/tests/check-circle-board-posts.mjs <path to node_modules/@electric-sql/pglite>
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const directory = process.argv[2];
if (!directory) throw new Error("Provide the installed @electric-sql/pglite directory.");
const { PGlite } = await import(pathToFileURL(resolve(directory, "dist/index.js")).href);
const { pgcrypto } = await import(pathToFileURL(resolve(directory, "dist/contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });
const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const migration = (name) => readFile(new URL(`../migrations/${name}.sql`, import.meta.url), "utf8");
const row = async (query, params = []) => (await db.query(query, params)).rows[0];
const createPost = (token, post, university = "tsukuba") => row(
  "select public.create_circle_board_post($1, $2, $3::jsonb) as id", [token, university, JSON.stringify(post)],
);
const validPost = {
  category: "live", title: "冬季公演",
  schedules: [{ date: "2026-12-20" }, { date: "2026-12-19", startTime: "18:00", endTime: "20:00" }],
  place: "春日講堂", relatedUrls: ["https://example.com/form"],
};
const asRole = async (role, fn) => {
  await db.exec(`set role ${role}`);
  try { return await fn(); } finally { await db.exec("reset role"); }
};

try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    create schema extensions;
    create extension pgcrypto with schema extensions;
    create table public.universities (id uuid primary key, slug text, status text);
    create table public.circles (id uuid primary key, university_id uuid, research_key text, name text, status text);
    create table public.circle_editors (circle_id uuid, user_id uuid, role text);
    create table public.circle_account_provisions
      (circle_id uuid, university_id uuid, user_id uuid, research_key text, account_name text, email text);
    create table auth.users (id uuid primary key, email text, encrypted_password text,
      email_confirmed_at timestamptz, banned_until timestamptz, raw_app_meta_data jsonb);
    create function public.prepare_circle_account(text,text,text,text) returns boolean language sql as 'select false';
    grant execute on function public.prepare_circle_account(text,text,text,text) to service_role;
    create function public.is_global_admin() returns boolean language sql as 'select false';
    create function public.can_access_university(uuid) returns boolean language sql as 'select true';
    create function public.is_public_circle(uuid) returns boolean language sql security definer as
      'select exists (select 1 from public.circles c where c.id = $1 and c.status = ''published'')';
    create function public.can_read_circle(uuid) returns boolean language sql security definer as
      'select exists (select 1 from public.circles c where c.id = $1)';
    grant execute on function public.is_public_circle(uuid), public.can_read_circle(uuid) to anon, authenticated;
    insert into public.universities values ('${uuid(1)}', 'tsukuba', 'active'), ('${uuid(2)}', 'osaka', 'active');
    insert into public.circles values
      ('${uuid(3)}', '${uuid(1)}', 'tsukuba-01001', '演劇部', 'published'),
      ('${uuid(4)}', '${uuid(1)}', 'tsukuba-01002', '下書きサークル', 'draft');
  `);
  await db.exec(await migration("20261218100000_circle_management_credentials"));
  await db.exec(await migration("20261223100000_circle_board_posts"));

  const issued = await row("select * from public.issue_circle_management_account('tsukuba', 'tsukuba-01001')");
  const token = await asRole("service_role", async () => (await row(
    "select public.sign_in_circle_management('tsukuba', $1, $2) as token", [issued.account_name, issued.initial_password],
  )).token);
  assert.match(token, /^[a-f0-9]{64}$/);

  // 学生アカウント・anon は直接 insert も RPC の実行もできない
  for (const role of ["anon", "authenticated"]) {
    await asRole(role, async () => {
      await assert.rejects(db.query(
        `insert into public.circle_board_posts (circle_id, university_id, organization_name, category, title)
         values ('${uuid(3)}', '${uuid(1)}', 'x', 'event', 'x')`,
      ), /permission denied/);
      await assert.rejects(createPost(token, validPost), /permission denied/);
    });
  }

  // サービスロール経由の投稿：団体名・circle_id はセッションから決まり、クライアントの値は無視される
  const { id } = await asRole("service_role", () =>
    createPost(token, { ...validPost, organizationName: "なりすまし", circleId: uuid(4) }));
  const saved = await row("select * from public.circle_board_posts where id = $1", [id]);
  assert.equal(saved.circle_id, uuid(3));
  assert.equal(saved.university_id, uuid(1));
  assert.equal(saved.organization_name, "演劇部");
  assert.deepEqual(saved.schedules.map((slot) => slot.date), ["2026-12-19", "2026-12-20"]);
  assert.deepEqual(saved.related_urls, ["https://example.com/form"]);

  await asRole("service_role", async () => {
    // 不正・別大学・期限切れのセッション
    await assert.rejects(createPost("0".repeat(64), validPost), (e) => e.code === "28000");
    await assert.rejects(createPost("not-a-token", validPost), (e) => e.code === "28000");
    await assert.rejects(createPost(token, validPost, "osaka"), (e) => e.code === "28000");
    // 不正な入力
    await assert.rejects(createPost(token, { ...validPost, category: "spam" }), (e) => e.code === "22023");
    await assert.rejects(createPost(token, { ...validPost, relatedUrls: ["javascript:alert(1)"] }), (e) => e.code === "22023");
    await assert.rejects(createPost(token, { ...validPost, schedules: [] }), (e) => e.code === "22023");
    await assert.rejects(createPost(token, { ...validPost, schedules: [{ date: "2026-12-19", startTime: "20:00", endTime: "18:00" }] }),
      (e) => e.code === "22023");
    // お知らせは日時・場所なしで投稿できる
    const notice = await createPost(token, { category: "notice", title: "お知らせ" });
    assert.ok(notice.id);
  });

  // 読み取り：anon は公開サークルの投稿だけ、学生は can_read_circle で読める
  assert.equal((await asRole("anon", () => row("select count(*)::int as n from public.circle_board_posts"))).n, 2);
  assert.equal((await asRole("authenticated", () => row("select count(*)::int as n from public.circle_board_posts"))).n, 2);

  // 上限：直近24時間で20件まで
  await asRole("service_role", async () => {
    for (let i = 0; i < 18; i++) await createPost(token, validPost);
    await assert.rejects(createPost(token, validPost), (e) => e.code === "CB429");
  });
  await db.exec("update public.circle_board_posts set created_at = now() - interval '25 hours'");
  await asRole("service_role", () => createPost(token, validPost));

  // 期限切れのセッション
  await db.exec("update circle_auth.sessions set expires_at = now() - interval '1 second'");
  await asRole("service_role", () => assert.rejects(createPost(token, validPost), (e) => e.code === "28000"));

  console.log("Circle board posts passed: insert permissions, session checks, server-side organization, validation, read policies and rate limit.");
} finally {
  await db.close();
}
