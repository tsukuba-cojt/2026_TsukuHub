-- Apply AFTER both circle_management and circle_editor_persistence migrations.
-- This prepares account issuance; it does NOT create Auth users or send emails.
-- Auth users are created later by the server-side Auth Admin API command.
begin;

alter table public.circles
  alter column category drop not null,
  alter column organization_type drop not null,
  alter column organization_type drop default,
  alter column description drop not null,
  alter column members_count drop not null,
  add column research_key text check (research_key is null or length(btrim(research_key)) > 0),
  add column activity_status text not null default 'unknown'
    check (activity_status in ('active', 'paused', 'disbanded', 'unknown')),
  add constraint circles_university_research_key_key unique (university_id, research_key);

-- Keep the existing ten-row invariant, but distinguish unknown from zero.
-- Existing zeros are preserved: their provenance cannot be inferred.
alter table public.circle_grade_members alter column count drop not null,
  alter column count drop default;
create or replace function public.circle_initialize_grades()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.circle_grade_members(circle_id, program, grade, count)
    select new.id, 'undergraduate', g, null::integer from generate_series(1, 6) g
    union all select new.id, 'graduate', g, null::integer from generate_series(1, 4) g;
  return new;
end;
$$;

-- Private reservation/mapping, not credentials or public circle content.
create table public.circle_account_provisions (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete restrict,
  research_key text not null check (length(btrim(research_key)) between 1 and 100),
  account_name text not null unique check (account_name ~ '^[a-z0-9][a-z0-9_-]{2,31}$'),
  -- Internal Auth identifier, like cafeteria staff. No mailbox or email verification.
  email text generated always as (account_name || '@circle.tsukuhub.com') stored unique,
  display_name text not null check (length(btrim(display_name)) between 1 and 100),
  user_id uuid unique references auth.users(id) on delete restrict,
  circle_id uuid unique references public.circles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (university_id, research_key)
);
alter table public.circle_account_provisions enable row level security;
revoke all on public.circle_account_provisions from public, anon, authenticated;
grant select, insert, update on public.circle_account_provisions to service_role;

create function public.prepare_circle_account(
  target_university_slug text, target_research_key text, target_account_name text, target_name text
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare target_university uuid; provision public.circle_account_provisions%rowtype;
  normalized_account text := lower(btrim(target_account_name));
  normalized_email text := normalized_account || '@circle.tsukuhub.com';
begin
  if target_research_key is null or target_research_key <> btrim(target_research_key)
    or length(target_research_key) not between 1 and 100
    or target_name is null or length(btrim(target_name)) not between 1 and 100
    or normalized_account is null
    or normalized_account !~ '^[a-z0-9][a-z0-9_-]{2,31}$' then
    raise exception 'invalid_circle_account_request' using errcode = '22023';
  end if;
  select id into strict target_university from public.universities
    where slug = target_university_slug and status = 'active';
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(
    'circle-account:' || target_university::text || ':' || target_research_key, 0));
  select * into provision from public.circle_account_provisions
    where university_id = target_university and research_key = target_research_key for update;
  if found then
    if provision.email <> normalized_email then
      raise exception 'circle_account_email_change_requires_review' using errcode = '23514';
    end if;
    return to_jsonb(provision);
  end if;
  if exists (select 1 from public.platform_admin_allowlist where email = normalized_email and enabled)
    or exists (select 1 from auth.users where lower(email) = normalized_email) then
    raise exception 'circle_account_email_already_used' using errcode = '23514';
  end if;
  insert into public.circle_account_provisions(university_id, research_key, account_name, display_name)
    values (target_university, target_research_key, normalized_account, btrim(target_name))
    returning * into provision;
  return to_jsonb(provision);
end;
$$;
revoke all on function public.prepare_circle_account(text, text, text, text) from public, anon, authenticated;
grant execute on function public.prepare_circle_account(text, text, text, text) to service_role;

-- Only trusted app_metadata + a private reservation can bypass student email rules.
-- user_metadata alone must never authorize this exception.
create function public.is_reserved_circle_account(account_email text, university_slug text, metadata jsonb)
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(metadata->>'account_type' = 'circle', false) and exists (
    select 1 from public.circle_account_provisions p
    join public.universities u on u.id = p.university_id
    where p.email = lower(btrim(account_email)) and p.user_id is null
      and p.research_key = metadata->>'circle_account_key'
      and u.slug = university_slug and u.status = 'active'
  );
