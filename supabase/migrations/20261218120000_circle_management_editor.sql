begin;

-- Share the transactional update with the existing platform administrator RPC.
create function circle_auth.save_editor_content(
  target_circle_id uuid,
  expected_version integer,
  target_university_id uuid,
  circle_data jsonb,
  grade_data jsonb,
  ratio_data jsonb,
  tag_data jsonb,
  link_data jsonb,
  notice_data jsonb,
  management_token text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, extensions, public, pg_temp
as $$
declare
  saved_id uuid;
  actual_university_id uuid;
  actual_version integer;
  provisioned_owner uuid;
begin
  if management_token is null and auth.uid() is null then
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
    if management_token is not null or not public.is_global_admin() then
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
    if management_token is not null then
      perform 1 from circle_auth.sessions s
      join public.universities u on u.id = actual_university_id
      where s.token_hash = digest(management_token, 'sha256') and s.circle_id = target_circle_id
        and s.expires_at > clock_timestamp() and u.status = 'active'
      for share of s;
      if not found then raise exception 'circle_edit_session_invalid' using errcode = '28000'; end if;
    elsif not public.can_edit_circle(target_circle_id) then
      raise exception 'circle_edit_permission_denied' using errcode = '42501';
    end if;
    if expected_version is null or actual_version <> expected_version then
      raise exception 'circle_version_conflict' using errcode = '40001';
    end if;
    saved_id := target_circle_id;
    update public.circles set
      name = circle_data->>'name', category = circle_data->>'category',
      description = circle_data->>'description', members_count = (circle_data->>'members_count')::integer,
      activity_days = circle_data->>'activity_days', activity_time = circle_data->>'activity_time',
      activity_place = circle_data->>'activity_place',
      atmosphere_description = circle_data->>'atmosphere_description',
      additional_info = case when management_token is null then circle_data->>'additional_info' else additional_info end,
      image_storage_path = case when management_token is null or circle_data ? 'image_storage_path'
        then circle_data->>'image_storage_path' else image_storage_path end,
      fee_description = case when management_token is null and circle_data ? 'fee_description' then circle_data->>'fee_description' else fee_description end,
      activity_status = case when management_token is null then coalesce(circle_data->>'activity_status', activity_status)
        else activity_status end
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

revoke all on function circle_auth.save_editor_content(uuid,integer,uuid,jsonb,jsonb,jsonb,jsonb,jsonb,jsonb,text)
  from public, anon, authenticated, service_role;

create or replace function public.save_circle_editor_content(
  target_circle_id uuid, expected_version integer, target_university_id uuid,
  circle_data jsonb, grade_data jsonb, ratio_data jsonb, tag_data jsonb, link_data jsonb, notice_data jsonb
)
returns uuid language sql security definer set search_path = '' as $$
  select circle_auth.save_editor_content($1, $2, $3, $4, $5, $6, $7, $8, $9, null);
$$;

create function public.read_circle_management_editor(session_token text, university_slug text, target_circle_id uuid)
returns jsonb language sql stable security definer
set search_path = pg_catalog, extensions, public, pg_temp as $$
  select (to_jsonb(c) - 'research_key') || jsonb_build_object(
    'circle_grade_members', (select coalesce(jsonb_agg(g), '[]') from public.circle_grade_members g where g.circle_id = c.id),
    'circle_affiliation_ratios', (select coalesce(jsonb_agg(r), '[]') from public.circle_affiliation_ratios r where r.circle_id = c.id),
    'circle_tags', (select coalesce(jsonb_agg(t), '[]') from public.circle_tags t where t.circle_id = c.id),
    'circle_links', (select coalesce(jsonb_agg(l), '[]') from public.circle_links l where l.circle_id = c.id),
    'circle_notices', (select coalesce(jsonb_agg(n), '[]') from public.circle_notices n where n.circle_id = c.id)
  )
  from circle_auth.sessions s join public.circles c on c.id = s.circle_id
  join public.universities u on u.id = c.university_id
  where s.token_hash = digest($1, 'sha256') and s.expires_at > now()
    and u.status = 'active' and u.slug = $2 and c.id = $3;
$$;

create function public.save_circle_management_editor(
  session_token text, university_slug text, target_circle_id uuid, changes jsonb
)
returns uuid language plpgsql security definer set search_path = '' as $$
declare university_id uuid;
begin
  if $1 is null or $1 !~ '^[a-f0-9]{64}$' or $3 is null then
    raise exception 'circle_edit_session_invalid' using errcode = '28000';
  end if;
  select u.id into university_id from public.universities u where u.slug = $2 and u.status = 'active';
  if university_id is null then raise exception 'circle_edit_session_invalid' using errcode = '28000'; end if;
  return circle_auth.save_editor_content(
    $3, ($4->>'expected_version')::integer, university_id,
    $4->'fields', $4->'grade_members', $4->'affiliation_ratios', $4->'tags', $4->'links', $4->'notices', $1
  );
end;
$$;

revoke all on function public.read_circle_management_editor(text,text,uuid),
  public.save_circle_management_editor(text,text,uuid,jsonb) from public, anon, authenticated, service_role;
grant execute on function public.read_circle_management_editor(text,text,uuid),
  public.save_circle_management_editor(text,text,uuid,jsonb) to service_role;

commit;
