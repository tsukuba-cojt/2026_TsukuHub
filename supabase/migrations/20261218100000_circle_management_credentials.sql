begin;

create schema circle_auth;
revoke all on schema circle_auth from public, anon, authenticated, service_role;

create table circle_auth.accounts (
  circle_id uuid primary key references public.circles(id) on delete cascade,
  account_name text not null unique check (account_name ~ '^[a-z0-9][a-z0-9_-]{2,31}$'),
  password_hash text not null,
  failed_attempts integer not null default 0,
  retry_after timestamptz
);

create table circle_auth.sessions (
  token_hash bytea primary key,
  circle_id uuid not null references circle_auth.accounts(circle_id) on delete cascade,
  expires_at timestamptz not null
);
create index circle_auth_sessions_circle on circle_auth.sessions(circle_id);

alter table circle_auth.accounts enable row level security;
alter table circle_auth.sessions enable row level security;
revoke all on all tables in schema circle_auth from public, anon, authenticated, service_role;

-- Import issued and assigned accounts with compatible Supabase Auth bcrypt hashes.
insert into circle_auth.accounts (circle_id, account_name, password_hash)
select c.id, p.account_name, u.encrypted_password
from public.circle_account_provisions p
join public.circles c on c.id = p.circle_id
  and c.university_id = p.university_id and c.research_key = p.research_key
join public.circle_editors e on e.circle_id = c.id and e.user_id = p.user_id and e.role = 'owner'
join auth.users u on u.id = e.user_id and u.email = p.email and u.email_confirmed_at is not null
where u.raw_app_meta_data->>'account_type' = 'circle'
  and u.raw_app_meta_data->>'circle_account_key' = p.research_key
  and (u.banned_until is null or u.banned_until <= now())
  and u.encrypted_password ~ '^[$]2a[$](1[0-6])[$][./A-Za-z0-9]{53}$';

-- The old dedicated Auth login must no longer authorize writes after a password reset.
create or replace function public.can_edit_circle(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_global_admin() and exists (
    select 1 from public.circles c where c.id = target_circle_id
      and public.can_access_university(c.university_id)
  );
$$;
revoke execute on function public.prepare_circle_account(text, text, text, text) from service_role;

-- pgcrypto can be installed in extensions (Supabase) or public (older projects).
create function public.issue_circle_management_account(
  university_slug text, research_key text, replace_password boolean default false
)
returns table (account_name text, initial_password text)
language plpgsql set search_path = pg_catalog, extensions, public, pg_temp as $$
declare target uuid; login text; generated_password text; existing_name text;
begin
  select c.id into target
  from public.circles c join public.universities u on u.id = c.university_id
  where u.slug = $1 and u.status = 'active' and c.research_key = $2
  for update of c;
  if not found then raise exception 'circle_not_found'; end if;

  select a.account_name into existing_name from circle_auth.accounts a where a.circle_id = target;
  if existing_name is not null and not $3 then
    raise exception 'circle_account_already_exists' using errcode = '23505';
  end if;
  if existing_name is null and $3 then raise exception 'circle_account_not_found'; end if;

  select p.account_name into login
  from public.circle_account_provisions p join public.universities u on u.id = p.university_id
  where u.slug = $1 and p.research_key = $2;
  login := coalesce(existing_name, login, case
    when starts_with(lower($2), $1 || '-') then lower($2)
    else $1 || '-' || lower($2)
  end);
  if login !~ '^[a-z0-9][a-z0-9_-]{2,31}$' then
    login := 'circle-' || left(encode(digest($1 || ':' || $2, 'sha256'), 'hex'), 24);
  end if;
  generated_password := encode(gen_random_bytes(24), 'hex') || '!Aa1';
  insert into circle_auth.accounts (circle_id, account_name, password_hash)
  values (target, login, crypt(generated_password, gen_salt('bf', 12)))
  on conflict (circle_id) do update
  set password_hash = excluded.password_hash, failed_attempts = 0, retry_after = null;
  delete from circle_auth.sessions s where s.circle_id = target;
  return query select login, generated_password;
end;
$$;

create function public.sign_in_circle_management(university_slug text, login_name text, password text)
returns text
language plpgsql security definer set search_path = pg_catalog, extensions, public, pg_temp as $$
declare account circle_auth.accounts%rowtype; token text; attempted_at timestamptz;
begin
  if $3 is null or octet_length($3) not between 1 and 72 then return null; end if;
  select a.* into account
  from circle_auth.accounts a
  join public.circles c on c.id = a.circle_id
  join public.universities u on u.id = c.university_id
  where a.account_name = lower(btrim($2)) and u.slug = $1 and u.status = 'active'
  for update of a;
  if not found then return null; end if;

  attempted_at := clock_timestamp();
  if account.retry_after > attempted_at and account.failed_attempts >= 5 then return null; end if;
  if crypt($3, account.password_hash) is distinct from account.password_hash then
    update circle_auth.accounts a
    set failed_attempts = case when account.retry_after > attempted_at then account.failed_attempts + 1 else 1 end,
        retry_after = case when account.retry_after > attempted_at and account.failed_attempts < 4
          then account.retry_after else attempted_at + interval '15 minutes' end
    where a.circle_id = account.circle_id;
    return null;
  end if;

  update circle_auth.accounts set failed_attempts = 0, retry_after = null where circle_id = account.circle_id;
  delete from circle_auth.sessions s where s.circle_id = account.circle_id and s.expires_at <= attempted_at;
  token := encode(gen_random_bytes(32), 'hex');
  insert into circle_auth.sessions (token_hash, circle_id, expires_at)
  values (digest(token, 'sha256'), account.circle_id, attempted_at + interval '8 hours');
  return token;
end;
$$;

create function public.read_circle_management_session(session_token text, university_slug text)
returns jsonb
language sql stable security definer set search_path = pg_catalog, extensions, public, pg_temp as $$
  select jsonb_build_object('circles', case when u.slug = $2
    then jsonb_build_array(jsonb_build_object('id', c.id, 'name', c.name, 'status', c.status, 'role', 'owner'))
    else '[]'::jsonb end)
  from circle_auth.sessions s
  join public.circles c on c.id = s.circle_id
  join public.universities u on u.id = c.university_id
  where s.token_hash = digest($1, 'sha256') and s.expires_at > now() and u.status = 'active';
$$;

create function public.end_circle_management_session(session_token text)
returns void
language sql security definer set search_path = pg_catalog, extensions, public, pg_temp as $$
  delete from circle_auth.sessions where token_hash = digest($1, 'sha256');
$$;

revoke all on function public.issue_circle_management_account(text,text,boolean)
  from public, anon, authenticated, service_role;
revoke all on function public.sign_in_circle_management(text,text,text),
  public.read_circle_management_session(text,text), public.end_circle_management_session(text)
  from public, anon, authenticated, service_role;
grant execute on function public.sign_in_circle_management(text,text,text),
  public.read_circle_management_session(text,text), public.end_circle_management_session(text) to service_role;

commit;
