-- Read-only inspection of the actual database. No CREATE/INSERT/UPDATE/DELETE.
-- Run as postgres in Supabase SQL Editor and share the schema_report result.
select jsonb_build_object(
  'columns', (
    select coalesce(jsonb_agg(to_jsonb(c) order by c.table_name, c.ordinal_position), '[]'::jsonb)
    from (
      select table_name, ordinal_position, column_name, data_type, udt_name,
        is_nullable, column_default
      from information_schema.columns
      where table_schema = 'public'
        and (table_name like 'circle%' or table_name in ('academic_affiliations', 'universities'))
    ) c
  ),
  'constraints', (
    select coalesce(jsonb_agg(to_jsonb(c) order by c.table_name, c.constraint_name), '[]'::jsonb)
    from (
      select t.relname as table_name, con.conname as constraint_name,
        con.contype as constraint_type, pg_catalog.pg_get_constraintdef(con.oid) as definition
      from pg_catalog.pg_constraint con
      join pg_catalog.pg_class t on t.oid = con.conrelid
      join pg_catalog.pg_namespace n on n.oid = t.relnamespace
      where n.nspname = 'public'
        and (t.relname like 'circle%' or t.relname in ('academic_affiliations', 'universities'))
    ) c
  ),
  'indexes', (
    select coalesce(jsonb_agg(to_jsonb(i) order by i.tablename, i.indexname), '[]'::jsonb)
    from (
      select tablename, indexname, indexdef
      from pg_catalog.pg_indexes
      where schemaname = 'public'
        and (tablename like 'circle%' or tablename in ('academic_affiliations', 'universities'))
    ) i
  ),
  'triggers', (
    select coalesce(jsonb_agg(to_jsonb(t) order by t.table_name, t.trigger_name), '[]'::jsonb)
    from (
      select relation.relname as table_name, trigger_info.tgname as trigger_name,
        pg_catalog.pg_get_triggerdef(trigger_info.oid) as definition
      from pg_catalog.pg_trigger trigger_info
      join pg_catalog.pg_class relation on relation.oid = trigger_info.tgrelid
      join pg_catalog.pg_namespace n on n.oid = relation.relnamespace
      where not trigger_info.tgisinternal and n.nspname = 'public'
        and (relation.relname like 'circle%' or relation.relname = 'academic_affiliations')
    ) t
  )
) as schema_report;
