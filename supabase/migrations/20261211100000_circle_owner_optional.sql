-- Circle records may be imported and maintained before an editor account exists.
-- Keep all circle integrity checks except the minimum-owner requirement.
create or replace function public.circle_assert_integrity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_id uuid; target_university uuid;
begin
  if tg_table_name = 'circles' then
    target_id := new.id;
  elsif tg_op = 'DELETE' then target_id := old.circle_id;
  else target_id := new.circle_id;
  end if;
  select university_id into target_university from public.circles where id = target_id for update;
  if not found then return null; end if;

  if (select count(*) from public.circle_grade_members where circle_id = target_id) <> 10 then
    raise exception 'circle_requires_ten_grade_rows' using errcode = '23514';
  end if;
  if exists (select 1 from public.circle_tags where circle_id = target_id group by kind having count(*) > 10) then
    raise exception 'circle_tag_limit_exceeded' using errcode = '23514';
  end if;
  if (select coalesce(sum(percent), 0) from public.circle_affiliation_ratios where circle_id = target_id) > 100 then
    raise exception 'circle_affiliation_total_exceeds_100' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.circle_affiliation_ratios r
    join public.academic_affiliations a on a.id = r.affiliation_id
    where r.circle_id = target_id and (a.university_id <> target_university or a.program <> r.program)
  ) then
    raise exception 'circle_affiliation_scope_mismatch' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.circle_editors e left join public.profiles p on p.id = e.user_id
    where e.circle_id = target_id
      and not coalesce(p.role = 'global_admin' or p.university_id = target_university, false)
  ) then
    raise exception 'circle_editor_requires_university_access' using errcode = '23514';
  end if;
  return null;
end;
$$;

comment on function public.circle_assert_integrity() is
  'Validates circle child rows and editor scope; circles may have no owner/editor.';

-- Creating a circle through the editor RPC also works before its dedicated account exists.
create or replace function public.save_circle_editor_content(
  target_circle_id uuid,
  expected_version integer,
  target_university_id uuid,
  circle_data jsonb,
  grade_data jsonb,
  ratio_data jsonb,
  tag_data jsonb,
  link_data jsonb,
  notice_data jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  saved_id uuid;
  actual_university_id uuid;
  actual_version integer;
  provisioned_owner uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication_required' using errcode = '42501';
  end if;
  if jsonb_typeof(grade_data) is distinct from 'array'
      or jsonb_typeof(ratio_data) is distinct from 'array'
      or jsonb_typeof(tag_data) is distinct from 'array'
      or jsonb_typeof(link_data) is distinct from 'array'
      or jsonb_typeof(notice_data) is distinct from 'array' then
    raise exception 'invalid_circle_editor_payload' using errcode = '22023';
  end if;

  if target_circle_id is null then
    if not public.is_global_admin() then
      raise exception 'circle_creation_requires_global_admin' using errcode = '42501';
    end if;
    if not public.can_access_university(target_university_id) then
      raise exception 'university_access_denied' using errcode = '42501';
    end if;
    select p.user_id into provisioned_owner
    from public.circle_account_provisions p
    join public.profiles profile on profile.id = p.user_id
    where p.university_id = target_university_id
      and p.research_key = circle_data->>'research_key'
      and p.user_id is not null and p.circle_id is null
      and profile.university_id = target_university_id and profile.role = 'student'
    for update of p;
    insert into public.circles (
      university_id, research_key, name, category, description, members_count,
      activity_days, activity_time, activity_place, atmosphere_description,
      additional_info, image_storage_path, fee_description, activity_status
    ) values (
      target_university_id,
      circle_data->>'research_key',
      circle_data->>'name',
      circle_data->>'category',
      circle_data->>'description',
      (circle_data->>'members_count')::integer,
      circle_data->>'activity_days',
      circle_data->>'activity_time',
      circle_data->>'activity_place',
      circle_data->>'atmosphere_description',
      circle_data->>'additional_info',
      circle_data->>'image_storage_path',
      circle_data->>'fee_description',
      coalesce(circle_data->>'activity_status', 'unknown')
    ) returning id into saved_id;
    if provisioned_owner is not null then
      insert into public.circle_editors (circle_id, user_id, role)
      values (saved_id, provisioned_owner, 'owner');
    end if;
  else
    select university_id, version into actual_university_id, actual_version
    from public.circles where id = target_circle_id for update;
    if not found then raise exception 'circle_not_found' using errcode = 'P0002'; end if;
    if actual_university_id <> target_university_id then
      raise exception 'circle_university_mismatch' using errcode = '42501';
    end if;
    if expected_version is null or actual_version <> expected_version then
      raise exception 'circle_version_conflict' using errcode = '40001';
    end if;
    if not public.can_edit_circle(target_circle_id) then
      raise exception 'circle_edit_permission_denied' using errcode = '42501';
    end if;
    saved_id := target_circle_id;
    update public.circles set
      name = circle_data->>'name', category = circle_data->>'category',
      description = circle_data->>'description', members_count = (circle_data->>'members_count')::integer,
      activity_days = circle_data->>'activity_days', activity_time = circle_data->>'activity_time',
      activity_place = circle_data->>'activity_place',
      atmosphere_description = circle_data->>'atmosphere_description',
      additional_info = circle_data->>'additional_info', image_storage_path = circle_data->>'image_storage_path',
      fee_description = case when circle_data ? 'fee_description' then circle_data->>'fee_description' else fee_description end,
      activity_status = coalesce(circle_data->>'activity_status', activity_status)
    where id = saved_id;
  end if;

  insert into public.circle_grade_members (circle_id, program, grade, count)
  select saved_id, payload.program, payload.grade, payload.count
  from jsonb_to_recordset(grade_data) as payload(program text, grade smallint, count integer)
  on conflict (circle_id, program, grade) do update set count = excluded.count;
  delete from public.circle_affiliation_ratios where circle_id = saved_id;
  insert into public.circle_affiliation_ratios (circle_id, affiliation_id, program, name_snapshot, percent, position)
  select saved_id, payload.affiliation_id, payload.program, payload.name_snapshot, payload.percent, payload.position
  from jsonb_to_recordset(ratio_data) as payload(
    affiliation_id uuid, program text, name_snapshot text, percent numeric, position integer);
  delete from public.circle_tags where circle_id = saved_id;
  insert into public.circle_tags (circle_id, kind, name, position)
  select saved_id, payload.kind, payload.name, payload.position
  from jsonb_to_recordset(tag_data) as payload(kind text, name text, position integer);
  delete from public.circle_links where circle_id = saved_id;
  insert into public.circle_links (circle_id, label, url, position)
  select saved_id, payload.label, payload.url, payload.position
  from jsonb_to_recordset(link_data) as payload(label text, url text, position integer);
  delete from public.circle_notices where circle_id = saved_id;
  insert into public.circle_notices (circle_id, notice_date, title, body)
  select saved_id, payload.notice_date, payload.title, payload.body
  from jsonb_to_recordset(notice_data) as payload(notice_date date, title text, body text);
  return saved_id;
end;
$$;

revoke all on function public.save_circle_editor_content(uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.save_circle_editor_content(uuid, integer, uuid, jsonb, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
