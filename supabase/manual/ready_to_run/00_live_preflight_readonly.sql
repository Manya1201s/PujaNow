-- ============================================================================
-- PujaNow: LIVE PREFLIGHT for 01_marketplace_core_reviewed.sql and
-- 01_marketplace_core_rollback_v3.sql
-- Target project: ezadlkpczmbtqjbrjxyc
--
-- READ-ONLY. Every section is a single SELECT; nothing here changes data or
-- schema. Run each section SEPARATELY in the SQL Editor (the editor shows only
-- the last result), with the role selector set to "postgres".
--
-- Run sections 1A-5 BEFORE the migration, together with CHECK A in the reviewed
-- migration file. Run section 1B only AFTER the migration (it checks the objects
-- the migration creates).
--
-- Names and signatures are taken from 01_marketplace_core_rollback_v3.sql
-- (checks B and J and the final self-check), 01_marketplace_core_reviewed.sql
-- and supabase/manual/live_schema_snapshot.json (2026-11-25).
-- ============================================================================


-- ============================================================================
-- SECTION 1A (before the migration). Ownership of the existing objects.
-- Expected: no row shows "** MISSING **"; every row with blocks = true has
-- current_user_owns = true.
-- BLOCK the migration if any blocking row is missing or not owned: the
-- migration could not ALTER these tables / add triggers, and rollback check J
-- would refuse later.
-- ============================================================================
with wanted(kind, name, blocks, needed_for) as (values
  ('table',    'public.bookings',                              true,  'migration ALTER + triggers; rollback J'),
  ('table',    'public.profiles',                              true,  'migration ALTER; rollback J'),
  ('table',    'public.categories',                            true,  'migration ALTER; rollback J'),
  ('table',    'public.pujas',                                 true,  'migration ALTER + trigger; rollback J'),
  ('function', 'public.pujanow_bookings_guard_update()',       true,  'migration replaces it; rollback J restores it'),
  ('table',    'public.pandits',                               false, 'info: FK target of pandit_service_cities'),
  ('table',    'public.notifications',                         false, 'info: the migration''s triggers insert here'),
  ('function', 'public.pujanow_set_updated_at()',              false, 'info: used by the new tables'' triggers'),
  ('function', 'public.pujanow_is_admin()',                    false, 'info: used by the new RLS policies'),
  ('function', 'public.pujanow_is_pandit_owner(uuid)',         false, 'info: used by the new RLS policies'),
  ('function', 'public.pujanow_bookings_after_status_change()',false, 'info: existing bookings trigger')
), resolved as (
  select w.*,
         case w.kind when 'table' then (select c.relowner from pg_class c where c.oid = to_regclass(w.name))
                     else (select p.proowner from pg_proc p where p.oid = to_regprocedure(w.name)) end as owner_oid
    from wanted w
)
select kind, name,
       coalesce(pg_get_userbyid(owner_oid)::text, '** MISSING **')                as owner,
       coalesce(pg_has_role(current_user, owner_oid, 'USAGE'), false)            as current_user_owns,
       blocks, needed_for
  from resolved
 order by blocks desc, kind desc, name;


-- ============================================================================
-- SECTION 1B (AFTER the migration only). Ownership of every object rollback V3
-- check J requires: 10 tables and 11 functions, by exact signature.
-- Expected: 21 rows, none "** MISSING **", all current_user_owns = true.
-- If any is false: the rollback would refuse at check J. Do not rely on the
-- rollback until ownership is fixed (stop and review; do not improvise).
-- ============================================================================
with wanted(kind, name) as (values
  ('table', 'public.bookings'), ('table', 'public.profiles'), ('table', 'public.categories'), ('table', 'public.pujas'),
  ('table', 'public.cities'), ('table', 'public.pandit_service_cities'), ('table', 'public.puja_packages'),
  ('table', 'public.pricing_settings'), ('table', 'public.cancellation_rules'), ('table', 'public.payments'),
  ('function', 'public.pujanow_slot_time(text)'),
  ('function', 'public.pujanow_quote(uuid, uuid, text)'),
  ('function', 'public.pujanow_pandit_busy_slots(uuid, date, date)'),
  ('function', 'public.pujanow_pandit_speaks(text[], text)'),
  ('function', 'public.pujanow_bookings_prepare_insert()'),
  ('function', 'public.pujanow_pujas_require_package()'),
  ('function', 'public.pujanow_packages_sync_puja()'),
  ('function', 'public.pujanow_record_payment(text, text)'),
  ('function', 'public.pujanow_record_payment_failure(text, text)'),
  ('function', 'public.pujanow_bookings_notify_admins()'),
  ('function', 'public.pujanow_bookings_guard_update()')
), resolved as (
  select w.*,
         case w.kind when 'table' then (select c.relowner from pg_class c where c.oid = to_regclass(w.name))
                     else (select p.proowner from pg_proc p where p.oid = to_regprocedure(w.name)) end as owner_oid
    from wanted w
)
select kind, name,
       coalesce(pg_get_userbyid(owner_oid)::text, '** MISSING **')     as owner,
       coalesce(pg_has_role(current_user, owner_oid, 'USAGE'), false) as current_user_owns
  from resolved
 order by kind desc, name;


