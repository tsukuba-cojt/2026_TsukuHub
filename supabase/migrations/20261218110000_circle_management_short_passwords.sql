begin;

create or replace function public.issue_circle_management_account(
  university_slug text, research_key text, replace_password boolean default false
)
returns table (account_name text, initial_password text)
language plpgsql set search_path = pg_catalog, extensions, public, pg_temp as $$
declare
  target uuid;
  login text;
  generated_password text;
  existing_name text;
  password_alphabet constant text := '23456789abcdefghijkmnpqrstuvwxyz';
  random_bytes bytea := gen_random_bytes(12);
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
  -- The 32-character alphabet uses five random bits per character.
  select string_agg(substr(password_alphabet, 1 + (get_byte(random_bytes, position) & 31), 1), '' order by position)
  into generated_password
  from generate_series(0, octet_length(random_bytes) - 1) as positions(position);
  insert into circle_auth.accounts (circle_id, account_name, password_hash)
  values (target, login, crypt(generated_password, gen_salt('bf', 12)))
  on conflict (circle_id) do update
  set password_hash = excluded.password_hash, failed_attempts = 0, retry_after = null;
  delete from circle_auth.sessions s where s.circle_id = target;
  return query select login, generated_password;
end;
$$;

commit;
