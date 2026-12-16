begin;

-- 年度ごとに保存しつつ、同じアップロードの履歴をまとめて取得する。
-- 過去の履歴には元のアップロードを復元する情報がないため、NULLを維持する。
alter table public.timetable_histories
  add column submission_id uuid,
  drop constraint timetable_histories_guest_digest_share_public_key,
  add unique (guest_digest, share_public, submission_id);

create index timetable_histories_submission_id_idx
  on public.timetable_histories (submission_id) where submission_id is not null;

drop function public.contribute_guest_timetables(uuid, jsonb, boolean);

create function public.contribute_guest_timetables(target_university uuid, submissions jsonb, publish_timetable boolean,
  target_submission_id uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
declare
  entry jsonb;
  saved_submission_id uuid := coalesce(target_submission_id, gen_random_uuid());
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

    -- 提出が別でも、同じ年度・科目・評定は集計上の重複排除に使う。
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
      university_id, owner_id, guest_digest, submission_id, use_for_statistics, share_public, display_name,
      department, major, admission_year, academic_year, student_year_label, track_label, earned_units
    ) values (
      target_university, null, fingerprint, saved_submission_id, true, publish_timetable is true,
      (entry->>'track_label') || ' ' || (entry->>'student_year_label'),
      entry->>'department', entry->>'major', (entry->>'admission_year')::integer,
      (entry->>'academic_year')::integer, entry->>'student_year_label',
      entry->>'track_label', (entry->>'earned_units')::numeric
    ) on conflict (guest_digest, share_public, submission_id) do nothing returning id into new_id;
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

revoke all on function public.contribute_guest_timetables(uuid, jsonb, boolean, uuid) from public, authenticated;
grant execute on function public.contribute_guest_timetables(uuid, jsonb, boolean, uuid) to anon;

commit;