-- ============================================================================
-- SECTION 2 (before the migration). Can the current SQL Editor role do what the
-- migration and rollback need?
-- Expected: current_user = postgres; can_run_pg_has_role, can_create_in_public,
-- can_create_temp_tables, owns_pujas, owns_categories, owns_bookings = true;
-- every *_rls_forced = false; read_only_session = off.
-- BLOCK if any of those differ. (rolsuper is normally FALSE for postgres on
-- Supabase; that is fine as long as the ownership columns are true.)
-- ============================================================================
select current_user                                                              as current_user,
       session_user                                                              as session_user,
       r.rolsuper,
       r.rolbypassrls,
       has_function_privilege('pg_catalog.pg_has_role(name, oid, text)', 'EXECUTE') as can_run_pg_has_role,
       has_schema_privilege('public', 'CREATE')                                  as can_create_in_public,
       has_database_privilege(current_database(), 'TEMPORARY')                   as can_create_temp_tables,
       pg_has_role(current_user, (select relowner from pg_class where oid = 'public.pujas'::regclass), 'USAGE')      as owns_pujas,
       pg_has_role(current_user, (select relowner from pg_class where oid = 'public.categories'::regclass), 'USAGE') as owns_categories,
       pg_has_role(current_user, (select relowner from pg_class where oid = 'public.bookings'::regclass), 'USAGE')   as owns_bookings,
       (select relforcerowsecurity from pg_class where oid = 'public.pujas'::regclass)      as pujas_rls_forced,
       (select relforcerowsecurity from pg_class where oid = 'public.categories'::regclass) as categories_rls_forced,
       (select relforcerowsecurity from pg_class where oid = 'public.bookings'::regclass)   as bookings_rls_forced,
       (select relforcerowsecurity from pg_class where oid = 'public.profiles'::regclass)   as profiles_rls_forced,
       current_setting('transaction_read_only')                                  as read_only_session
  from pg_roles r
 where r.rolname = current_user;


-- ============================================================================
-- SECTION 3 (before the migration). Is public.bookings in supabase_realtime?
-- Expected: one row if the publication exists (zero rows = no Realtime
-- publication; then nothing below applies).
--   bookings_published = false: no Realtime effect.
--   bookings_published = true and bookings_column_list IS NULL (all columns):
--     adding/dropping columns is allowed. Not blocking, but note that Realtime
--     subscribers to bookings will receive the 23 new columns (filtered by RLS).
--   bookings_column_list is NOT NULL (a column list, shown as column numbers):
--     STOP and review before running. Before the migration the list cannot
--     contain the new columns, but the 23 new columns would then NOT be sent to
--     Realtime, and if anyone later adds them to the list, the rollback's
--     DROP COLUMN (no CASCADE) refuses with "other objects depend on it" and
--     undoes everything (verified locally; safe, but the rollback would not run).
-- ============================================================================
select p.pubname,
       p.puballtables,
       exists (select 1 from pg_publication_tables t
                where t.pubname = p.pubname and t.schemaname = 'public' and t.tablename = 'bookings')  as bookings_published,
       (select pr.prattrs::text from pg_publication_rel pr
         where pr.prpubid = p.oid and pr.prrelid = 'public.bookings'::regclass)                       as bookings_column_list,
       (select pg_get_expr(pr.prqual, pr.prrelid) from pg_publication_rel pr
         where pr.prpubid = p.oid and pr.prrelid = 'public.bookings'::regclass)                       as bookings_row_filter,
       (select string_agg(t.tablename, ', ' order by t.tablename) from pg_publication_tables t
         where t.pubname = p.pubname and t.schemaname = 'public')                                     as public_tables_published,
       (select c.relreplident from pg_class c where c.oid = 'public.bookings'::regclass)              as bookings_replica_identity
  from pg_publication p
 where p.pubname = 'supabase_realtime';


