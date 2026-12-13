begin;

grant select (
  id, university_id, name, category, organization_type, description, members_count,
  activity_days, activity_time, activity_place, fee_description, image_storage_path,
  atmosphere_description, additional_info, status
) on public.circles to anon;
grant select (circle_id, program, grade, count) on public.circle_grade_members to anon;
grant select (circle_id, program, name_snapshot, percent, position) on public.circle_affiliation_ratios to anon;
grant select (circle_id, kind, name, position) on public.circle_tags to anon;
grant select (circle_id, label, url, position) on public.circle_links to anon;
grant select (circle_id, notice_date, title, body) on public.circle_notices to anon;

create policy circles_public_read on public.circles for select to anon
using (
  status = 'published' and exists (
    select 1 from public.universities u where u.id = circles.university_id and u.status = 'active'
  )
);

do $$
declare
  table_name text;
begin
  foreach table_name in array array[
    'circle_grade_members', 'circle_affiliation_ratios', 'circle_tags', 'circle_links', 'circle_notices'
  ] loop
    execute format(
      'create policy %1$I on public.%2$I for select to anon
       using (exists (select 1 from public.circles c where c.id = %2$I.circle_id and c.status = ''published''))',
      table_name || '_public_read', table_name
    );
  end loop;
end;
$$;

commit;
