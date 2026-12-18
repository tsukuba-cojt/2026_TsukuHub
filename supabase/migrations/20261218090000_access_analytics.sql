-- Anonymous, allowlisted usage data. No auth.users/profiles relation, raw URL, text or CSV.
create table public.analytics_events (
  event_id uuid primary key,
  visitor_id uuid not null,
  page text not null check (page in (
    'home','news','topics','career','career_articles','career_article','internships','internship','alumni','alumni_detail',
    'class_top','class_search','class_detail','class_review','class_guides','class_guide','graduation_check','graduation_result',
    'timetable','timetable_share','circle_search','circle_detail','circle_notices','circle_reviews',
    'life','cafeteria','cafeteria_review','housing','sharing','sharing_new','sharing_detail','sharing_activity','my_applications','circle_edit','other',
    'login','signup','contact','terms','privacy'
  )),
  event text not null,
  flow_id uuid,
  occurred_at timestamptz not null default clock_timestamp(),
  constraint analytics_event_payload check (
    (event = 'page_view' and flow_id is null)
    or (event = 'class_search_used' and page = 'class_search' and flow_id is null)
    or (event = 'circle_search_used' and page = 'circle_search' and flow_id is null)
    or (event in ('graduation_open','graduation_csv_selected','graduation_check_started') and page = 'graduation_check' and flow_id is not null)
    or (event = 'graduation_result_viewed' and page = 'graduation_result' and flow_id is not null)
  )
);
create unique index analytics_funnel_step_unique on public.analytics_events(visitor_id, flow_id, event) where flow_id is not null;
create index analytics_events_time_idx on public.analytics_events(occurred_at);
create index analytics_events_visitor_time_idx on public.analytics_events(visitor_id, occurred_at);
create index analytics_page_views_idx on public.analytics_events(occurred_at, visitor_id) where event = 'page_view';

alter table public.analytics_events enable row level security;
-- No direct reads/writes, including by administrators: access only via two bounded RPCs.
revoke all on public.analytics_events from public, anon, authenticated;

create function public.analytics_record_event(
  p_event_id uuid, p_visitor_id uuid, p_page text, p_event text, p_flow_id uuid default null
) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  if p_event_id is null or p_visitor_id is null
     or p_event_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or p_visitor_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or (p_flow_id is not null and p_flow_id::text !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$')
     or p_page is null or length(p_page) > 40 or p_event is null or length(p_event) > 40 then
    raise exception 'invalid analytics event' using errcode = '22023';
  end if;
  -- Serialize per browser; cap fast repeat submissions even with new event IDs.
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_visitor_id::text, 0));
  if (select count(*) from public.analytics_events
      where visitor_id = p_visitor_id and occurred_at >= clock_timestamp() - interval '1 minute') >= 120 then
    return;
  end if;
  insert into public.analytics_events(event_id, visitor_id, page, event, flow_id)
  values (p_event_id, p_visitor_id, p_page, p_event, p_flow_id)
  on conflict do nothing;
end;
$$;
revoke all on function public.analytics_record_event(uuid, uuid, text, text, uuid) from public;
grant execute on function public.analytics_record_event(uuid, uuid, text, text, uuid) to anon, authenticated;

create function public.admin_analytics_summary(p_days integer default 30) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  today date := (now() at time zone 'Asia/Tokyo')::date;
  first_day date;
  data jsonb;
