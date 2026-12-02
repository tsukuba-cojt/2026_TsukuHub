// Optional isolated validation, without Docker or a connection to Supabase.
// node supabase/tests/check-circle-management.mjs <path-to-installed-pglite-package>
// The bootstrap reproduces only dependencies used by this migration; it does not
// replace running circle_management.sql against a fully migrated Supabase test DB.
import { readFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';

if (!process.argv[2]) throw new Error('Provide the path to an installed @electric-sql/pglite package');
const { PGlite } = await import(pathToFileURL(join(resolve(process.argv[2]), 'dist/index.js')).href);
const db = new PGlite();
try {
  await db.exec(`
    create role anon;
    create role authenticated;
    create role service_role bypassrls;
    create schema auth;
    grant usage on schema public, auth to authenticated, anon, service_role;
    create table auth.users (
      id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb,
      aud text, role text, created_at timestamptz, updated_at timestamptz
    );
    create table public.universities(id uuid primary key, slug text not null);
    insert into public.universities values
      ('00000000-0000-4000-8000-000000000001', 'tsukuba'),
      ('00000000-0000-4000-8000-000000000002', 'osaka');
    create table public.profiles (
      id uuid primary key references auth.users(id), university_id uuid references public.universities(id),
      role text not null default 'student'
    );
    create function auth.uid() returns uuid language sql stable as $$
      select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid;
    $$;
    create function public.current_user_university_id() returns uuid language sql stable security definer set search_path = public as $$
      select university_id from public.profiles where id = auth.uid();
    $$;
    create function public.is_global_admin() returns boolean language sql stable security definer set search_path = public as $$
      select exists(select 1 from public.profiles where id = auth.uid() and role = 'global_admin');
    $$;
    create function public.can_access_university(target_university_id uuid)
    returns boolean language sql stable security definer set search_path = public as $$
      select auth.uid() is not null and (public.is_global_admin() or public.current_user_university_id() = target_university_id);
    $$;
    create function public.set_updated_at() returns trigger language plpgsql set search_path = public as $$
      begin new.updated_at = now(); return new; end;
    $$;
    create function public.circle_test_profile() returns trigger language plpgsql set search_path = '' as $$
      begin
        insert into public.profiles(id, university_id)
        select new.id, id from public.universities where slug = new.raw_user_meta_data->>'university_slug';
        return new;
      end;
    $$;
    create trigger circle_test_profile after insert on auth.users
      for each row execute function public.circle_test_profile();
  `);
  const migration = await readFile(new URL('../migrations/20261124090000_circle_management.sql', import.meta.url), 'utf8');
  await db.exec(migration);
  const tests = await readFile(new URL('./circle_management.sql', import.meta.url), 'utf8');
  await db.exec(tests.replace(/^\\set[^\r\n]*$/gm, ''));
  const result = await db.query(`select count(*)::integer as count from pg_tables
    where schemaname = 'public' and tablename in (
      'circles', 'academic_affiliations', 'circle_grade_members', 'circle_affiliation_ratios',
      'circle_tags', 'circle_links', 'circle_notices', 'circle_editors') and rowsecurity`);
  if (result.rows[0].count !== 8) throw new Error('Expected eight RLS-enabled tables');
  console.log('PASS: migration, integrity constraints, RLS, rollback and eight RLS-enabled tables');
} catch (error) {
  console.error(`FAIL ${error.code ?? ''}: ${error.message}`);
  if (error.where) console.error(error.where);
  process.exitCode = 1;
} finally {
  await db.close();
}
