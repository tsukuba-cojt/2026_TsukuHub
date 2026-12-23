-- Circle management schema. Apply after the existing university/auth migrations.
-- No demo data, affiliation seeds, Storage bucket or frontend connection is created.
-- SQL Editor: execute this entire file once. Creation + first owner must share a transaction.
begin;

create table public.circles (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete restrict,
  name text not null check (char_length(name) between 1 and 50),
  category text not null check (category in ('culture', 'sports', 'academic', 'volunteer')),
  organization_type text not null default 'unrecognized'
    check (organization_type in ('recognized', 'unrecognized')),
  description text not null check (char_length(description) between 1 and 300),
  members_count integer not null check (members_count >= 0),
  activity_days text check (char_length(activity_days) between 1 and 50),
  activity_time text check (char_length(activity_time) between 1 and 100),
  activity_place text check (char_length(activity_place) between 1 and 50),
  fee_description text check (char_length(fee_description) between 1 and 300),
  image_storage_path text check (char_length(image_storage_path) > 0 and
    image_storage_path !~ '(^/|(^|/)\.\.(/|$)|^[a-zA-Z][a-zA-Z0-9+.-]*:)'),
  atmosphere_description text check (char_length(atmosphere_description) between 1 and 500),
  additional_info text check (char_length(additional_info) between 1 and 1000),
  status text not null default 'draft' check (status in ('draft', 'published', 'archived')),
  version integer not null default 1 check (version > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.academic_affiliations (
  id uuid primary key default gen_random_uuid(),
  university_id uuid not null references public.universities(id) on delete restrict,
  program text not null check (program in ('undergraduate', 'graduate')),
  code text not null check (char_length(code) > 0),
  group_name text not null check (char_length(group_name) > 0),
  name text not null check (char_length(name) between 1 and 100),
  is_active boolean not null default true,
  source_url text check (source_url ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$'),
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (university_id, program, code)
);

create table public.circle_grade_members (
  circle_id uuid not null references public.circles(id) on delete cascade,
  program text not null,
  grade smallint not null,
  count integer not null default 0 check (count >= 0),
  primary key (circle_id, program, grade),
  check ((program = 'undergraduate' and grade between 1 and 6)
      or (program = 'graduate' and grade between 1 and 4))
);

create table public.circle_affiliation_ratios (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  affiliation_id uuid references public.academic_affiliations(id) on delete restrict,
  program text not null check (program in ('undergraduate', 'graduate')),
  name_snapshot text not null check (char_length(name_snapshot) between 1 and 100),
  percent numeric(5,2) not null check (percent between 0 and 100),
  position integer not null check (position >= 0),
  unique (circle_id, affiliation_id),
  unique (circle_id, program, name_snapshot),
  unique (circle_id, position) deferrable initially deferred
);

create table public.circle_tags (
  circle_id uuid not null references public.circles(id) on delete cascade,
  kind text not null check (kind in ('feature', 'atmosphere')),
  name text not null check (char_length(name) between 1 and 30
    and name !~ '[[:space:],、，#＃]'),
  position integer not null check (position >= 0),
  primary key (circle_id, kind, name),
  unique (circle_id, kind, position) deferrable initially deferred
);

create table public.circle_links (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 100),
  url text not null check (url ~ '^https?://[^[:space:]/?#]+([/?#][^[:space:]]*)?$'),
  position integer not null check (position >= 0),
  unique (circle_id, position) deferrable initially deferred
);

create table public.circle_notices (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  notice_date date not null,
  title text not null check (char_length(title) between 1 and 50),
  body text check (char_length(body) between 1 and 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.circle_editors (
  circle_id uuid not null references public.circles(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete restrict,
  role text not null check (role in ('owner', 'editor')),
  created_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);

create index circles_university_status_category_idx on public.circles(university_id, status, category);
create index circle_editors_user_circle_idx on public.circle_editors(user_id, circle_id);
create index circle_notices_date_idx on public.circle_notices(circle_id, notice_date desc, created_at desc, id);
create index circle_affiliation_ratios_affiliation_idx on public.circle_affiliation_ratios(affiliation_id);

-- Empty optional strings become NULL. Required strings then fail NOT NULL/length checks.
create function public.circle_normalize_text()
returns trigger language plpgsql set search_path = '' as $$
declare column_name text; patch jsonb := '{}'::jsonb;
begin
  foreach column_name in array tg_argv loop
    patch := patch || jsonb_build_object(column_name, nullif(btrim(to_jsonb(new)->>column_name, E' \t\r\n　'), ''));
  end loop;
  new := jsonb_populate_record(new, patch);
  return new;
end;
$$;

create trigger circles_00_normalize before insert or update on public.circles
for each row execute function public.circle_normalize_text(
  'name', 'description', 'activity_days', 'activity_time', 'activity_place',
  'fee_description', 'image_storage_path', 'atmosphere_description', 'additional_info');
create trigger academic_affiliations_00_normalize before insert or update on public.academic_affiliations
for each row execute function public.circle_normalize_text('code', 'group_name', 'name', 'source_url');
create trigger circle_affiliation_ratios_00_normalize before insert or update on public.circle_affiliation_ratios
for each row execute function public.circle_normalize_text('name_snapshot');
create trigger circle_tags_00_normalize before insert or update on public.circle_tags
for each row execute function public.circle_normalize_text('name');
create trigger circle_links_00_normalize before insert or update on public.circle_links
for each row execute function public.circle_normalize_text('label', 'url');
create trigger circle_notices_00_normalize before insert or update on public.circle_notices
for each row execute function public.circle_normalize_text('title', 'body');

-- SECURITY DEFINER helpers avoid recursive circle_editors policies. Identity is always auth.uid().
create function public.can_edit_circle(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.circles c where c.id = target_circle_id
      and public.can_access_university(c.university_id)
      and (public.is_global_admin() or exists (
        select 1 from public.circle_editors e where e.circle_id = c.id and e.user_id = auth.uid()
      ))
  );
$$;

create function public.can_manage_circle_editors(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.can_edit_circle(target_circle_id) and (
    public.is_global_admin() or exists (
      select 1 from public.circle_editors e
      where e.circle_id = target_circle_id and e.user_id = auth.uid() and e.role = 'owner'
    )
  );
$$;

create function public.can_read_circle(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.circles c where c.id = target_circle_id
      and public.can_access_university(c.university_id)
      and (c.status = 'published' or public.can_edit_circle(c.id))
  );
$$;

create function public.circle_protect_record()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.id <> old.id or new.university_id <> old.university_id then
      raise exception 'circle_identity_is_immutable' using errcode = '23514';
    end if;
    if auth.uid() is not null and not public.is_global_admin()
      and (new.status <> old.status or new.organization_type <> old.organization_type) then
      raise exception 'circle_admin_fields_require_global_admin' using errcode = '42501';
    end if;
    new.created_at := old.created_at;
    new.version := old.version + 1;
  else
    new.created_at := now();
    new.version := 1;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger circles_10_protect before insert or update on public.circles
for each row execute function public.circle_protect_record();

create function public.circle_protect_affiliation()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.id <> old.id or new.university_id <> old.university_id
      or new.program <> old.program or new.code <> old.code then
    raise exception 'affiliation_identity_is_immutable' using errcode = '23514';
  end if;
  new.created_at := old.created_at;
  new.updated_at := now();
  return new;
end;
$$;
create trigger academic_affiliations_10_protect before update on public.academic_affiliations
for each row execute function public.circle_protect_affiliation();
create trigger circle_notices_set_updated_at before update on public.circle_notices
for each row execute function public.set_updated_at();

-- Every writer touches the same parent before changing children. A real UPDATE
-- serializes READ COMMITTED writers and forces a retry for stale REPEATABLE READ writers.
-- Child changes also advance version; a future save RPC must return the final version.
-- Updating circle_id is deliberately forbidden; move rows by delete + insert instead.
create function public.circle_lock_parent()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_id uuid;
begin
  if tg_op = 'UPDATE' and new.circle_id <> old.circle_id then
    raise exception 'circle_child_parent_is_immutable' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then target_id := old.circle_id; else target_id := new.circle_id; end if;
  if pg_trigger_depth() = 1 then
    update public.circles set updated_at = now() where id = target_id;
  else
    -- The ten automatic grade inserts run inside the parent INSERT trigger.
    perform 1 from public.circles where id = target_id for update;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

-- Auto-create the ten grade rows. The first owner is assigned explicitly by the creator.
create function public.circle_initialize_grades()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.circle_grade_members(circle_id, program, grade, count)
    select new.id, 'undergraduate', g, 0 from generate_series(1, 6) g
    union all select new.id, 'graduate', g, 0 from generate_series(1, 4) g;
  return new;
end;
$$;
create trigger circles_initialize_grades after insert on public.circles
for each row execute function public.circle_initialize_grades();

-- Validate final transaction state, allowing temporary delete/reinsert during a save.
create function public.circle_assert_integrity()
returns trigger language plpgsql security definer set search_path = '' as $$
declare target_id uuid; target_university uuid;
begin
  if tg_table_name = 'circles' then
    target_id := new.id;
  elsif tg_op = 'DELETE' then target_id := old.circle_id;
  else target_id := new.circle_id;
  end if;
  select university_id into target_university from public.circles where id = target_id for update;
  if not found then return null; end if; -- Parent deletion cascades to children.

  if (select count(*) from public.circle_grade_members where circle_id = target_id) <> 10 then
    raise exception 'circle_requires_ten_grade_rows' using errcode = '23514';
  end if;
  if not exists (select 1 from public.circle_editors where circle_id = target_id and role = 'owner') then
    raise exception 'circle_requires_at_least_one_owner' using errcode = '23514';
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
    where e.circle_id = target_id and not coalesce(p.role = 'global_admin' or p.university_id = target_university, false)
  ) then
    raise exception 'circle_editor_requires_university_access' using errcode = '23514';
  end if;
  return null;
end;
$$;

create constraint trigger circles_integrity after insert or update on public.circles
deferrable initially deferred for each row execute function public.circle_assert_integrity();

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'circle_grade_members', 'circle_affiliation_ratios', 'circle_tags',
    'circle_links', 'circle_notices', 'circle_editors'
  ] loop
    execute format('create trigger %I before insert or update or delete on public.%I for each row execute function public.circle_lock_parent()', table_name || '_10_lock', table_name);
    execute format('create constraint trigger %I after insert or update or delete on public.%I deferrable initially deferred for each row execute function public.circle_assert_integrity()', table_name || '_integrity', table_name);
  end loop;
end;
$$;

-- A retired affiliation may remain on an existing row, but cannot be newly selected.
create function public.circle_check_active_affiliation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.affiliation_id is null then return new; end if;
  if tg_op = 'UPDATE' then
    if new.affiliation_id is not distinct from old.affiliation_id then return new; end if;
  end if;
  if not exists (select 1 from public.academic_affiliations where id = new.affiliation_id and is_active) then
    raise exception 'circle_affiliation_not_active' using errcode = '23514';
  end if;
  return new;
end;
$$;
create trigger circle_affiliation_ratios_20_active before insert or update on public.circle_affiliation_ratios
for each row execute function public.circle_check_active_affiliation();

-- Explicit grants: no anonymous writes, TRUNCATE, or client-callable internal triggers.
do $$
declare table_name text;
begin
  foreach table_name in array array[
    'circles', 'academic_affiliations', 'circle_grade_members', 'circle_affiliation_ratios',
    'circle_tags', 'circle_links', 'circle_notices', 'circle_editors'
  ] loop
    execute format('alter table public.%I enable row level security', table_name);
    execute format('revoke all on public.%I from public, anon, authenticated', table_name);
    execute format('grant select, insert, update, delete on public.%I to authenticated, service_role', table_name);
  end loop;
end;
$$;

create policy circles_read on public.circles for select to authenticated
using (public.can_read_circle(id));
create policy circles_create on public.circles for insert to authenticated
with check (public.is_global_admin());
create policy circles_edit on public.circles for update to authenticated
using (public.can_edit_circle(id)) with check (public.can_edit_circle(id));
create policy circles_delete on public.circles for delete to authenticated
using (public.is_global_admin());

create policy academic_affiliations_read on public.academic_affiliations for select to authenticated
using (public.can_access_university(university_id));
create policy academic_affiliations_admin_insert on public.academic_affiliations for insert to authenticated
with check (public.is_global_admin());
create policy academic_affiliations_admin_update on public.academic_affiliations for update to authenticated
using (public.is_global_admin()) with check (public.is_global_admin());
create policy academic_affiliations_admin_delete on public.academic_affiliations for delete to authenticated
using (public.is_global_admin());

create policy circle_editors_read on public.circle_editors for select to authenticated
using (public.can_edit_circle(circle_id));
create policy circle_editors_insert on public.circle_editors for insert to authenticated
with check (public.can_manage_circle_editors(circle_id));
create policy circle_editors_update on public.circle_editors for update to authenticated
using (public.can_manage_circle_editors(circle_id)) with check (public.can_manage_circle_editors(circle_id));
create policy circle_editors_delete on public.circle_editors for delete to authenticated
using (public.can_manage_circle_editors(circle_id));

do $$
declare table_name text;
begin
  foreach table_name in array array[
    'circle_grade_members', 'circle_affiliation_ratios', 'circle_tags', 'circle_links', 'circle_notices'
  ] loop
    execute format('create policy %I on public.%I for select to authenticated using (public.can_read_circle(circle_id))', table_name || '_read', table_name);
    execute format('create policy %I on public.%I for insert to authenticated with check (public.can_edit_circle(circle_id))', table_name || '_insert', table_name);
    execute format('create policy %I on public.%I for update to authenticated using (public.can_edit_circle(circle_id)) with check (public.can_edit_circle(circle_id))', table_name || '_update', table_name);
    execute format('create policy %I on public.%I for delete to authenticated using (public.can_edit_circle(circle_id))', table_name || '_delete', table_name);
  end loop;
end;
$$;

revoke all on function public.circle_normalize_text() from public, anon, authenticated;
revoke all on function public.circle_protect_record() from public, anon, authenticated;
revoke all on function public.circle_protect_affiliation() from public, anon, authenticated;
revoke all on function public.circle_lock_parent() from public, anon, authenticated;
revoke all on function public.circle_initialize_grades() from public, anon, authenticated;
revoke all on function public.circle_assert_integrity() from public, anon, authenticated;
revoke all on function public.circle_check_active_affiliation() from public, anon, authenticated;
revoke all on function public.can_edit_circle(uuid) from public, anon;
revoke all on function public.can_manage_circle_editors(uuid) from public, anon;
revoke all on function public.can_read_circle(uuid) from public, anon;
grant execute on function public.can_edit_circle(uuid) to authenticated;
grant execute on function public.can_manage_circle_editors(uuid) to authenticated;
grant execute on function public.can_read_circle(uuid) to authenticated;

commit;
