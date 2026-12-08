-- PujaNow: READ-ONLY snapshot of the live database structure, version 2.
--
-- Same output as inspect_live_schema.sql (every key and field it returns is unchanged),
-- plus what the pending migration plan needs:
--   * triggers.enabled          (O = fires, D = disabled, R/A = replica/always)
--   * constraints.validated     (false for NOT VALID constraints)
--   * table_owners, function_details (owner, SECURITY DEFINER, search_path, full EXECUTE list incl. service_role)
--   * publications              (supabase_realtime tables and column lists)
--   * migration_history         (versions in supabase_migrations.schema_migrations, if that table exists)
--   * data_facts                (counts and timestamps only: no names, emails, phones, addresses or keys)
--
-- Safe to run: one SELECT inside a READ ONLY transaction that is rolled back. Any attempt to write
-- would be refused by PostgreSQL itself. The only dynamic SQL is "select count(*)" / "select version"
-- style reads.
--
-- How to use: see the steps in the conversation, or
--   Supabase Dashboard -> SQL Editor -> New query -> paste this whole file -> Run (role: postgres).
--   The result is one cell named "snapshot".

begin transaction read only;

with tbl as (
  select c.oid, c.relname, c.relkind, c.relrowsecurity, c.relforcerowsecurity, c.relowner
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
),
-- Runs a read-only scalar query only when the table it reads exists (guards against missing tables).
facts as (
  select jsonb_build_object(
    'cities', case when to_regclass('public.cities') is not null then (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''min_created_at'', min(created_at), ''max_created_at'', max(created_at), ''distinct_created_at'', count(distinct created_at))::text as j from public.cities', false, true, '')))[1]::text::jsonb end,
    'categories', (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''max_created_at'', max(created_at), ''max_updated_at'', max(updated_at))::text as j from public.categories', false, true, '')))[1]::text::jsonb,
    'pujas', (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''active'', count(*) filter (where is_active), ''max_created_at'', max(created_at), ''max_updated_at'', max(updated_at))::text as j from public.pujas', false, true, '')))[1]::text::jsonb,
    'puja_packages', case when to_regclass('public.puja_packages') is not null then (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''max_updated_at'', max(updated_at))::text as j from public.puja_packages', false, true, '')))[1]::text::jsonb end,
    'bookings', (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''by_status'', (select json_object_agg(status, n) from (select status, count(*) n from public.bookings group by status) s), ''max_created_at'', max(created_at))::text as j from public.bookings', false, true, '')))[1]::text::jsonb,
    'payments', case when to_regclass('public.payments') is not null then (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*))::text as j from public.payments', false, true, '')))[1]::text::jsonb end,
    'samagri_orders', (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''by_status'', (select json_object_agg(status, n) from (select status, count(*) n from public.samagri_orders group by status) s))::text as j from public.samagri_orders', false, true, '')))[1]::text::jsonb,
    'notifications', (xpath('/row/j/text()', query_to_xml(
        'select json_build_object(''count'', count(*), ''by_type'', (select json_object_agg(type, n) from (select type, count(*) n from public.notifications group by type) s), ''links_not_starting_with_slash'', count(*) filter (where link is not null and (left(link,1) <> ''/'' or left(link,2) = ''//'')))::text as j from public.notifications', false, true, '')))[1]::text::jsonb
  ) as j
)
select jsonb_pretty(jsonb_build_object(
  'generated_at', now(),
  'snapshot_version', 2,
  'postgres_version', current_setting('server_version'),
  'current_user', current_user,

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

  'table_owners', (
    select jsonb_object_agg(t.relname, pg_get_userbyid(t.relowner)) from tbl t
  ),

  'constraints', (
    select jsonb_agg(jsonb_build_object(
      'table', con.conrelid::regclass::text,
      'name', con.conname,
      'type', case con.contype when 'p' then 'primary key' when 'f' then 'foreign key' when 'u' then 'unique'
                               when 'c' then 'check' when 'x' then 'exclusion' else con.contype::text end,
      'definition', pg_get_constraintdef(con.oid),
      'validated', con.convalidated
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
      'table', tg.tgrelid::regclass::text, 'name', tg.tgname, 'definition', pg_get_triggerdef(tg.oid),
      'enabled', tg.tgenabled::text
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

  'function_details', (
    select jsonb_agg(jsonb_build_object(
      'signature', p.oid::regprocedure::text,
      'owner', pg_get_userbyid(p.proowner),
      'security_definer', p.prosecdef,
      'config', p.proconfig,
      'execute', (select jsonb_agg(distinct case when a.grantee = 0 then 'PUBLIC' else pg_get_userbyid(a.grantee) end)
                    from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.privilege_type = 'EXECUTE')
    ) order by p.oid::regprocedure::text)
    from pg_proc p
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

  'publications', (
    select jsonb_agg(jsonb_build_object(
      'name', pb.pubname, 'all_tables', pb.puballtables,
      'tables', (select jsonb_agg(jsonb_build_object('table', pr.prrelid::regclass::text,
                                                      'column_list', pr.prattrs::text,
                                                      'row_filter', pg_get_expr(pr.prqual, pr.prrelid))
                                  order by pr.prrelid::regclass::text)
                   from pg_publication_rel pr where pr.prpubid = pb.oid)
    ) order by pb.pubname)
    from pg_publication pb
  ),

  'migration_history', case when to_regclass('supabase_migrations.schema_migrations') is not null then
    (select jsonb_agg(v::text order by v::text) from unnest(xpath('/table/row/version/text()',
       query_to_xml('select version from supabase_migrations.schema_migrations', false, false, ''))) v)
  end,

  'data_facts', (select j from facts),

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
