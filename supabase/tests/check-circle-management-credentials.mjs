// Run against an installed PGlite package without connecting to Supabase.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

const directory = process.argv[2];
if (!directory) throw new Error("Provide the installed @electric-sql/pglite directory.");
const { PGlite } = await import(pathToFileURL(resolve(directory, "dist/index.js")).href);
const { pgcrypto } = await import(pathToFileURL(resolve(directory, "dist/contrib/pgcrypto.js")).href);
const db = new PGlite({ extensions: { pgcrypto } });
const oldPassword = "old-test-password";
const uuid = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const result = async (query, params = []) => (await db.query(query, params)).rows[0];
const login = async (name, password, university = "tsukuba") => (await result(
  "select public.sign_in_circle_management($1, $2, $3) as token",
  [university, name, password],
)).token;
const session = async (token, university = "tsukuba") => (await result(
  "select public.read_circle_management_session($1, $2) as session", [token, university],
)).session;
const issue = (key, reset = false) => result(
  "select * from public.issue_circle_management_account('tsukuba', $1, $2)", [key, reset],
);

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
    insert into public.universities values ('${uuid(1)}', 'tsukuba', 'active');
    insert into public.circles values
      ('${uuid(2)}', '${uuid(1)}', '01001', 'Legacy club', 'published'),
      ('${uuid(3)}', '${uuid(1)}', 'tsukuba-01002', 'New club', 'draft');
    insert into public.circle_editors values ('${uuid(2)}', '${uuid(4)}', 'owner');
    insert into public.circle_account_provisions values
      ('${uuid(2)}', '${uuid(1)}', '${uuid(4)}', '01001', 'tsukuba-01001', 'tsukuba-01001@circle.tsukuhub.com');
  `);
  await db.query(`
    insert into auth.users values ($1, 'tsukuba-01001@circle.tsukuhub.com',
      extensions.crypt($2, extensions.gen_salt('bf', 10)), now(), null,
      '{"account_type":"circle","circle_account_key":"01001"}')
  `, [uuid(4), oldPassword]);
  await db.exec(await readFile(new URL("../migrations/20261218100000_circle_management_credentials.sql", import.meta.url), "utf8"));

  for (const role of ["anon", "authenticated", "service_role"]) {
    await db.exec(`set role ${role}`);
    await assert.rejects(db.query("select * from circle_auth.accounts"), /permission denied/);
    await assert.rejects(issue("tsukuba-01002"), /permission denied/);
    if (role !== "service_role") await assert.rejects(login("tsukuba-01001", oldPassword), /permission denied/);
    await db.exec("reset role");
  }

  const issued = await issue("tsukuba-01002");
  assert.equal(issued.account_name, "tsukuba-01002");
  assert.match(issued.initial_password, /^[a-f0-9]{48}!Aa1$/);
  await db.exec(await readFile(new URL("../migrations/20261218110000_circle_management_short_passwords.sql", import.meta.url), "utf8"));
  const shortPassword = /^[2-9a-km-np-z]{12}$/;
  await db.exec("set role service_role");
  await assert.rejects(issue("tsukuba-01002", true), /permission denied/);
  await db.exec("reset role");
  await assert.rejects(issue("tsukuba-01002"), /circle_account_already_exists/);

  await db.exec("set role service_role");
  const legacyToken = await login("tsukuba-01001", oldPassword);
  assert.match(legacyToken, /^[a-f0-9]{64}$/);
  assert.equal(await login(issued.account_name, issued.initial_password, "osaka"), null);
  for (let attempt = 0; attempt < 5; attempt++) assert.equal(await login(issued.account_name, "wrong"), null);
  assert.equal(await login(issued.account_name, issued.initial_password), null);
  await db.exec("reset role");
  await db.exec("update circle_auth.accounts set retry_after = now() - interval '1 second'");
  await db.exec("set role service_role");
  const token = await login(" TSUKUBA-01002 ", issued.initial_password);
  assert.deepEqual(await session(token), { circles: [{ id: uuid(3), name: "New club", role: "owner", status: "draft" }] });
  assert.deepEqual(await session(token, "osaka"), { circles: [] });
  await db.query("select public.end_circle_management_session($1)", [token]);
  assert.equal(await session(token), null);
  await db.exec("reset role");

  const reset = await issue("01001", true);
  assert.equal(reset.account_name, "tsukuba-01001");
  assert.match(reset.initial_password, shortPassword);
  assert.equal(await session(legacyToken), null);
  assert.equal(await login(reset.account_name, oldPassword), null);
  const resetToken = await login(reset.account_name, reset.initial_password);
  assert.match(resetToken, /^[a-f0-9]{64}$/);
  await db.exec("update circle_auth.sessions set expires_at = now() - interval '1 second'");
  assert.equal(await session(resetToken), null);

  await db.exec(`
    insert into public.universities values ('${uuid(5)}', 'osaka', 'active');
    insert into public.circles values
      ('${uuid(6)}', '${uuid(1)}', 'tsukuba-01003', 'Unissued club', 'published'),
      ('${uuid(7)}', '${uuid(1)}', null, 'Missing research key', 'draft'),
      ('${uuid(8)}', '${uuid(5)}', 'osaka-01001', 'Other university club', 'published'),
      ('${uuid(9)}', '${uuid(1)}', 'tsukuba-01004', 'Second unissued club', 'archived');
  `);
  const readImport = (name) => readFile(new URL(`../imports/${name}.sql`, import.meta.url), "utf8");
  const preview = await readImport("preview_circle_management_accounts");
  const bulkIssue = await readImport("issue_circle_management_accounts");
  const previewRows = (await db.query(preview)).rows;
  assert.equal(previewRows.length, 5);
  assert.ok(previewRows.every((circle) => circle.university_slug === "tsukuba"));
  assert.equal(previewRows.filter((circle) => circle.account_status === "発行対象").length, 2);
  const bulkIssued = (await db.query(bulkIssue)).rows;
  assert.deepEqual(bulkIssued.map((circle) => circle.account_name), ["tsukuba-01003", "tsukuba-01004"]);
  for (const circle of bulkIssued) {
    assert.match(circle.initial_password, shortPassword);
    assert.match(await login(circle.account_name, circle.initial_password), /^[a-f0-9]{64}$/);
  }
  assert.deepEqual((await db.query(bulkIssue)).rows, []);
  assert.equal((await result("select count(*)::int as count from circle_auth.accounts where circle_id = $1", [uuid(8)])).count, 0);
  assert.match(await login(reset.account_name, reset.initial_password), /^[a-f0-9]{64}$/);
  console.log("Circle credentials passed: migration, access controls, lockout, expiry, password reset and batch issuance.");
} finally {
  await db.close();
}
