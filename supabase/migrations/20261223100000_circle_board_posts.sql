begin;

-- サークル掲示板の投稿。作成はサークル管理者の専用セッションを持つ人だけが、
-- Edge Function circle-management-auth（サービスロール）経由で create_circle_board_post を呼んで行う。
-- 学生アカウントと anon には insert / update / delete の権限もポリシーも与えない。
create table public.circle_board_posts (
  id uuid primary key default gen_random_uuid(),
  circle_id uuid not null references public.circles(id) on delete cascade,
  university_id uuid not null references public.universities(id) on delete cascade,
  -- 投稿時点の団体名。クライアントの値は使わず、セッションの担当サークルから DB が入れる
  organization_name text not null check (char_length(organization_name) between 1 and 200),
  category text not null check (category in ('event', 'live', 'shinkan', 'recruit', 'notice')),
  title text not null check (char_length(btrim(title)) between 1 and 40),
  -- [{ "date": "YYYY-MM-DD", "startTime"?: "HH:MM", "endTime"?: "HH:MM" }]（日付順）
  schedules jsonb not null default '[]'
    check (jsonb_typeof(schedules) = 'array' and jsonb_array_length(schedules) <= 20),
  place text check (char_length(place) between 1 and 100),
  online_url text check (online_url ~ '^https?://[^[:space:]]+$' and char_length(online_url) <= 500),
  detail text check (char_length(detail) between 1 and 1000),
  related_urls text[] not null default '{}' check (cardinality(related_urls) <= 5),
  application_deadline date,
  -- TODO: 画像のアップロードは未実装。今は常に null
  image_storage_path text,
  created_at timestamptz not null default now()
);

create index circle_board_posts_university_created
  on public.circle_board_posts (university_id, created_at desc);
create index circle_board_posts_circle_created
  on public.circle_board_posts (circle_id, created_at desc);

alter table public.circle_board_posts enable row level security;
revoke all on public.circle_board_posts from public, anon, authenticated;
grant select on public.circle_board_posts to anon, authenticated;

-- 読み取りは circles と同じ条件にする。insert / update / delete のポリシーは作らない
create policy circle_board_posts_guest_read on public.circle_board_posts
  for select to anon using (public.is_public_circle(circle_id));
create policy circle_board_posts_read on public.circle_board_posts
  for select to authenticated using (public.can_read_circle(circle_id));

create function public.create_circle_board_post(session_token text, university_slug text, post jsonb)
returns uuid
language plpgsql security definer
set search_path = pg_catalog, extensions, public, pg_temp as $$
declare
  target_circle uuid;
  target_university uuid;
  circle_name text;
  post_category text;
  post_title text;
  post_place text;
  post_online_url text;
  post_detail text;
  post_related_urls text[];
  post_deadline date;
  post_schedules jsonb;
  slot jsonb;
  new_id uuid;
