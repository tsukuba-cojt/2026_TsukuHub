import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const limits = {
  name: 50, description: 300, activity_days: 50, activity_time: 100,
  activity_place: 50, fee_description: 300, atmosphere_description: 500, additional_info: 1000,
};
const enums = {
  category: ['culture', 'sports', 'academic', 'volunteer', null],
  organization_type: ['recognized', 'unrecognized', null],
  activity_status: ['active', 'paused', 'disbanded', 'unknown'],
};
const isUrl = (value) => {
  try {
    return typeof value === 'string' && !/\s/.test(value)
      && ['http:', 'https:'].includes(new URL(value).protocol);
  } catch { return false; }
};
const isDate = (value) => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;

export function validateCircleResearch(file) {
  if (file?.schema_version !== 2 || !/^[a-z][a-z0-9-]*$/.test(file.university_slug ?? '')
    || !Array.isArray(file.circles) || file.circles.length === 0) {
    throw new Error('Expected a nonempty schema_version 2 circle research file.');
  }
  const keys = new Set();
  const names = new Set();
  for (const c of file.circles) {
    const fail = (field) => { throw new Error(`${c?.research_key ?? 'unknown'}: invalid ${field}`); };
    if (!c || typeof c.research_key !== 'string' || !c.research_key.trim()
      || c.research_key !== c.research_key.trim() || keys.has(c.research_key)) fail('research_key');
    keys.add(c.research_key);
    for (const [field, max] of Object.entries(limits)) {
      if (!(field in c) || (c[field] !== null && (typeof c[field] !== 'string'
        || [...c[field]].length > max))) fail(field);
    }
    if (!c.name?.trim() || c.name !== c.name.trim()) fail('name');
    const name = c.name.toLowerCase();
    if (names.has(name)) fail('duplicate name (review before importing)');
    names.add(name);
    if (c.description !== null && !c.description.trim()) fail('description');
    for (const [field, values] of Object.entries(enums)) if (!values.includes(c[field])) fail(field);
    if (c.members_count !== null && (!Number.isInteger(c.members_count)
      || c.members_count < 0 || c.members_count > 2147483647)) fail('members_count');
    for (const kind of ['feature', 'atmosphere']) {
      const tags = c.tags?.[kind];
      if (!Array.isArray(tags) || tags.length > 10 || new Set(tags).size !== tags.length) fail(`tags.${kind}`);
      for (const tag of tags) if (typeof tag !== 'string' || !tag.trim() || tag !== tag.trim()
        || [...tag].length > 30 || tag.startsWith('#')) fail(`tags.${kind}`);
    }
    if (!Array.isArray(c.links)) fail('links');
    for (const l of c.links) if (!l || typeof l.label !== 'string' || !l.label.trim()
      || [...l.label].length > 100 || !isUrl(l.url)) fail('links');
    // The supplied 290-circle file has no grade/affiliation/notice rows.
    // Reject future nonempty arrays instead of silently losing information.
    for (const field of ['grade_members', 'affiliation_ratios', 'notices']) {
      if (!Array.isArray(c[field]) || c[field].length !== 0) fail(`${field}: requires a separate import mapping`);
    }
    for (const field of ['aliases', 'review_notes']) {
      if (!Array.isArray(c[field]) || c[field].some(v => typeof v !== 'string')) fail(field);
    }
    for (const field of ['organization_type_original', 'tsukuba_relationship']) {
      if (c[field] !== null && typeof c[field] !== 'string') fail(field);
    }
    if (c.last_activity_on !== null && !isDate(c.last_activity_on)) fail('last_activity_on');
    if (!Array.isArray(c.sources) || !c.sources.length) fail('sources');
    for (const s of c.sources) {
      if (!s || !isUrl(s.url) || !isDate(s.checked_on)
        || (s.information_year !== null && !Number.isInteger(s.information_year))
        || !Array.isArray(s.supports) || s.supports.some(v => typeof v !== 'string')
        || (s.note != null && typeof s.note !== 'string')) fail('sources');
    }
    if (JSON.stringify(c).includes('\\u0000')) fail('NUL character');
  }
  return file;
}

