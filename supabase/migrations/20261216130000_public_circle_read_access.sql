begin;

create function public.is_public_circle(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.circles c
    join public.universities u on u.id = c.university_id
    where c.id = target_circle_id and c.status = 'published' and u.status = 'active'
  );
$$;

revoke all on function public.is_public_circle(uuid) from public;
grant execute on function public.is_public_circle(uuid) to anon;

revoke all on public.circles, public.circle_grade_members,
  public.circle_affiliation_ratios, public.circle_tags, public.circle_links,
  public.circle_notices, public.circle_editors from anon;

grant select (id, university_id, name, category, organization_type, description,
  members_count, activity_days, activity_time, activity_place, fee_description,
  image_storage_path, atmosphere_description, additional_info, status)
  on public.circles to anon;
grant select (circle_id, grade, program, count) on public.circle_grade_members to anon;
grant select (circle_id, program, name_snapshot, percent, position) on public.circle_affiliation_ratios to anon;
grant select (circle_id, kind, name, position) on public.circle_tags to anon;
grant select (circle_id, label, url, position) on public.circle_links to anon;
grant select (circle_id, notice_date, title, body) on public.circle_notices to anon;

create policy circles_guest_read on public.circles
  for select to anon using (public.is_public_circle(id));
create policy circle_grade_members_guest_read on public.circle_grade_members
  for select to anon using (public.is_public_circle(circle_id));
create policy circle_affiliation_ratios_guest_read on public.circle_affiliation_ratios
  for select to anon using (public.is_public_circle(circle_id));
create policy circle_tags_guest_read on public.circle_tags
  for select to anon using (public.is_public_circle(circle_id));
create policy circle_links_guest_read on public.circle_links
  for select to anon using (public.is_public_circle(circle_id));
create policy circle_notices_guest_read on public.circle_notices
  for select to anon using (public.is_public_circle(circle_id));

-- Keep platform administration available; club editors use provisioned accounts.
create or replace function public.can_edit_circle(target_circle_id uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select auth.uid() is not null and exists (
    select 1 from public.circles c where c.id = target_circle_id
      and public.can_access_university(c.university_id)
      and (public.is_global_admin() or exists (
        select 1 from public.circle_editors e
        join auth.users u on u.id = e.user_id
        where e.circle_id = c.id and e.user_id = auth.uid()
          and u.raw_app_meta_data->>'account_type' = 'circle'
      ))
  );
$$;

commit;
