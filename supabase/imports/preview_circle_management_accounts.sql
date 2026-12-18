-- SQL Editorでpostgresとして実行。筑波大学の団体情報と発行状況を確認する読み取り専用SQLです。
select
  u.slug as university_slug,
  c.name as circle_name,
  c.research_key,
  c.status as circle_status,
  a.account_name,
  case
    when a.circle_id is not null then '発行済み'
    when u.status <> 'active' then '大学が非アクティブ'
    when nullif(btrim(c.research_key), '') is null then '調査キーなし'
    else '発行対象'
  end as account_status
from public.circles c
join public.universities u on u.id = c.university_id
left join circle_auth.accounts a on a.circle_id = c.id
where u.slug = 'tsukuba'
order by u.slug, c.name, c.id;
