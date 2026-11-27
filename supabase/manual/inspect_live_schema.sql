-- PujaNow: READ-ONLY snapshot of the live database structure.
--
-- Safe to run: it is a single SELECT. It creates, changes and deletes nothing.
-- It returns structure only (tables, columns, constraints, indexes, enums, RLS policies,
-- triggers, functions, grants, storage buckets) plus a row COUNT per table.
-- It returns no row contents, no emails, no names and no keys.
--
-- How to use:
--   1. Supabase Dashboard -> SQL Editor -> New query -> paste this whole file -> Run.
--   2. The result is one cell named "snapshot". Copy the cell (or Export -> CSV).
--   3. Save it as  supabase/manual/live_schema_snapshot.json  in this project.

begin transaction read only;

with tbl as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
)
select jsonb_pretty(jsonb_build_object(
  'generated_at', now(),
  'postgres_version', current_setting('server_version'),

  'tables', (
    select jsonb_agg(jsonb_build_object(
      'table', t.relname,
      'kind', case t.relkind when 'r' then 'table' when 'p' then 'partitioned' when 'v' then 'view' else 'matview' end,
      'rls_enabled', t.relrowsecurity,
      'rls_forced', t.relforcerowsecurity,
      'row_count', case when t.relkind in ('r', 'p') then
        (xpath('/row/c/text()', query_to_xml(format('select count(*) as c from public.%I', t.relname), false, true, '')))[1]::text::bigint
      end,
      'columns', (
        select jsonb_agg(jsonb_build_object(
          'name', col.column_name,
          'type', case when col.data_type in ('USER-DEFINED', 'ARRAY') then col.udt_name else col.data_type end,
          'nullable', col.is_nullable = 'YES',
          'default', col.column_default,
          'generated', nullif(col.generation_expression, '')
        ) order by col.ordinal_position)
        from information_schema.columns col
        where col.table_schema = 'public' and col.table_name = t.relname
      )
    ) order by t.relname)
    from tbl t
  ),

  'constraints', (
    select jsonb_agg(jsonb_build_object(
      'table', con.conrelid::regclass::text,
      'name', con.conname,
      'type', case con.contype when 'p' then 'primary key' when 'f' then 'foreign key' when 'u' then 'unique'
                               when 'c' then 'check' when 'x' then 'exclusion' else con.contype::text end,
      'definition', pg_get_constraintdef(con.oid)
    ) order by con.conrelid::regclass::text, con.conname)
    from pg_constraint con
    where con.connamespace = 'public'::regnamespace and con.conrelid <> 0
  ),

  'indexes', (
    select jsonb_agg(jsonb_build_object('table', i.tablename, 'name', i.indexname, 'definition', i.indexdef)
                     order by i.tablename, i.indexname)
    from pg_indexes i where i.schemaname = 'public'
  ),

  'enums', (
    select jsonb_agg(jsonb_build_object(
      'type', ty.typname,
      'values', (select jsonb_agg(e.enumlabel order by e.enumsortorder) from pg_enum e where e.enumtypid = ty.oid)
    ) order by ty.typname)
    from pg_type ty where ty.typnamespace = 'public'::regnamespace and ty.typtype = 'e'
  ),

  'policies', (
    select jsonb_agg(jsonb_build_object(
      'table', p.tablename, 'name', p.policyname, 'command', p.cmd, 'roles', p.roles,
      'permissive', p.permissive, 'using', p.qual, 'with_check', p.with_check
    ) order by p.tablename, p.policyname)
    from pg_policies p where p.schemaname = 'public'
  ),

  'triggers', (
    select jsonb_agg(jsonb_build_object(
      'table', tg.tgrelid::regclass::text, 'name', tg.tgname, 'definition', pg_get_triggerdef(tg.oid)
    ) order by tg.tgrelid::regclass::text, tg.tgname)
    from pg_trigger tg
    join pg_class c on c.oid = tg.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where not tg.tgisinternal
      and (n.nspname = 'public' or (n.nspname = 'auth' and c.relname = 'users'))
  ),

  'functions', (
    select jsonb_agg(jsonb_build_object(
      'name', p.proname,
      'arguments', pg_get_function_identity_arguments(p.oid),
      'returns', pg_get_function_result(p.oid),
      'language', l.lanname,
      'security_definer', p.prosecdef,
      'definition', case when l.lanname in ('sql', 'plpgsql') then pg_get_functiondef(p.oid) end
    ) order by p.proname)
    from pg_proc p
    join pg_language l on l.oid = p.prolang
    where p.pronamespace = 'public'::regnamespace
      and p.prokind = 'f'
      and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e')
  ),

  'function_grants', (
    select jsonb_agg(jsonb_build_object('function', r.routine_name, 'grantee', r.grantee, 'privilege', r.privilege_type)
                     order by r.routine_name, r.grantee)
    from information_schema.role_routine_grants r
    where r.routine_schema = 'public' and r.grantee in ('anon', 'authenticated')
  ),

  'table_grants', (
    select jsonb_agg(jsonb_build_object('table', g.table_name, 'grantee', g.grantee, 'privileges', g.privs)
                     order by g.table_name, g.grantee)
    from (
      select table_name, grantee, jsonb_agg(privilege_type order by privilege_type) as privs
      from information_schema.role_table_grants
      where table_schema = 'public' and grantee in ('anon', 'authenticated')
      group by table_name, grantee
    ) g
  ),

  -- Column-level grants matter when a table has no table-wide grant (for example, update of selected columns only).
  'column_grants', (
    select jsonb_agg(jsonb_build_object('table', g.table_name, 'grantee', g.grantee, 'privilege', g.privilege_type, 'columns', g.cols)
                     order by g.table_name, g.grantee, g.privilege_type)
    from (
      select cp.table_name, cp.grantee, cp.privilege_type, jsonb_agg(cp.column_name order by cp.column_name) as cols
      from information_schema.column_privileges cp
      where cp.table_schema = 'public' and cp.grantee in ('anon', 'authenticated')
        and not exists (
          select 1 from information_schema.role_table_grants tg
          where tg.table_schema = 'public' and tg.table_name = cp.table_name
            and tg.grantee = cp.grantee and tg.privilege_type = cp.privilege_type
        )
      group by cp.table_name, cp.grantee, cp.privilege_type
    ) g
  ),

  'extensions', (select jsonb_agg(e.extname || ' ' || e.extversion order by e.extname) from pg_extension e),

  'storage_buckets', (
    select jsonb_agg(jsonb_build_object('id', b.id, 'public', b.public) order by b.id) from storage.buckets b
  ),

  'storage_policies', (
    select jsonb_agg(jsonb_build_object('name', p.policyname, 'command', p.cmd, 'roles', p.roles, 'using', p.qual, 'with_check', p.with_check)
                     order by p.policyname)
    from pg_policies p where p.schemaname = 'storage' and p.tablename = 'objects'
  )
)) as snapshot;

rollback;
