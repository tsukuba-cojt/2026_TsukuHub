begin;

-- 既存の非公開履歴は集計に加えない。掲載を選び直しても別の投稿を公開に変更しない。
alter table public.timetable_histories
  add column use_for_statistics boolean not null default false,
  drop constraint timetable_history_source,
  drop constraint timetable_histories_guest_digest_key,
  add unique (guest_digest, share_public);

update public.timetable_histories set use_for_statistics = true where owner_id is null;
alter table public.timetable_histories add constraint timetable_history_source check (
  (owner_id is not null and guest_digest is null) or
  (owner_id is null and guest_digest is not null and use_for_statistics)
);

-- 旧版の常時掲載する関数を廃止し、掲載可否の明示を必須にする。
drop function public.contribute_guest_timetables(uuid, jsonb);

-- テーブルの直接操作権限は付与しない。全年度を1トランザクションで登録する。
create function public.contribute_guest_timetables(target_university uuid, submissions jsonb, publish_timetable boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  new_id uuid;
  fingerprint bytea;
begin
  if not public.is_public_university_feature(target_university, 'graduation_checker') then
    raise exception 'graduation_checker_unavailable' using errcode = '42501';
  end if;
  if submissions is null or jsonb_typeof(submissions) <> 'array'
     or jsonb_array_length(submissions) not between 1 and 30
     or octet_length(submissions::text) > 4000000 then
    raise exception 'invalid_submissions';
  end if;

  for entry in select jsonb_array_elements(submissions) loop
    if jsonb_typeof(entry->'courses') is distinct from 'array'
       or jsonb_array_length(entry->'courses') not between 1 and 3000
       or char_length(entry->>'department') not between 1 and 100
       or char_length(entry->>'major') > 150
       or char_length(entry->>'track_label') > 200
       or char_length(entry->>'student_year_label') > 40
       or (entry->>'earned_units')::numeric not between 0 and 1000
       or exists (
         select 1 from jsonb_array_elements(entry->'courses') c
         where char_length(c->>'course_code') > 64
           or char_length(c->>'course_name') not between 1 and 300
           or c->>'grade' is null or (c->>'credits')::numeric not between 0 and 100
           or octet_length(c::text) > 4096
       ) then
      raise exception 'invalid_timetable';
    end if;

    -- 同一年度の同じ成績を再送しても、時間割の行順やコマ数で標本を増やさない。
    select sha256(convert_to(jsonb_build_array(
      target_university, entry->>'department', entry->>'major',
      entry->>'admission_year', entry->>'academic_year',
      jsonb_agg(distinct item order by item)
    )::text, 'UTF8')) into fingerprint
    from (
      select jsonb_build_array(c->>'course_code', c->>'grade') as item
      from jsonb_array_elements(entry->'courses') c
    ) grades;

    insert into public.timetable_histories (
      university_id, owner_id, guest_digest, use_for_statistics, share_public, display_name,
      department, major, admission_year, academic_year, student_year_label, track_label, earned_units
    ) values (
      target_university, null, fingerprint, true, publish_timetable is true,
      (entry->>'track_label') || ' ' || (entry->>'student_year_label'),
      entry->>'department', entry->>'major', (entry->>'admission_year')::integer,
      (entry->>'academic_year')::integer, entry->>'student_year_label',
      entry->>'track_label', (entry->>'earned_units')::numeric
    ) on conflict (guest_digest, share_public) do nothing returning id into new_id;
    if new_id is null then continue; end if;

    insert into public.timetable_history_courses (
      history_id, course_code, course_name, credits, grade, academic_year,
      semester, schedule, instructor, category, module_key, day_of_week, period, special_type
    )
    select new_id, c.course_code, c.course_name, c.credits, c.grade, (entry->>'academic_year')::integer,
      c.semester, c.schedule, c.instructor, c.category, c.module_key, c.day_of_week, c.period, c.special_type
    from jsonb_to_recordset(entry->'courses') as c(
      course_code text, course_name text, credits numeric, grade text, semester text,
      schedule text, instructor text, category text, module_key text, day_of_week text,
      period integer, special_type text
    );
  end loop;
end;
$$;

revoke all on function public.contribute_guest_timetables(uuid, jsonb, boolean) from public, authenticated;
grant execute on function public.contribute_guest_timetables(uuid, jsonb, boolean) to anon;

-- ゲストが掲載設定を変えて再送した場合も同一の成績は1件として集計する。
create or replace view public.course_learning_stats
with (security_invoker = false, security_barrier = true)
as
with distinct_courses as (
  select distinct
    coalesce(encode(histories.guest_digest, 'hex'), histories.id::text) as history_id,
    histories.university_id,
    courses.course_code,
    courses.grade
  from public.timetable_history_courses courses
  join public.timetable_histories histories on histories.id = courses.history_id
  where (histories.share_public or histories.use_for_statistics)
    and courses.grade is not null
    and public.can_read_course_insights(histories.university_id, 'courses')
)
select
  university_id,
  course_code,
  count(*) as sample_count,
  count(*) filter (where grade in ('A+', 'A', 'B', 'C', 'P', '認')) as passed_count,
  count(*) filter (where grade = 'A+') as a_plus_count,
  count(*) filter (where grade = 'A') as a_count,
  count(*) filter (where grade = 'B') as b_count,
  count(*) filter (where grade = 'C') as c_count,
  count(*) filter (where grade = 'D') as d_count,
  count(*) filter (where grade = 'F') as f_count,
  count(*) filter (where grade = 'P') as p_count,
  count(*) filter (where grade = '認') as recognized_count
from distinct_courses
group by university_id, course_code
having count(*) >= 10;

commit;
