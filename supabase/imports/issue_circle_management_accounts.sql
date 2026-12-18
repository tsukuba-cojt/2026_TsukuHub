-- SQL Editorでpostgresとして実行。筑波大学の未発行団体に1回につき最大25件発行します。
-- initial_passwordは発行時だけ返ります。各回の結果を保存してから再実行してください。
with targets as materialized (
  select u.slug as university_slug, c.name as circle_name, c.research_key
  from public.circles c
  join public.universities u on u.id = c.university_id
  where u.slug = 'tsukuba'
    and u.status = 'active'
    and nullif(btrim(c.research_key), '') is not null
    and not exists (select 1 from circle_auth.accounts a where a.circle_id = c.id)
  order by u.slug, c.research_key, c.id
  limit 25
  for update of c
)
select
  t.university_slug,
  t.circle_name,
  t.research_key,
  issued.account_name,
  issued.initial_password
from targets t
cross join lateral public.issue_circle_management_account(t.university_slug, t.research_key) issued
order by t.university_slug, t.research_key;
