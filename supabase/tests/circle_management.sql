-- Run after migrations with psql as postgres. All fixtures roll back.
\set ON_ERROR_STOP on
begin;

insert into auth.users(id, email, raw_user_meta_data, raw_app_meta_data, aud, role, created_at, updated_at)
select ('95000000-0000-4000-8000-' || lpad(g::text, 12, '0'))::uuid,
  'circle-sql-' || g || '@u.tsukuba.ac.jp', '{"university_slug":"tsukuba","name":"Circle SQL test"}'::jsonb,
  '{}'::jsonb, 'authenticated', 'authenticated', now(), now()
from generate_series(1, 5) g;
update public.profiles set university_id = '00000000-0000-4000-8000-000000000002'
where id = '95000000-0000-4000-8000-000000000004';
update public.profiles set role = 'global_admin' where id = '95000000-0000-4000-8000-000000000005';

insert into public.circles(id, university_id, name, category, description, members_count, activity_time, status)
values
  ('96000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', ' Circle A ', 'culture', 'Description', 42, '  ', 'published'),
  ('96000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000001', 'Circle B', 'sports', 'Draft', 0, null, 'draft');
insert into public.circle_editors(circle_id, user_id, role) values
  ('96000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000001', 'owner'),
  ('96000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000002', 'editor'),
  ('96000000-0000-4000-8000-000000000002', '95000000-0000-4000-8000-000000000003', 'owner');
insert into public.academic_affiliations(id, university_id, program, code, group_name, name) values
  ('97000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001', 'undergraduate', 'circle-sql-ug', 'Group', 'College'),
  ('97000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002', 'undergraduate', 'circle-sql-foreign', 'Group', 'Foreign college'),
  ('97000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000001', 'graduate', 'circle-sql-grad', 'Group', 'Graduate program');
set constraints all immediate;
set constraints all deferred;

create function pg_temp.circle_expect_error(statement text, expected_state text, expected_message text default null)
returns void language plpgsql as $$
begin
  begin
    execute statement;
    set constraints all immediate;
  exception when others then
    if sqlstate <> expected_state or (expected_message is not null and sqlerrm <> expected_message) then raise; end if;
    return;
  end;
  raise exception 'Expected error %, but statement succeeded: %', expected_state, statement;
end;
$$;

do $$ begin
  if (select count(*) from public.circle_grade_members where circle_id = '96000000-0000-4000-8000-000000000001') <> 10 then
    raise exception 'Ten grades were not initialized';
  end if;
  if not exists (select 1 from public.circles where id = '96000000-0000-4000-8000-000000000001' and name = 'Circle A' and activity_time is null) then
    raise exception 'Text normalization failed';
  end if;
end $$;

select pg_temp.circle_expect_error($sql$
  delete from public.circle_grade_members where circle_id = '96000000-0000-4000-8000-000000000001' and grade = 6
$sql$, '23514', 'circle_requires_ten_grade_rows');
select pg_temp.circle_expect_error($sql$
  delete from public.circle_editors where circle_id = '96000000-0000-4000-8000-000000000001' and role = 'owner'
$sql$, '23514', 'circle_requires_at_least_one_owner');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_tags(circle_id, kind, name, position)
  select '96000000-0000-4000-8000-000000000001', 'feature', 'tag' || g, g from generate_series(0, 10) g
$sql$, '23514', 'circle_tag_limit_exceeded');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_affiliation_ratios(circle_id, program, name_snapshot, percent, position) values
    ('96000000-0000-4000-8000-000000000001', 'undergraduate', 'A', 70, 0),
    ('96000000-0000-4000-8000-000000000001', 'graduate', 'B', 40, 1)
$sql$, '23514', 'circle_affiliation_total_exceeds_100');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_affiliation_ratios(circle_id, affiliation_id, program, name_snapshot, percent, position)
  values ('96000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000002', 'undergraduate', 'Foreign', 20, 0)
$sql$, '23514', 'circle_affiliation_scope_mismatch');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_affiliation_ratios(circle_id, affiliation_id, program, name_snapshot, percent, position)
  values ('96000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000003', 'undergraduate', 'Wrong program', 20, 0)
$sql$, '23514', 'circle_affiliation_scope_mismatch');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_editors(circle_id, user_id, role)
  values ('96000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000004', 'editor')
$sql$, '23514', 'circle_editor_requires_university_access');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_links(circle_id, label, url, position)
  values ('96000000-0000-4000-8000-000000000001', 'Invalid', 'javascript:alert(1)', 0)
$sql$, '23514');
select pg_temp.circle_expect_error($sql$
  insert into public.circle_tags(circle_id, kind, name, position)
  values ('96000000-0000-4000-8000-000000000001', 'feature', '#invalid', 0)
$sql$, '23514');