$$;
revoke all on function public.is_reserved_circle_account(text, text, jsonb) from public, anon, authenticated;
grant execute on function public.is_reserved_circle_account(text, text, jsonb) to supabase_auth_admin;

create or replace function public.hook_restrict_signup_by_university(event jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_reserved_circle_account(event->'user'->>'email',
    event->'user'->'user_metadata'->>'university_slug', event->'user'->'app_metadata') then
    perform public.assert_signup_allowed(event->'user'->>'email',
      event->'user'->'user_metadata'->>'university_slug');
  end if;
  return '{}'::jsonb;
exception when others then
  return jsonb_build_object('error', jsonb_build_object('http_code', 403, 'message', sqlerrm));
end;
$$;

create or replace function public.validate_auth_user_university()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_reserved_circle_account(new.email,
    new.raw_user_meta_data->>'university_slug', new.raw_app_meta_data) then
    perform public.assert_signup_allowed(new.email, new.raw_user_meta_data->>'university_slug');
  end if;
  return new;
end;
$$;

-- Runs after the existing on_auth_user_created profile trigger.
create function public.link_created_circle_account()
returns trigger language plpgsql security definer set search_path = '' as $$
declare reserved_id uuid;
begin
  if new.raw_app_meta_data->>'account_type' is distinct from 'circle' then return new; end if;
  select p.id into strict reserved_id from public.circle_account_provisions p
    join public.universities u on u.id = p.university_id
    join public.profiles profile on profile.id = new.id
    where p.email = lower(new.email) and p.research_key = new.raw_app_meta_data->>'circle_account_key'
      and p.user_id is null and u.slug = new.raw_user_meta_data->>'university_slug'
      and profile.university_id = p.university_id and profile.role = 'student'
    for update of p;
  update public.circle_account_provisions set user_id = new.id where id = reserved_id;
  return new;
end;
$$;
create trigger zz_link_created_circle_account after insert on auth.users
for each row execute function public.link_created_circle_account();
revoke all on function public.link_created_circle_account() from public, anon, authenticated;

-- Preserve owner-required integrity. Dedicated users may own only their reserved circle.
create function public.check_circle_account_scope()
returns trigger language plpgsql security definer set search_path = '' as $$
declare provision public.circle_account_provisions%rowtype;
begin
  select * into provision from public.circle_account_provisions where user_id = new.user_id for update;
  if not found then return new; end if;
  if new.role <> 'owner' or not exists (select 1 from public.circles c
    where c.id = new.circle_id and c.university_id = provision.university_id
      and c.research_key = provision.research_key)
    or exists (select 1 from public.circle_editors e
      where e.user_id = new.user_id and e.circle_id <> new.circle_id) then
    raise exception 'circle_account_scope_mismatch' using errcode = '23514';
  end if;
  update public.circle_account_provisions set circle_id = new.circle_id where id = provision.id;
  return new;
end;
$$;
create trigger circle_editors_05_account_scope before insert or update on public.circle_editors
for each row execute function public.check_circle_account_scope();
revoke all on function public.check_circle_account_scope() from public, anon, authenticated;

-- NULL-aware comparisons are necessary now that recognition may be unknown.
create or replace function public.circle_protect_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.university_id <> old.university_id then
      raise exception 'circle_identity_is_immutable' using errcode = '23514';
    end if;
    if auth.uid() is not null and not public.is_global_admin()
      and (new.status is distinct from old.status
        or new.organization_type is distinct from old.organization_type
        or new.research_key is distinct from old.research_key) then
      raise exception 'circle_admin_fields_require_global_admin' using errcode = '42501';
    end if;
    if new.research_key is distinct from old.research_key and exists (
      select 1 from public.circle_account_provisions p where p.circle_id = old.id
    ) then
      raise exception 'provisioned_circle_research_key_is_immutable' using errcode = '23514';
    end if;
    new.created_at := old.created_at;
    new.version := old.version + 1;
  else new.created_at := now(); new.version := 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Updated save RPC follows. It uses an already provisioned owner for new circles.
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
    if provisioned_owner is null then
      raise exception 'provision_circle_account_before_creation' using errcode = '23514';
    end if;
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
    insert into public.circle_editors (circle_id, user_id, role)
    values (saved_id, provisioned_owner, 'owner');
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
      image_storage_path = circle_data->>'image_storage_path',
      fee_description = case when circle_data ? 'fee_description' then circle_data->>'fee_description' else fee_description end,
      activity_status = coalesce(circle_data->>'activity_status', activity_status)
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
