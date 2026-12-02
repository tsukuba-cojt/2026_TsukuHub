-- Atomic save endpoint used by the circle edit form. Apply after circle_management.sql.
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'circle-images',
  'circle-images',
  true,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp', 'image/gif']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy circle_images_insert_own on storage.objects
for insert to authenticated
with check (
  bucket_id = 'circle-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

create policy circle_images_delete_own on storage.objects
for delete to authenticated
using (
  bucket_id = 'circle-images'
  and (storage.foldername(name))[1] = auth.uid()::text
);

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
    insert into public.circles (
      university_id, name, category, description, members_count,
      activity_days, activity_time, activity_place, atmosphere_description,
      additional_info, image_storage_path
    ) values (
      target_university_id,
      circle_data->>'name',
      circle_data->>'category',
      circle_data->>'description',
      (circle_data->>'members_count')::integer,
      circle_data->>'activity_days',
      circle_data->>'activity_time',
      circle_data->>'activity_place',
      circle_data->>'atmosphere_description',
      circle_data->>'additional_info',
      circle_data->>'image_storage_path'
    ) returning id into saved_id;
    insert into public.circle_editors (circle_id, user_id, role)
    values (saved_id, auth.uid(), 'owner');
  else
    select university_id, version into actual_university_id, actual_version
    from public.circles
    where id = target_circle_id
    for update;
    if not found then
      raise exception 'circle_not_found' using errcode = 'P0002';
    end if;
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
      name = circle_data->>'name',
      category = circle_data->>'category',
      description = circle_data->>'description',
      members_count = (circle_data->>'members_count')::integer,
      activity_days = circle_data->>'activity_days',
      activity_time = circle_data->>'activity_time',
      activity_place = circle_data->>'activity_place',
      atmosphere_description = circle_data->>'atmosphere_description',
      additional_info = circle_data->>'additional_info',
      image_storage_path = circle_data->>'image_storage_path'
    where id = saved_id;
  end if;

  insert into public.circle_grade_members (circle_id, program, grade, count)
  select saved_id, payload.program, payload.grade, payload.count
  from jsonb_to_recordset(grade_data) as payload(program text, grade smallint, count integer)
  on conflict (circle_id, program, grade) do update set count = excluded.count;

  delete from public.circle_affiliation_ratios where circle_id = saved_id;
  insert into public.circle_affiliation_ratios (
    circle_id, affiliation_id, program, name_snapshot, percent, position
  )
  select saved_id, payload.affiliation_id, payload.program, payload.name_snapshot, payload.percent, payload.position
  from jsonb_to_recordset(ratio_data) as payload(
    affiliation_id uuid, program text, name_snapshot text, percent numeric, position integer
  );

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

commit;
