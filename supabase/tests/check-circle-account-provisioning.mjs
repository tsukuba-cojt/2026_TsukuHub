// Isolated PostgreSQL validation; no Supabase connection and no real Auth users.
// node supabase/tests/check-circle-account-provisioning.mjs <installed-pglite-directory>
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { generateCircleImportSql, generateCircleDeleteSql } from '../../src/script/generate-circle-import-sql.mjs';

if (!process.argv[2]) throw new Error('Provide an installed @electric-sql/pglite directory.');
const { PGlite } = await import(pathToFileURL(join(resolve(process.argv[2]), 'dist/index.js')).href);
const { pgcrypto } = await import(pathToFileURL(join(resolve(process.argv[2]), 'dist/contrib/pgcrypto.js')).href);
const db = new PGlite({ extensions: { pgcrypto } });
let checks = 0;
const check = (condition, message) => { assert.ok(condition, message); checks++; };
const row = async (sql, args = []) => (await db.query(sql, args)).rows[0];
const transaction = async action => {
  await db.exec('begin');
  try { const result = await action(); await db.exec('commit'); return result; }
  catch (error) { await db.exec('rollback'); throw error; }
};
const expectError = async (action, pattern) => {
  await assert.rejects(() => transaction(action), pattern); checks++;
};
try {
  await db.exec(`
    create role anon; create role authenticated; create role service_role bypassrls;
    create role supabase_auth_admin;
    create schema auth; create schema storage;
    grant usage on schema public, auth, storage to authenticated, anon, service_role, supabase_auth_admin;
    create table auth.users(id uuid primary key default gen_random_uuid(), email text unique,
      raw_user_meta_data jsonb default '{}', raw_app_meta_data jsonb default '{}');
    create table public.universities(id uuid primary key, slug text unique, status text, signup_enabled boolean);
    insert into public.universities values
      ('00000000-0000-4000-8000-000000000001', 'tsukuba', 'active', true);
    create table public.profiles(id uuid primary key references auth.users(id), name text, grade integer,
      major text, category text, university_id uuid references public.universities(id), role text default 'student');
    create table public.platform_admin_allowlist(email text primary key, enabled boolean);
    insert into public.platform_admin_allowlist values ('admin@u.tsukuba.ac.jp', true);
    create table public.university_email_domains(university_id uuid, domain text, enabled boolean);
    insert into public.university_email_domains values
      ('00000000-0000-4000-8000-000000000001', 'u.tsukuba.ac.jp', true);
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create function public.set_updated_at() returns trigger language plpgsql as $$
      begin new.updated_at := now(); return new; end;
    $$;
    create table storage.buckets(id text primary key, name text, public boolean,
      file_size_limit bigint, allowed_mime_types text[]);
    create table storage.objects(id uuid, bucket_id text, name text);
    alter table storage.objects enable row level security;
    create function storage.foldername(name text) returns text[] language sql as $$
      select string_to_array(name, '/');
    $$;
  `);
  const foundation = await readFile(new URL('../migrations/20260813130000_multi_university.sql', import.meta.url), 'utf8');
  await db.exec(foundation.slice(foundation.indexOf('create or replace function public.current_user_university_id()'),
    foundation.indexOf('-- University ownership')));
  await db.exec(`create table public.cafeteria_staff_access(university_id uuid, email text);
    insert into public.cafeteria_staff_access values
      ('00000000-0000-4000-8000-000000000001','suzuya@cafeteria.tsukuhub.com');`);
  const cafeteria = await readFile(new URL('../migrations/20261124090000_cafeteria_menu_staff.sql', import.meta.url), 'utf8');
  await db.exec(cafeteria.slice(cafeteria.indexOf('-- Keep the existing student signup checks'),
    cafeteria.indexOf('insert into public.cafeteria_locations')));
  await db.exec(await readFile(new URL('../migrations/20260815220000_fix_auth_profile_trigger.sql', import.meta.url), 'utf8'));
  for (const name of ['20261124092000_circle_management.sql', '20261124093000_circle_editor_persistence.sql']) {
    await db.exec(await readFile(new URL(`../migrations/${name}`, import.meta.url), 'utf8'));
  }
  const admin = (await row(`insert into auth.users(email,raw_user_meta_data)
    values ('admin@u.tsukuba.ac.jp','{"university_slug":"tsukuba","name":"Admin"}') returning id`)).id;
  const existing = await transaction(async () => {
    const c = await row(`insert into public.circles(university_id,name,category,description,members_count)
      values ('00000000-0000-4000-8000-000000000001','Existing','culture','Existing content',0) returning id`);
    await db.query(`insert into public.circle_editors values ($1,$2,'owner',now())`, [c.id, admin]);
    return c.id;
  });
  const before = await row('select to_jsonb(c) as data from public.circles c where id=$1', [existing]);
  await db.exec(await readFile(new URL('../migrations/20261209100000_circle_account_provisioning.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261211100000_circle_owner_optional.sql', import.meta.url), 'utf8'));
  await db.exec(await readFile(new URL('../migrations/20261216130000_public_circle_read_access.sql', import.meta.url), 'utf8'));
  const after = await row('select to_jsonb(c) as data from public.circles c where id=$1', [existing]);
  for (const [key, value] of Object.entries(before.data)) assert.deepEqual(after.data[key], value);
  check((await row('select count(*)::int n from auth.users')).n === 1, 'Migration must not issue accounts');
  check((await row('select count(*)::int n from public.circle_account_provisions')).n === 0, 'No reservations created by migration');
  check((await row('select user_id from public.circle_editors where circle_id=$1', [existing])).user_id === admin,
    'Migration preserves the existing owner');

  const createViaEditor = async (actor, payload) => {
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [actor]);
    await db.exec('set local role authenticated');
    return row(`select public.save_circle_editor_content(null,null,
      '00000000-0000-4000-8000-000000000001', $1::jsonb, '[]','[]','[]','[]','[]') as id`,
      [JSON.stringify(payload)]);
  };
  const withoutAccount = { research_key: 'without-account', name: 'Without account' };
  const createdWithoutAccount = await transaction(() => createViaEditor(admin, withoutAccount));
  check((await row('select count(*)::int n from public.circle_editors where circle_id=$1', [createdWithoutAccount.id])).n === 0,
    'Admin can create a circle through the editor RPC without a dedicated account');
  await expectError(() => db.query(`delete from public.circle_grade_members
    where circle_id=$1 and program='undergraduate' and grade=1`, [createdWithoutAccount.id]),
  /circle_requires_ten_grade_rows/);

  const reserve = () => row(`select public.prepare_circle_account('tsukuba','test-circle',
    'test-circle','Test Circle') as data`);
  const provision = (await reserve()).data;
  check((await reserve()).data.id === provision.id, 'Reservation retry is idempotent');
  await expectError(() => db.exec(`set local role authenticated;
    select public.prepare_circle_account('tsukuba','spoof','spoof@clubs.example.test','Spoof')`), /permission denied/);
  await expectError(() => db.exec(`insert into auth.users(email,raw_user_meta_data)
    values ('spoof@clubs.example.test','{"university_slug":"tsukuba","account_type":"circle","circle_account_key":"test-circle"}')`), /email_domain_not_allowed/);
  await expectError(() => db.exec(`insert into auth.users(email,raw_user_meta_data)
    values ('test-circle@circle.tsukuhub.com','{"university_slug":"tsukuba","account_type":"circle","circle_account_key":"test-circle"}')`), /email_domain_not_allowed/);
  const student = await row(`insert into auth.users(email,raw_user_meta_data)
    values ('student@u.tsukuba.ac.jp','{"university_slug":"tsukuba"}') returning id`);
  await expectError(() => createViaEditor(student.id, { name: 'Unauthorized' }), /circle_creation_requires_global_admin/);
  check(Boolean((await row(`insert into auth.users(email,raw_user_meta_data)
    values ('suzuya@cafeteria.tsukuhub.com','{"university_slug":"tsukuba"}') returning id`)).id), 'Cafeteria staff signup unchanged');

  const hookPayload = { user: { email: 'test-circle@circle.tsukuhub.com',
    user_metadata: { university_slug: 'tsukuba' },
    app_metadata: { account_type: 'circle', circle_account_key: 'test-circle' } } };
  const hook = await transaction(async () => {
    await db.exec('set local role supabase_auth_admin');
    return row('select public.hook_restrict_signup_by_university($1::jsonb) as data', [JSON.stringify(hookPayload)]);
  });
  check(!hook.data.error, 'Reserved account passes actual hook as supabase_auth_admin');
  const dedicated = (await row(`insert into auth.users(email,raw_user_meta_data,raw_app_meta_data)
    values ($1,$2,$3) returning id`, [hookPayload.user.email, JSON.stringify(hookPayload.user.user_metadata),
      JSON.stringify(hookPayload.user.app_metadata)])).id;
  const linked = await row('select user_id from public.circle_account_provisions where id=$1', [provision.id]);
  check(linked.user_id === dedicated, 'Auth trigger links prepared account');
  check((await row('select role from public.profiles where id=$1', [dedicated])).role === 'student', 'No global admin privilege');
  const ownerless = await row(`insert into public.circles(university_id,name)
    values ('00000000-0000-4000-8000-000000000001','No owner') returning id`);
  check((await row('select count(*)::int n from public.circle_editors where circle_id=$1', [ownerless.id])).n === 0,
    'A circle can exist without an owner');

  const created = await transaction(() => createViaEditor(admin,
    { research_key: 'test-circle', name: 'Test Circle', activity_status: 'unknown' }));
  const data = await row('select * from public.circles where id=$1', [created.id]);
  check(data.members_count === null && data.category === null && data.description === null && data.organization_type === null,
    'Unknown fields remain NULL');
  check((await row('select user_id from public.circle_editors where circle_id=$1', [created.id])).user_id === dedicated,
    'Provisioned account can still be linked as owner');
  check((await row('select count(*)::int n from public.circle_grade_members where circle_id=$1 and count is null', [created.id])).n === 10,
    'Unknown grades remain NULL while ten-row invariant is preserved');
  const published = await row(`insert into public.circles(university_id,name,status)
    values ('00000000-0000-4000-8000-000000000001','Public circle','published') returning id`);
  await transaction(async () => {
    await db.exec('set local role anon');
    const circles = await db.query('select id, name from public.circles');
    assert.deepEqual(circles.rows.map(({ id }) => id), [published.id]);
    const grades = await db.query('select circle_id, grade from public.circle_grade_members');
    check(grades.rows.length === 10 && grades.rows.every(({ circle_id }) => circle_id === published.id),
      'Guests see the published circle and only its child rows');
  });
  await expectError(() => db.exec('set local role anon; select research_key from public.circles'), /permission denied/);
  await expectError(() => db.exec('set local role anon; select * from public.circle_editors'), /permission denied/);
  await expectError(() => db.exec("set local role anon; update public.circles set name = 'Changed'"), /permission denied/);
  await db.query("insert into public.circle_editors(circle_id,user_id,role) values ($1,$2,'editor')", [published.id, student.id]);
  await transaction(async () => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [student.id]);
    await db.exec('set local role authenticated');
    const updated = await db.query("update public.circles set name = 'Student edit' where id = $1 returning id", [published.id]);
    check(updated.rows.length === 0, 'An assigned ordinary student cannot edit a circle');
  });
  await transaction(async () => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [dedicated]);
    await db.exec('set local role authenticated');
    const updated = await db.query('update public.circles set name = name where id = $1 returning id', [created.id]);
    check(updated.rows.length === 1, 'A dedicated account can edit its assigned circle');
  });
  await expectError(async () => {
    await db.query(`select set_config('request.jwt.claim.sub',$1,true)`, [dedicated]);
    await db.exec('set local role authenticated');
    await db.query(`update public.circles set organization_type='recognized' where id=$1`, [created.id]);
  }, /circle_admin_fields_require_global_admin/);
  await db.query('delete from public.circle_editors where circle_id=$1', [created.id]);
  check((await row('select count(*)::int n from public.circle_editors where circle_id=$1', [created.id])).n === 0,
    'An owner can be removed without adding a replacement');
  await expectError(() => db.query(`insert into public.circle_editors(circle_id,user_id,role) values ($1,$2,'owner')`,
    [existing, dedicated]), /circle_account_scope_mismatch/);
  await expectError(() => db.exec('set local role authenticated; select * from public.circle_account_provisions'), /permission denied/);

  if (process.argv[3]) {
    const file = JSON.parse((await readFile(process.argv[3], 'utf8')).replace(/^\uFEFF/, ''));
    const keys = file.circles.map(c => c.research_key);
    const importSql = generateCircleImportSql(file);
    await db.exec(importSql);
    const imported = await row(`select count(*)::int n from public.circles where research_key = any($1::text[])`,
      [keys]);
    check(imported.n === file.circles.length, 'Full research file inserted without account provisioning');
    check((await row(`select count(*)::int n from public.circle_editors e join public.circles c on c.id=e.circle_id
      where c.research_key = any($1::text[])`, [keys])).n === 0, 'Imported circles have no assigned editors');
    const versionsBefore = (await db.query('select id,version from public.circles order by id')).rows;
    await db.exec(importSql);
    assert.deepEqual((await db.query('select id,version from public.circles order by id')).rows, versionsBefore);
    checks++;
    const accountCount = (await row('select count(*)::int n from auth.users')).n;
    await db.exec(generateCircleDeleteSql(file, { previewOnly: true }));
    check((await row('select count(*)::int n from auth.users')).n === accountCount, 'Preview preserves accounts');
    // Editing a circle must protect it from test-data cleanup.
    await db.query(`update public.circles set additional_info='Updated after import' where research_key=$1`, [file.circles[0].research_key]);
    await db.exec(generateCircleDeleteSql(file));
    check((await row('select count(*)::int n from public.circles where research_key = any($1::text[])',
      [file.circles.map(c => c.research_key)])).n === 1, 'Cleanup deletes only unchanged imported circles');
    check((await row('select count(*)::int n from auth.users')).n === accountCount, 'Cleanup preserves all Auth users');
    check((await row('select count(*)::int n from public.circles where id=$1', [existing])).n === 1, 'Legacy circle preserved');
  }
  await db.exec(`
    create schema extensions;
    create extension pgcrypto with schema extensions;
    alter table auth.users add column encrypted_password text,
      add column email_confirmed_at timestamptz, add column banned_until timestamptz;
  `);
  for (const filename of [
    '20261218100000_circle_management_credentials.sql',
    '20261218110000_circle_management_short_passwords.sql',
    '20261218120000_circle_management_editor.sql',
  ]) await db.exec(await readFile(new URL(`../migrations/${filename}`, import.meta.url), 'utf8'));
  await db.query("update public.circles set research_key = 'editor-test' where id = $1", [published.id]);
  const issued = await row("select * from public.issue_circle_management_account('tsukuba','editor-test')");
  const { token } = await row("select public.sign_in_circle_management('tsukuba',$1,$2) token",
    [issued.account_name, issued.initial_password]);
  const load = async (circleId) => (await row(
    "select public.read_circle_management_editor($1,'tsukuba',$2) circle", [token, circleId],
  )).circle;
  const loaded = await load(published.id);
  check(loaded.name === 'Public circle' && loaded.circle_grade_members.length === 10, 'Editor loads its own circle and child rows');
  check(await load(existing) === null, 'Editor cannot load another circle');
  const changes = {
    expected_version: loaded.version,
    fields: { name: 'Edited by circle account', description: null, members_count: null, status: 'archived',
      image_storage_path: `circle-management/${published.id}/jacket.png` },
    grade_members: [{ grade: 1, program: 'undergraduate', count: 0 }],
    affiliation_ratios: [],
    tags: [{ kind: 'feature', name: 'NewTag', position: 0 }],
    links: [{ label: 'Website', url: 'https://example.com', position: 0 }],
    notices: [{ notice_date: '2026-12-18', title: 'Notice', body: null }],
  };
  const save = (circleId) => row("select public.save_circle_management_editor($1,'tsukuba',$2,$3) id",
    [token, circleId, JSON.stringify(changes)]);
  await expectError(async () => {
    await db.exec('set local role authenticated');
    await save(published.id);
  }, /permission denied/);
  await expectError(() => save(existing), /circle_edit_session_invalid/);
  await expectError(() => row("select public.save_circle_management_editor($1,'tsukuba',$2,$3)",
    [token, published.id, JSON.stringify({ ...changes, tags: [{ kind: 'feature', name: 'Invalid tag', position: 0 }] })]),
  /circle_tags_name_check/);
  check((await load(published.id)).version === loaded.version, 'Invalid child data rolls the entire edit back');
  await transaction(async () => {
    await db.exec('set local role service_role');
    check((await save(published.id)).id === published.id, 'Editor saves its assigned circle via the service RPC');
  });
  const saved = await load(published.id);
  check(saved.name === 'Edited by circle account' && saved.status === 'published' && saved.members_count === null,
    'Editor persists permitted fields while retaining publication status and unknown member count');
  check(saved.circle_links.length === 1 && saved.circle_notices.length === 1 && saved.circle_tags.length === 1,
    'Editor persists children atomically');
  check(saved.image_storage_path === changes.fields.image_storage_path, 'Editor persists the jacket Storage path');
  await expectError(() => save(published.id), /circle_version_conflict/);
  await row("select public.save_circle_management_editor($1,'tsukuba',$2,$3)", [
    token, published.id, JSON.stringify({
      ...changes, expected_version: saved.version, fields: { ...changes.fields, image_storage_path: null },
    }),
  ]);
  check((await load(published.id)).image_storage_path === null, 'Restoring the default clears the custom path');
  await db.query('select public.end_circle_management_session($1)', [token]);
  check(await load(published.id) === null, 'A revoked session cannot read the editor');
  await expectError(() => save(published.id), /circle_edit_session_invalid/);
  await transaction(async () => {
    await db.query("select set_config('request.jwt.claim.sub',$1,true)", [admin]);
    await db.exec('set local role authenticated');
    const { id } = await row(`select public.save_circle_editor_content(
      null, null, '00000000-0000-4000-8000-000000000001',
      '{"name":"Admin draft"}', '[]', '[]', '[]', '[]', '[]'
    ) as id`);
    check(Boolean(id), 'Platform administrators can still use the original save RPC');
  });
  console.log(`PASS: ${checks} PostgreSQL checks (migration preservation, issuance hooks, NULLs, optional owners, scope and permissions).`);
} catch (error) {
  console.error(`FAIL ${error.code ?? ''}: ${error.message}`);
  if (error.detail) console.error(error.detail);
  if (error.where) console.error(error.where.slice(0, 1800));
  process.exitCode = 1;
} finally { await db.close(); }