begin
  if not public.is_global_admin() then
    raise exception 'admin access required' using errcode = '42501';
  end if;
  if p_days is null or p_days not in (7, 30, 90) then
    raise exception 'invalid analytics period' using errcode = '22023';
  end if;
  first_day := today - (p_days - 1);

  with recent as materialized (
    select *, (occurred_at at time zone 'Asia/Tokyo')::date as day
    from public.analytics_events
    where occurred_at >= ((today - (greatest(30, p_days) - 1))::timestamp at time zone 'Asia/Tokyo')
      and occurred_at <= now()
  ), selected as materialized (
    select * from recent where day >= first_day
  ), calendar as (
    select (first_day + n)::date as day from generate_series(0, p_days - 1) as n
  ), daily as (
    select day, count(*) as pv, count(distinct visitor_id) as uu
    from selected where event = 'page_view' group by day
  ), page_totals as (
    select page, count(*) as pv, count(distinct visitor_id) as uu
    from selected where event = 'page_view' group by page
  ), event_totals as (
    select event, count(*) as count from selected where event <> 'page_view' group by event
  ), first_visits as (
    select visitor_id, min((occurred_at at time zone 'Asia/Tokyo')::date) as day
    from public.analytics_events where event = 'page_view' and occurred_at <= now()
    group by visitor_id
  ), visits as (
    select distinct visitor_id, day from selected where event = 'page_view'
  ), retention as (
    select horizon as day, count(f.visitor_id) as eligible, count(v.visitor_id) as returned
    from (values (1), (7), (30)) as horizons(horizon)
    left join first_visits f on f.day >= first_day and f.day + horizon < today
    left join visits v on v.visitor_id = f.visitor_id and v.day = f.day + horizon
    group by horizon
  ), flows as (
    select visitor_id, flow_id,
      min(occurred_at) filter (where event = 'graduation_open') as opened,
      min(occurred_at) filter (where event = 'graduation_csv_selected') as csv,
      min(occurred_at) filter (where event = 'graduation_check_started') as checked,
      min(occurred_at) filter (where event = 'graduation_result_viewed') as result
    from selected where flow_id is not null
    group by visitor_id, flow_id
  ), funnel as (
    select count(*) filter (where opened is not null) as opened,
      count(*) filter (where opened <= csv) as csv,
      count(*) filter (where opened <= csv and csv <= checked) as checked,
      count(*) filter (where opened <= csv and csv <= checked and checked <= result) as result
    from flows
  )
  select jsonb_build_object(
    'from', first_day, 'to', today, 'days', p_days,
    'pv', (select count(*) from selected where event = 'page_view'),
    'uu', (select count(distinct visitor_id) from selected where event = 'page_view'),
    'dau', (select count(distinct visitor_id) from recent where event = 'page_view' and day = today),
    'wau', (select count(distinct visitor_id) from recent where event = 'page_view' and day >= today - 6),
    'mau', (select count(distinct visitor_id) from recent where event = 'page_view' and day >= today - 29),
    'daily', (select jsonb_agg(jsonb_build_object('date', c.day, 'pv', coalesce(d.pv, 0), 'uu', coalesce(d.uu, 0)) order by c.day)
              from calendar c left join daily d using (day)),
    'pages', coalesce((select jsonb_agg(to_jsonb(p) order by pv desc, page) from page_totals p), '[]'::jsonb),
    'events', coalesce((select jsonb_agg(to_jsonb(e) order by count desc, event) from event_totals e), '[]'::jsonb),
    'retention', (select jsonb_agg(jsonb_build_object('day', day, 'eligible', eligible, 'returned', returned,
                       'rate', case when eligible > 0 then round(100.0 * returned / eligible, 1) else null end) order by day) from retention),
    'funnel', (select jsonb_build_array(
      jsonb_build_object('event', 'graduation_open', 'count', opened),
      jsonb_build_object('event', 'graduation_csv_selected', 'count', csv),
      jsonb_build_object('event', 'graduation_check_started', 'count', checked),
      jsonb_build_object('event', 'graduation_result_viewed', 'count', result)
    ) from funnel)
  ) into data;
  return data;
end;
$$;
revoke all on function public.admin_analytics_summary(integer) from public, anon;
grant execute on function public.admin_analytics_summary(integer) to authenticated;

-- Private Realtime topic. Publishers join with presence.enabled=false and can
-- only write their own presence. Only a global admin can receive the state.
create policy analytics_presence_publish on realtime.messages
  for insert to anon, authenticated
  with check ((select realtime.topic()) = 'tsukuhub:analytics:presence:v1' and extension = 'presence');
create policy analytics_presence_admin_read on realtime.messages
  for select to authenticated
  using ((select realtime.topic()) = 'tsukuhub:analytics:presence:v1' and extension = 'presence' and (select public.is_global_admin()));

-- Restrictive policies keep analytics private even if another permissive policy
-- is introduced for other feature topics. Other topics are unaffected.
create policy analytics_presence_anon_read_boundary on realtime.messages
  as restrictive for select to anon
  using ((select realtime.topic()) is distinct from 'tsukuhub:analytics:presence:v1');
create policy analytics_presence_auth_read_boundary on realtime.messages
  as restrictive for select to authenticated
  using ((select realtime.topic()) is distinct from 'tsukuhub:analytics:presence:v1'
    or (extension = 'presence' and (select public.is_global_admin())));
create policy analytics_presence_write_boundary on realtime.messages
  as restrictive for insert to anon, authenticated
  with check ((select realtime.topic()) is distinct from 'tsukuhub:analytics:presence:v1' or extension = 'presence');