export function generateCircleImportSql(input) {
  const file = validateCircleResearch(input);
  const json = JSON.stringify(file);
  const hash = createHash('sha256').update(json).digest('hex');
  let delimiter = `$circle_data_${hash.slice(0, 16)}$`;
  while (json.includes(delimiter)) delimiter = delimiter.slice(0, -1) + '_$';
  // Prevent external text from terminating the surrounding DO block, too.
  let block = '$circle_import$';
  while (json.includes(block)) block = block.slice(0, -1) + '_$';
  return `-- Generated from validated schema_version 2 JSON. UTF-8.
-- Source SHA-256 (canonical JSON): ${hash}
-- Expected candidates: ${file.circles.length}.
-- Requires 20261211100000_circle_owner_optional.sql. Owner accounts are not required.
-- Run as postgres in Supabase SQL Editor. No account creation or publication.
-- INSERT only: no persistent schema, policy, grant, account or existing-data changes.
-- Preflight stops before any INSERT if required documented tables/columns are absent.
-- Existing research keys are skipped together with ALL of their child rows.
begin;

do ${block}
declare
  payload jsonb := ${delimiter}${json}${delimiter}::jsonb;
  target_university uuid;
  item jsonb;
  inserted_id uuid;
  inserted_count integer := 0;
  skipped_count integer := 0;
  draft_count integer := 0;
  archived_count integer := 0;
  tag_count integer := 0;
  link_count integer := 0;
  affected integer;
  missing_columns text;
begin
  select string_agg(required.table_name || '.' || required.column_name, ', ')
    into missing_columns
    from (values
      ('universities', 'id'), ('universities', 'slug'),
      ('circles', 'id'), ('circles', 'university_id'), ('circles', 'research_key'),
      ('circles', 'name'), ('circles', 'category'), ('circles', 'organization_type'),
      ('circles', 'description'), ('circles', 'members_count'), ('circles', 'activity_status'),
      ('circles', 'activity_days'), ('circles', 'activity_time'), ('circles', 'activity_place'),
      ('circles', 'fee_description'), ('circles', 'atmosphere_description'),
      ('circles', 'additional_info'), ('circles', 'status'),
      ('circle_tags', 'circle_id'), ('circle_tags', 'kind'),
      ('circle_tags', 'name'), ('circle_tags', 'position'),
      ('circle_links', 'circle_id'), ('circle_links', 'label'),
      ('circle_links', 'url'), ('circle_links', 'position')
    ) as required(table_name, column_name)
    where not exists (select 1 from information_schema.columns existing
      where existing.table_schema = 'public'
        and existing.table_name = required.table_name and existing.column_name = required.column_name);
  if missing_columns is not null then
    raise exception 'DB differs from docs/circle-data-model.md. Missing columns: %. No data was inserted.', missing_columns;
  end if;

  -- Fail on a wrong project/missing university instead of silently inserting zero rows.
  select id into strict target_university from public.universities
    where slug = payload->>'university_slug';
  -- Serialize imports and prevent concurrent edits during duplicate checking/insertion.
  lock table public.circles in share row exclusive mode;

  for item in select value from jsonb_array_elements(payload->'circles') loop
    if exists (select 1 from public.circles
      where university_id = target_university and research_key = item->>'research_key') then
      skipped_count := skipped_count + 1;
      continue;
    end if;
    if exists (select 1 from public.circles
      where university_id = target_university and lower(btrim(name)) = lower(btrim(item->>'name'))) then
      raise exception 'Possible duplicate circle name: % (key %). Review before importing.',
        item->>'name', item->>'research_key';
    end if;

    insert into public.circles (
      university_id, research_key, name, category, organization_type, description,
      members_count, activity_status, activity_days, activity_time, activity_place,
      fee_description, atmosphere_description, additional_info, status
    ) values (
      target_university, item->>'research_key', item->>'name', item->>'category',
      item->>'organization_type', nullif(btrim(item->>'description'), ''),
      (item->>'members_count')::integer, item->>'activity_status',
      nullif(btrim(item->>'activity_days'), ''), nullif(btrim(item->>'activity_time'), ''),
      nullif(btrim(item->>'activity_place'), ''), nullif(btrim(item->>'fee_description'), ''),
      nullif(btrim(item->>'atmosphere_description'), ''), nullif(btrim(item->>'additional_info'), ''),
      case when item->>'activity_status' = 'disbanded' then 'archived' else 'draft' end
    ) returning id into inserted_id;

    insert into public.circle_tags (circle_id, kind, name, position)
    select inserted_id, kinds.kind, tags.name, (tags.position - 1)::integer
      from (values ('feature'), ('atmosphere')) as kinds(kind)
      cross join lateral jsonb_array_elements_text(item->'tags'->kinds.kind)
        with ordinality as tags(name, position);
    get diagnostics affected = row_count;
    tag_count := tag_count + affected;

    insert into public.circle_links (circle_id, label, url, position)
    select inserted_id, links.data->>'label', links.data->>'url', (links.position - 1)::integer
      from jsonb_array_elements(item->'links') with ordinality as links(data, position);
    get diagnostics affected = row_count;
    link_count := link_count + affected;

    inserted_count := inserted_count + 1;
    if item->>'activity_status' = 'disbanded' then archived_count := archived_count + 1;
    else draft_count := draft_count + 1;
    end if;
  end loop;

  raise notice 'Circle import: candidates=%, inserted=%, skipped=%, draft=%, archived=%, tags=%, links=%',
    jsonb_array_length(payload->'circles'), inserted_count, skipped_count,
    draft_count, archived_count, tag_count, link_count;
end;
${block};

commit;
`;
}