begin
  -- トークンの形式チェックと照合は save_circle_management_editor / read_circle_management_editor と同じ式
  if $1 is null or $1 !~ '^[a-f0-9]{64}$' then
    raise exception 'circle_board_session_invalid' using errcode = '28000';
  end if;
  select c.id, c.university_id, c.name into target_circle, target_university, circle_name
  from circle_auth.sessions s
  join public.circles c on c.id = s.circle_id
  join public.universities u on u.id = c.university_id
  where s.token_hash = digest($1, 'sha256') and s.expires_at > now()
    and u.status = 'active' and u.slug = $2
  for share of s;
  if not found then raise exception 'circle_board_session_invalid' using errcode = '28000'; end if;

  -- 同じサークルの投稿が同時に来ても上限を超えないよう、サークル単位で直列化する
  perform pg_advisory_xact_lock(hashtextextended('circle_board_posts:' || target_circle::text, 0));
  if (select count(*) from public.circle_board_posts p
      where p.circle_id = target_circle and p.created_at > now() - interval '24 hours') >= 20 then
    raise exception 'circle_board_rate_limited' using errcode = 'CB429';
  end if;

  if jsonb_typeof($3) is distinct from 'object' then
    raise exception 'circle_board_post_invalid' using errcode = '22023';
  end if;
  post_category := $3->>'category';
  post_title := btrim(coalesce($3->>'title', ''));
  post_place := nullif(btrim(coalesce($3->>'place', '')), '');
  post_online_url := nullif(btrim(coalesce($3->>'onlineUrl', '')), '');
  post_detail := nullif(btrim(coalesce($3->>'detail', '')), '');
  if post_category not in ('event', 'live', 'shinkan', 'recruit', 'notice') or post_title = '' then
    raise exception 'circle_board_post_invalid' using errcode = '22023';
  end if;

  -- 日程：形式を確かめてから日付順（同じ日は開始時刻順）に並べ替える
  if jsonb_typeof(coalesce($3->'schedules', '[]')) is distinct from 'array' then
    raise exception 'circle_board_post_invalid' using errcode = '22023';
  end if;
  for slot in select value from jsonb_array_elements(coalesce($3->'schedules', '[]')) loop
    if jsonb_typeof(slot) is distinct from 'object'
        or coalesce(slot->>'date', '') !~ '^\d{4}-\d{2}-\d{2}$'
        or coalesce(slot->>'startTime', '00:00') !~ '^([01]\d|2[0-3]):[0-5]\d$'
        or coalesce(slot->>'endTime', '00:00') !~ '^([01]\d|2[0-3]):[0-5]\d$'
        or (slot ? 'startTime' and slot ? 'endTime' and slot->>'endTime' < slot->>'startTime') then
      raise exception 'circle_board_post_invalid' using errcode = '22023';
    end if;
    perform (slot->>'date')::date; -- 存在しない日付（2026-02-30 など）はここで 22008 になる
  end loop;
  select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'date', value->>'date', 'startTime', value->>'startTime', 'endTime', value->>'endTime'))
    order by value->>'date', coalesce(value->>'startTime', '')), '[]')
  into post_schedules
  from jsonb_array_elements(coalesce($3->'schedules', '[]'));

  -- 関連リンク：http(s) の URL だけを受け付ける（javascript: などは拒否）
  if jsonb_typeof(coalesce($3->'relatedUrls', '[]')) is distinct from 'array'
      or exists (select 1 from jsonb_array_elements(coalesce($3->'relatedUrls', '[]')) e
        where jsonb_typeof(e) is distinct from 'string'
          or e #>> '{}' !~ '^https?://[^[:space:]]+$' or char_length(e #>> '{}') > 500) then
    raise exception 'circle_board_post_invalid' using errcode = '22023';
  end if;
  select coalesce(array_agg(e #>> '{}'), '{}') into post_related_urls
  from jsonb_array_elements(coalesce($3->'relatedUrls', '[]')) e;

  -- 申込締切は新歓・メンバー募集のときだけ保存する
  post_deadline := case when post_category in ('shinkan', 'recruit')
    then nullif($3->>'applicationDeadline', '')::date end;

  -- お知らせ以外は「日時 1 件以上」と「場所かオンライン URL」が必須
  if post_category <> 'notice'
      and (jsonb_array_length(post_schedules) = 0 or (post_place is null and post_online_url is null)) then
    raise exception 'circle_board_post_invalid' using errcode = '22023';
  end if;

  insert into public.circle_board_posts (
    circle_id, university_id, organization_name, category, title, schedules,
    place, online_url, detail, related_urls, application_deadline
  ) values (
    target_circle, target_university, circle_name, post_category, post_title, post_schedules,
    post_place, post_online_url, post_detail, post_related_urls, post_deadline
  ) returning id into new_id;
  return new_id;
end;
$$;

revoke all on function public.create_circle_board_post(text, text, jsonb)
  from public, anon, authenticated, service_role;
grant execute on function public.create_circle_board_post(text, text, jsonb) to service_role;

commit;
