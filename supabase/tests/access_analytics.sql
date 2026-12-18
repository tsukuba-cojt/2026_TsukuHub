\set ON_ERROR_STOP on

begin;

-- Anonymous collection succeeds without granting direct table access.
set local role anon;
select public.analytics_record_event(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  'home', 'page_view', null
);

do $$
begin
  begin
    perform 1 from public.analytics_events;
    raise exception 'anonymous raw analytics read unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;

  begin
    perform public.analytics_record_event(
      'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      '/private?email=person@example.test', 'page_view', null
    );
    raise exception 'unclassified page unexpectedly accepted';
  exception when check_violation then
    null;
  end;

  begin
    perform public.admin_analytics_summary(7);
    raise exception 'anonymous summary read unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

reset role;
do $$
begin
  if not exists (
    select 1 from public.analytics_events
    where event_id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
      and visitor_id = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
      and page = 'home' and event = 'page_view'
  ) then
    raise exception 'anonymous event was not recorded';
  end if;
end;
$$;

rollback;