-- Valid partial distribution; retired selections remain usable only on existing rows.
insert into public.circle_affiliation_ratios(circle_id, affiliation_id, program, name_snapshot, percent, position)
values ('96000000-0000-4000-8000-000000000001', '97000000-0000-4000-8000-000000000001', 'undergraduate', 'College', 40, 0);
update public.academic_affiliations set is_active = false where id = '97000000-0000-4000-8000-000000000001';
update public.circle_affiliation_ratios set percent = 50 where circle_id = '96000000-0000-4000-8000-000000000001';
select pg_temp.circle_expect_error($sql$
  insert into public.circle_affiliation_ratios(circle_id, affiliation_id, program, name_snapshot, percent, position)
  values ('96000000-0000-4000-8000-000000000002', '97000000-0000-4000-8000-000000000001', 'undergraduate', 'College', 20, 0)
$sql$, '23514', 'circle_affiliation_not_active');

-- Reordering positions and replacing grade rows is valid until the transaction boundary.
insert into public.circle_tags(circle_id, kind, name, position) values
  ('96000000-0000-4000-8000-000000000001', 'feature', 'one', 0),
  ('96000000-0000-4000-8000-000000000001', 'feature', 'two', 1);
update public.circle_tags set position = 1 - position where circle_id = '96000000-0000-4000-8000-000000000001';
delete from public.circle_grade_members where circle_id = '96000000-0000-4000-8000-000000000001' and grade = 6;
insert into public.circle_grade_members(circle_id, program, grade, count)
values ('96000000-0000-4000-8000-000000000001', 'undergraduate', 6, 2);
set constraints all immediate;
set constraints all deferred;

-- Owner access and protected administrator fields.
set local role authenticated;
select set_config('request.jwt.claim.sub', '95000000-0000-4000-8000-000000000001', true);
update public.circles set atmosphere_description = 'New atmosphere' where id = '96000000-0000-4000-8000-000000000001';
select pg_temp.circle_expect_error($sql$
  update public.circles set status = 'archived' where id = '96000000-0000-4000-8000-000000000001'
$sql$, '42501', 'circle_admin_fields_require_global_admin');
do $$ begin
  if (select count(*) from public.circles where id in ('96000000-0000-4000-8000-000000000001', '96000000-0000-4000-8000-000000000002')) <> 1 then
    raise exception 'Other circle draft was visible';
  end if;
end $$;

-- Editor can edit content but cannot grant privileges.
select set_config('request.jwt.claim.sub', '95000000-0000-4000-8000-000000000002', true);
insert into public.circle_tags(circle_id, kind, name, position)
values ('96000000-0000-4000-8000-000000000001', 'atmosphere', 'friendly', 0);
select pg_temp.circle_expect_error($sql$
  insert into public.circle_editors(circle_id, user_id, role)
  values ('96000000-0000-4000-8000-000000000001', '95000000-0000-4000-8000-000000000003', 'owner')
$sql$, '42501');

-- Same-university reader can see published content, but no editor identities or writes.
select set_config('request.jwt.claim.sub', '95000000-0000-4000-8000-000000000003', true);
do $$ declare changed integer; begin
  if not exists (select 1 from public.circles where id = '96000000-0000-4000-8000-000000000001') then
    raise exception 'Published circle was hidden';
  end if;
  if exists (select 1 from public.circle_editors where circle_id = '96000000-0000-4000-8000-000000000001') then
    raise exception 'Editor identities leaked';
  end if;
  update public.circles set name = 'Unauthorized' where id = '96000000-0000-4000-8000-000000000001';
  get diagnostics changed = row_count;
  if changed <> 0 then raise exception 'Unauthorized edit succeeded'; end if;
end $$;

-- Different university cannot read even published circles.
select set_config('request.jwt.claim.sub', '95000000-0000-4000-8000-000000000004', true);
do $$ begin
  if exists (select 1 from public.circles where id = '96000000-0000-4000-8000-000000000001') then
    raise exception 'University isolation failed';
  end if;
end $$;

select set_config('request.jwt.claim.sub', '95000000-0000-4000-8000-000000000005', true);
update public.circles set status = 'archived', organization_type = 'recognized' where id = '96000000-0000-4000-8000-000000000001';
set constraints all immediate;
set constraints all deferred;
reset role;
select set_config('request.jwt.claim.sub', '', true);

-- Deleting a parent cascades without the owner/grade guards blocking removal.
delete from public.circles where id = '96000000-0000-4000-8000-000000000001';
set constraints all immediate;
do $$ begin
  if exists (select 1 from public.circle_grade_members where circle_id = '96000000-0000-4000-8000-000000000001') then
    raise exception 'Cascade deletion failed';
  end if;
  if has_table_privilege('anon', 'public.circles', 'select') then
    raise exception 'Anonymous access was granted';
  end if;
end $$;
rollback;