-- ============================================================================
-- SECTION 4 (before the migration). Existing triggers and functions that the
-- migration and rollback V3 rely on.
-- Expected: 5 trigger rows, each present = true, calls_expected_function =
-- true, tgenabled = 'O' (fires normally); 5 function rows present = true;
-- the guard row guard_matches_snapshot = true; 4 rows for the migration's own
-- triggers with present = false (not yet applied).
-- BLOCK if any existing trigger/function is missing, disabled (tgenabled 'D',
-- or 'R'/'A' which mean replica/always), calls another function, if the guard
-- does not match the snapshot (the rollback would restore code that differs from
-- what is live now), or if any migration trigger is already present.
-- ============================================================================
with trg(tbl, trg, fn, expect_present) as (values
  ('public.bookings',   'pn_bookings_guard_update',        'public.pujanow_bookings_guard_update()',        true),
  ('public.bookings',   'pn_bookings_after_status_change', 'public.pujanow_bookings_after_status_change()', true),
  ('public.bookings',   'pn_set_updated_at',               'public.pujanow_set_updated_at()',               true),
  ('public.pujas',      'pn_set_updated_at',               'public.pujanow_set_updated_at()',               true),
  ('public.categories', 'pn_set_updated_at',               'public.pujanow_set_updated_at()',               true),
  ('public.bookings',   'pn_bookings_prepare_insert',      'public.pujanow_bookings_prepare_insert()',      false),
  ('public.bookings',   'pn_bookings_notify_admins',       'public.pujanow_bookings_notify_admins()',       false),
  ('public.pujas',      'pn_pujas_require_package',        'public.pujanow_pujas_require_package()',        false),
  ('public.puja_packages','pn_packages_sync_puja',         'public.pujanow_packages_sync_puja()',           false)
), fns(fn) as (values
  ('public.pujanow_bookings_guard_update()'), ('public.pujanow_bookings_after_status_change()'),
  ('public.pujanow_set_updated_at()'), ('public.pujanow_is_admin()'), ('public.pujanow_is_pandit_owner(uuid)')
)
select 'trigger' as kind, t.tbl || '.' || t.trg as name, t.expect_present,
       tg.oid is not null                                         as present,
       case when tg.oid is null then null else tg.tgfoid = to_regprocedure(t.fn) end as calls_expected_function,
       tg.tgenabled::text                                         as tgenabled,
       null::boolean                                              as guard_matches_snapshot
  from trg t
  left join pg_trigger tg on tg.tgrelid = to_regclass(t.tbl) and tg.tgname = t.trg and not tg.tgisinternal
union all
select 'function', f.fn, true, to_regprocedure(f.fn) is not null, null, null,
       case when f.fn = 'public.pujanow_bookings_guard_update()' and to_regprocedure(f.fn) is not null
            then md5(replace(pg_get_functiondef(to_regprocedure(f.fn)), chr(13), '')) = 'c0bc66b85fc6a959e4c4abc6b5148ea5' end
  from fns f
order by 1 desc, 3 desc, 2;