export function generateCircleDeleteSql(input, { previewOnly = false } = {}) {
  const file = validateCircleResearch(input);
  const json = JSON.stringify(file);
  const hash = createHash('sha256').update(json).digest('hex');
  let literal = `$circle_delete_data_${hash.slice(0, 16)}$`;
  while (json.includes(literal)) literal = literal.slice(0, -1) + '_$';
  let block = '$circle_delete_check$';
  while (json.includes(block)) block = block.slice(0, -1) + '_$';
  return `-- ${previewOnly ? 'PREVIEW ONLY: no data is deleted.' : 'DELETE the unchanged test data identified below.'}
-- Source SHA-256 (canonical JSON): ${hash}
-- Requires the account-provisioning migration and matches unchanged imported values.
-- Matches only unchanged rows imported from the supplied ${file.circles.length} research keys.
-- This is not an import-batch rollback: the original INSERT did not record a batch ID.
-- Run the preview first. The DELETE script independently repeats all checks.
-- Run as postgres in Supabase SQL Editor. No schema/account changes.
begin;

-- Freeze imported content while selecting targets. Accounts themselves are retained.
lock table public.circles, public.circle_tags, public.circle_links,
  public.circle_editors, public.circle_grade_members
  in share row exclusive mode;

create temporary table circle_delete_candidates (
  id uuid primary key, research_key text, name text, eligible boolean not null,
  reason text not null
) on commit drop;
alter table pg_temp.circle_delete_candidates enable row level security;

do ${block}
declare
  payload jsonb := ${literal}${json}${literal}::jsonb;
  target_university uuid;
  fk record;
  predicate text;
begin
  select id into strict target_university from public.universities
    where slug = payload->>'university_slug';

  insert into circle_delete_candidates (id, research_key, name, eligible, reason)
  select c.id, c.research_key, c.name, false, 'modified_or_has_editors'
  from public.circles c
  join jsonb_array_elements(payload->'circles') item on item->>'research_key' = c.research_key
  where c.university_id = target_university;

  -- Also block new foreign-key references to any candidate during this transaction.
  perform c.id from public.circles c join circle_delete_candidates target on target.id = c.id
    order by c.id for update of c;

  update circle_delete_candidates target set eligible = true, reason = 'unchanged_initial_import'
  from public.circles c
  join jsonb_array_elements(payload->'circles') item on item->>'research_key' = c.research_key
  where target.id = c.id and c.university_id = target_university
    and c.version = 1 + jsonb_array_length(item->'tags'->'feature')
      + jsonb_array_length(item->'tags'->'atmosphere') + jsonb_array_length(item->'links')
    and (select count(*) from public.circle_editors e where e.circle_id = c.id) = 0
    and (select count(*) from public.circle_grade_members g where g.circle_id = c.id) = 10
    and not exists (select 1 from public.circle_grade_members g where g.circle_id = c.id and g.count is not null)
    and to_jsonb(c) @> jsonb_build_object(
      'name', item->>'name', 'category', item->>'category',
      'organization_type', item->>'organization_type',
      'description', nullif(btrim(item->>'description'), ''),
      'members_count', (item->>'members_count')::integer,
      'activity_status', item->>'activity_status',
      'activity_days', nullif(btrim(item->>'activity_days'), ''),
      'activity_time', nullif(btrim(item->>'activity_time'), ''),
      'activity_place', nullif(btrim(item->>'activity_place'), ''),
      'fee_description', nullif(btrim(item->>'fee_description'), ''),
      'image_storage_path', null::text,
      'atmosphere_description', nullif(btrim(item->>'atmosphere_description'), ''),
      'additional_info', nullif(btrim(item->>'additional_info'), ''),
      'status', case when item->>'activity_status' = 'disbanded' then 'archived' else 'draft' end
    )
    and (select coalesce(jsonb_agg(t.name order by t.position), '[]'::jsonb)
      from public.circle_tags t where t.circle_id = c.id and t.kind = 'feature') = item->'tags'->'feature'
    and (select coalesce(jsonb_agg(t.name order by t.position), '[]'::jsonb)
      from public.circle_tags t where t.circle_id = c.id and t.kind = 'atmosphere') = item->'tags'->'atmosphere'
    and (select count(*) from public.circle_tags t where t.circle_id = c.id)
      = jsonb_array_length(item->'tags'->'feature') + jsonb_array_length(item->'tags'->'atmosphere')
    and (select coalesce(jsonb_agg(jsonb_build_object('label', l.label, 'url', l.url)
      order by l.position), '[]'::jsonb) from public.circle_links l where l.circle_id = c.id) = item->'links';

  -- Protect all other FK-linked data, including editors, notices, grade counts and reviews.
  -- Inspect actual FK metadata rather than assuming these optional tables already exist.
  for fk in
    select constraint_info.conrelid, constraint_info.conkey, constraint_info.confkey,
      namespace.nspname, relation.relname
    from pg_catalog.pg_constraint constraint_info
    join pg_catalog.pg_class relation on relation.oid = constraint_info.conrelid
    join pg_catalog.pg_namespace namespace on namespace.oid = relation.relnamespace
    where constraint_info.contype = 'f' and constraint_info.confrelid = 'public.circles'::regclass
      and constraint_info.conrelid not in ('public.circle_tags'::regclass,
        'public.circle_links'::regclass, 'public.circle_grade_members'::regclass,
        'public.circle_editors'::regclass, 'public.circle_account_provisions'::regclass)
  loop
    select string_agg(format('child.%I = parent.%I', child_column.attname, parent_column.attname), ' and ')
      into predicate
    from unnest(fk.conkey, fk.confkey) as keys(child_key, parent_key)
    join pg_catalog.pg_attribute child_column on child_column.attrelid = fk.conrelid
      and child_column.attnum = keys.child_key
    join pg_catalog.pg_attribute parent_column on parent_column.attrelid = 'public.circles'::regclass
      and parent_column.attnum = keys.parent_key;
    execute format(
      'update pg_temp.circle_delete_candidates target set eligible = false, reason = %L '
      || 'from public.circles parent where parent.id = target.id and target.eligible '
      || 'and exists (select 1 from %I.%I child where %s)',
      'has_related_data:' || fk.nspname || '.' || fk.relname,
      fk.nspname, fk.relname, predicate
    );
  end loop;
end;
${block};

-- Review each candidate and why it will be deleted or retained.
select research_key, name, id, eligible as will_delete, reason
  from circle_delete_candidates order by research_key;

${previewOnly ? `select count(*) as matched_circles,
  count(*) filter (where eligible) as deletable_circles,
  count(*) filter (where not eligible) as protected_circles
from circle_delete_candidates;
rollback; -- Preview: discard only the temporary inspection table.
` : `-- Known child rows cascade. Auth accounts and their private reservations remain.
with deleted as (
  delete from public.circles c using circle_delete_candidates target
  where target.eligible and c.id = target.id returning c.id, c.research_key, c.name
) select * from deleted order by research_key;
commit;
`}`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [, , source, destination, mode = 'import'] = process.argv;
  if (!source || !destination) {
    throw new Error('Usage: node src/script/generate-circle-import-sql.mjs <research.json> <output.sql> [import|delete-preview|delete]');
  }
  if (!['import', 'delete-preview', 'delete'].includes(mode)) throw new Error('Unknown SQL generation mode.');
  const file = JSON.parse(readFileSync(source, 'utf8').replace(/^\uFEFF/, ''));
  const sql = mode === 'import' ? generateCircleImportSql(file)
    : generateCircleDeleteSql(file, { previewOnly: mode === 'delete-preview' });
  writeFileSync(destination, sql, 'utf8');
  console.log(`Generated ${destination}: ${file.circles.length} circles.`);
}