-- ============================================================================
-- SECTION 5 (before the migration). Do the 12 pujas and 6 categories saved in
-- rollback V3 (between its PASTE markers) still match the live rows exactly?
-- Expected (one row): run_as_owner = true; saved_pujas 12, matching_pujas 12,
-- live_pujas 12; saved_categories 6, matching_categories 6, live_categories 6;
-- differences = null.
-- BLOCK if anything else: the saved values are out of date (re-run STEP 0 and
-- paste again) or rows are hidden from this role (run as "postgres").
-- The values below are copied from the V3 file (SHA-256 7d5c8d75...f21e).
-- ============================================================================
with saved_pujas(id, slug, category_id, starting_price, updated_at) as (values
('db99c3ea-a04b-46c2-b03f-54ef3a197004'::uuid, 'diwali-lakshmi-puja', '511931b8-1a01-47e1-8c39-76070ed78cdf'::uuid, 2600, '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('7c02d56f-d573-439b-9ac6-75fb87583430'::uuid, 'durga-puja', 'fc05f855-6f07-4a49-a329-af4326adec78'::uuid, 4100, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('26a482e7-bc1b-4be3-b810-26523e16764a'::uuid, 'ganesh-puja', 'a3f403d3-7815-4176-93ca-6998d95ebe1e'::uuid, 1500, '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('30599b9d-9532-46f5-8fa0-52f95dafe7b7'::uuid, 'griha-pravesh-puja', 'a3f403d3-7815-4176-93ca-6998d95ebe1e'::uuid, 3500, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('5807e419-2358-49e9-807b-a1837df04253'::uuid, 'lakshmi-puja', '6532fe9e-0965-4061-9fef-3e7803f00fdd'::uuid, 2100, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('afd09167-4762-4be0-b6b9-3132462251bf'::uuid, 'maha-mrityunjaya-jaap', 'f7dfd67b-357d-43e0-a24d-e9287610dd09'::uuid, 5500, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('f01fbb85-6d17-4258-8777-77c22bdfb79c'::uuid, 'navagraha-shanti-puja', '3d5916c9-b165-4365-a37a-dbcd2bfe2965'::uuid, 4100, '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('6fc2f380-5c37-4a4e-9d43-3ad23fc328cb'::uuid, 'rudrabhishek', 'fc05f855-6f07-4a49-a329-af4326adec78'::uuid, 5100, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('639b34e2-bbae-477a-a393-1e0926813ed3'::uuid, 'saraswati-puja', 'f7dfd67b-357d-43e0-a24d-e9287610dd09'::uuid, 1800, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('911427ff-f7c2-461f-ab4d-c5ace60c899b'::uuid, 'satyanarayan-katha', '6532fe9e-0965-4061-9fef-3e7803f00fdd'::uuid, 3100, '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('29e9b2f3-3fac-47d3-84df-ebc59ea6232b'::uuid, 'sundarkand-path', 'fc05f855-6f07-4a49-a329-af4326adec78'::uuid, 2500, '2026-11-13T15:22:22.469189+00:00'::timestamptz),
('225bbd39-9dc7-4a28-9e41-cf621e82babc'::uuid, 'vastu-shanti-puja', '3d5916c9-b165-4365-a37a-dbcd2bfe2965'::uuid, 2800, '2026-11-13T13:18:22.103506+00:00'::timestamptz)
), saved_categories(id, slug, updated_at) as (values
('511931b8-1a01-47e1-8c39-76070ed78cdf'::uuid, 'festivals', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('a3f403d3-7815-4176-93ca-6998d95ebe1e'::uuid, 'new-beginnings', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('3d5916c9-b165-4365-a37a-dbcd2bfe2965'::uuid, 'peace-harmony', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('6532fe9e-0965-4061-9fef-3e7803f00fdd'::uuid, 'prosperity', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('fc05f855-6f07-4a49-a329-af4326adec78'::uuid, 'protection', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('f7dfd67b-357d-43e0-a24d-e9287610dd09'::uuid, 'wellbeing', '2026-11-13T13:18:22.103506+00:00'::timestamptz)
), diffs(x) as (
  select 'puja ' || s.slug || case when p.id is null then ' missing'
           else ' differs:' || concat_ws(',', case when p.slug <> s.slug then ' slug' end,
                                             case when p.category_id is distinct from s.category_id then ' category_id' end,
                                             case when p.starting_price <> s.starting_price then ' starting_price' end,
                                             case when p.updated_at <> s.updated_at then ' updated_at' end) end
    from saved_pujas s left join public.pujas p on p.id = s.id
   where p.id is null or p.slug <> s.slug or p.category_id is distinct from s.category_id
      or p.starting_price <> s.starting_price or p.updated_at <> s.updated_at
  union all
  select 'live puja ' || p.slug || ' not in saved values' from public.pujas p where p.id not in (select id from saved_pujas)
  union all
  select 'category ' || s.slug || case when c.id is null then ' missing'
           else ' differs:' || concat_ws(',', case when c.slug <> s.slug then ' slug' end,
                                             case when c.updated_at <> s.updated_at then ' updated_at' end) end
    from saved_categories s left join public.categories c on c.id = s.id
   where c.id is null or c.slug <> s.slug or c.updated_at <> s.updated_at
  union all
  select 'live category ' || c.slug || ' not in saved values' from public.categories c where c.id not in (select id from saved_categories)
  union all
  select 'saved puja ' || s.slug || ' points to a category not in the saved list'
    from saved_pujas s where s.category_id not in (select id from saved_categories)
)
select pg_has_role(current_user, (select relowner from pg_class where oid = 'public.pujas'::regclass), 'USAGE')
         and pg_has_role(current_user, (select relowner from pg_class where oid = 'public.categories'::regclass), 'USAGE') as run_as_owner,
       (select count(*) from saved_pujas)                                                         as saved_pujas,
       (select count(*) from saved_pujas s join public.pujas p on p.id = s.id and p.slug = s.slug
          and p.category_id is not distinct from s.category_id and p.starting_price = s.starting_price
          and p.updated_at = s.updated_at)                                                        as matching_pujas,
       (select count(*) from public.pujas)                                                        as live_pujas,
       (select count(*) from saved_categories)                                                    as saved_categories,
       (select count(*) from saved_categories s join public.categories c on c.id = s.id and c.slug = s.slug
          and c.updated_at = s.updated_at)                                                        as matching_categories,
       (select count(*) from public.categories)                                                   as live_categories,
       (select string_agg(x, '; ') from diffs)                                                    as differences;
