-- ============================================================================
-- PujaNow: ROLLBACK for 01_marketplace_core_reviewed.sql
-- Target project: ezadlkpczmbtqjbrjxyc
-- Status: FOR REVIEW ONLY. Do not run unless the owner decides to undo the
-- marketplace migration.
-- Version 2 (2026-11-26). Changes from 01_marketplace_core_rollback.sql:
--   * Safety check B also verifies every new function (by exact signature),
--     trigger and index before anything is dropped.
--   * New check E2: categories.is_active must be exactly as the migration left it.
--   * New check J (runs right after B): the user running this must own every
--     object it changes; only the owner also reads every row past RLS.
--   * STEP 0 writes typed literals and ISO-8601 timestamps (independent of the
--     session's DateStyle) and never returns an empty cell.
--   * The final self-check also confirms the 4 new triggers are gone.
-- Version 3 (2026-11-26). Changes from 01_marketplace_core_rollback_v2.sql:
--   * Check B identifies each trigger's function by its exact schema-qualified
--     signature (pg_trigger.tgfoid = to_regprocedure('public.fn()')), not by name,
--     and also requires the 3 existing triggers this script relies on.
--   * Check J finds the functions by exact signature (oid), not by name.
--   * New check D2: STEP 0 must not be out of date (a puja or category edited
--     between STEP 0 and the migration would otherwise be overwritten).
--   * STEP 0 refuses to produce values unless run by the owner of pujas and
--     categories (otherwise RLS could hide rows), and labels its output.
--   * The final self-check now confirms that every migration column (all 25),
--     index, function (by name, any signature) and trigger is gone; the 16 drafts
--     and 7 categories are gone; every saved category_id/updated_at is restored;
--     the guard matches the snapshot, is still attached to pn_bookings_guard_update
--     and still executable by anon/authenticated; and the pn_set_updated_at
--     triggers on pujas/categories are enabled again.
--     It is NOT a full comparison with the snapshot; that was done only in the
--     local test.
--
-- What it does (one transaction; if anything fails, nothing changes):
--   1. Refuses to run unless it is safe (see SAFETY CHECKS below).
--   2. Restores public.pujanow_bookings_guard_update() to the exact live code
--      from supabase/manual/live_schema_snapshot.json (2026-11-25).
--   3. Puts every puja back in its pre-migration category, using the values
--      saved by STEP 0. Nothing is guessed or hardcoded.
--   4. Deletes only rows the migration itself inserted (16 draft pujas, 7
--      categories) and only when nothing refers to them.
--   5. Drops the 25 new columns, 6 new tables, 4 new triggers and 10 new
--      functions, in dependency order, with no CASCADE.
--
-- It never deletes or changes rows in bookings, profiles, pandits,
-- puja_pandits, reviews, notifications, samagri_* or the pandit availability
-- tables. Dropping the new bookings/profiles columns is allowed only after the
-- checks prove every row still holds the empty/default value the migration
-- gave it, so no information in them is lost.
--
-- ----------------------------------------------------------------------------
-- STEP 0 (run BEFORE the migration, as "postgres"; read-only). Save the single result cell.
-- It is the exact list of pre-migration values this rollback restores. Run as any other role, RLS would hide rows.
-- ----------------------------------------------------------------------------
--   select case when not (pg_has_role(current_user, (select relowner from pg_class where oid = 'public.pujas'::regclass), 'USAGE')
--                       and pg_has_role(current_user, (select relowner from pg_class where oid = 'public.categories'::regclass), 'USAGE'))
--     then '-- STEP 0 INVALID: run by ' || current_user || ', who does not own public.pujas/categories (RLS may hide rows). Run it again as "postgres".'
--     else format(E'-- STEP 0 taken %s by %s: %s pujas, %s categories\n', to_json(now()) #>> '{}', current_user,
--                 (select count(*) from public.pujas), (select count(*) from public.categories))
--     || coalesce('insert into pn_rollback_saved_pujas (id, slug, category_id, starting_price, updated_at) values' || E'\n'
--       || (select string_agg(format('  (%L::uuid, %L, %L::uuid, %L::int, %L::timestamptz)',
--                                    id, slug, category_id, starting_price, to_json(updated_at) #>> '{}'),
--                             E',\n' order by slug) from public.pujas)
--       || E';\n', E'-- STEP 0 found no pujas\n')
--     || coalesce('insert into pn_rollback_saved_categories (id, slug, updated_at) values' || E'\n'
--       || (select string_agg(format('  (%L::uuid, %L, %L::timestamptz)', id, slug, to_json(updated_at) #>> '{}'),
--                             E',\n' order by slug) from public.categories)
--       || ';', '-- STEP 0 found no categories') end as paste_into_rollback_script;
--
--   (A missing category is written as NULL::uuid. Timestamps keep their
--    microseconds and time-zone offset, e.g. '2026-11-12T12:03:49.123456+00:00'.
--    Check that the counts in its first line match CHECK A's row counts. Run STEP 0
--    immediately before the migration and make no catalog edits in between.)
--
-- STEP 1 (only if rolling back): paste that saved text between the two PASTE
-- markers below, then run this whole file in the SQL Editor as "postgres".
-- ============================================================================

begin;

create temp table pn_rollback_saved_pujas (
  id             uuid primary key,
  slug           text not null,
  category_id    uuid,
  starting_price int  not null,
  updated_at     timestamptz not null
) on commit drop;

create temp table pn_rollback_saved_categories (
  id         uuid primary key,
  slug       text not null,
  updated_at timestamptz not null
) on commit drop;

-- The migration's transaction time (found by the checks), used to recognise its own rows.
create temp table pn_rollback_marker (migrated_at timestamptz not null) on commit drop;

-- >>>>>>>>>> PASTE THE SAVED STEP 0 OUTPUT BELOW THIS LINE >>>>>>>>>>
-- STEP 0 values supplied by the owner, copied from the Supabase query results (12 pujas, 6 categories).
-- The original STEP 0 header line (time taken and user) was not provided, so it is not reproduced here.
insert into pn_rollback_saved_pujas (id, slug, category_id, starting_price, updated_at) values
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
('225bbd39-9dc7-4a28-9e41-cf621e82babc'::uuid, 'vastu-shanti-puja', '3d5916c9-b165-4365-a37a-dbcd2bfe2965'::uuid, 2800, '2026-11-13T13:18:22.103506+00:00'::timestamptz);
insert into pn_rollback_saved_categories (id, slug, updated_at) values
('511931b8-1a01-47e1-8c39-76070ed78cdf'::uuid, 'festivals', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('a3f403d3-7815-4176-93ca-6998d95ebe1e'::uuid, 'new-beginnings', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('3d5916c9-b165-4365-a37a-dbcd2bfe2965'::uuid, 'peace-harmony', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('6532fe9e-0965-4061-9fef-3e7803f00fdd'::uuid, 'prosperity', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('fc05f855-6f07-4a49-a329-af4326adec78'::uuid, 'protection', '2026-11-13T13:18:22.103506+00:00'::timestamptz),
('f7dfd67b-357d-43e0-a24d-e9287610dd09'::uuid, 'wellbeing', '2026-11-13T13:18:22.103506+00:00'::timestamptz);
-- <<<<<<<<<< END OF PASTED STEP 0 OUTPUT <<<<<<<<<<


-- ============================================================================
-- SAFETY CHECKS (read-only). Any problem stops the script; nothing is changed.
-- ============================================================================
do $$
declare
  v_t          timestamptz;
  v_n          int;
  v_missing    text;
  v_problems   text[] := '{}';
  v_city_slugs text[] := array['delhi','mumbai','bengaluru','hyderabad','chennai','kolkata','pune','ahmedabad',
                               'jaipur','lucknow','noida','gurugram','varanasi','haridwar','chandigarh','indore',
                               'bhopal','nagpur','surat','patna','kochi','coimbatore','visakhapatnam','bhubaneswar'];
  v_cat_slugs  text[] := array['daily-puja','festival-puja','griha-home','marriage-life-events',
                               'business-office','health-shanti-dosha','online-puja'];
  v_draft_slugs text[] := array['namakaran-puja','annaprashan','mundan-ceremony','bhoomi-puja','office-shop-opening-puja',
                                'vehicle-puja','birthday-puja','engagement-ceremony','hindu-marriage-ceremony','godh-bharai',
                                'pre-wedding-haldi-puja','marriage-anniversary-puja','kaal-sarp-dosh-puja','shani-shanti-puja',
                                'hanuman-chalisa-path','aksharabhyasam'];
  v_booking_cols text[] := array['city_id','package_id','package_tier','language','ritual_preference','gotra',
                                 'muhurat_preference','samagri_option','dakshina_amount','samagri_amount','platform_fee',
                                 'tax_amount','discount_amount','payment_plan','advance_amount','amount_paid',
                                 'cancellation_reason','cancelled_by','cancelled_at','refund_percent','refund_amount',
                                 'refund_status','refund_reference'];
begin
  -- A. The guides migration must not be applied (it depends on this one; undo it first).
  if to_regclass('public.puja_samagri_products') is not null
     or exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'pujas'
                 and column_name in ('significance','ritual_steps','faqs','occasions'))
     or exists (select 1 from pg_proc where pronamespace = 'public'::regnamespace
                 and proname in ('pujanow_pandits_available_on','pujanow_valid_guide_list')) then
    raise exception 'ROLLBACK REFUSED: the guides migration (20261120120000) is applied. It must be undone first. Nothing was changed.';
  end if;

  -- B. The marketplace migration must be fully present (this script does not handle a partial state).
  select string_agg(x, ', ') into v_missing from (
    select 'table ' || t as x from unnest(array['cities','pandit_service_cities','puja_packages','pricing_settings',
                                                'cancellation_rules','payments']) t
     where to_regclass('public.' || t) is null
    union all
    select 'column bookings.' || c from unnest(v_booking_cols) c
     where not exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'bookings' and column_name = c)
    union all
    select 'column profiles.city_id' where not exists (select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'city_id')
    union all
    select 'column categories.is_active' where not exists (select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'categories' and column_name = 'is_active')
    union all
    -- every function the migration created, by its exact signature
    select 'function ' || f from unnest(array[
        'public.pujanow_slot_time(text)',
        'public.pujanow_quote(uuid, uuid, text)',
        'public.pujanow_pandit_busy_slots(uuid, date, date)',
        'public.pujanow_pandit_speaks(text[], text)',
        'public.pujanow_bookings_prepare_insert()',
        'public.pujanow_pujas_require_package()',
        'public.pujanow_packages_sync_puja()',
        'public.pujanow_record_payment(text, text)',
        'public.pujanow_record_payment_failure(text, text)',
        'public.pujanow_bookings_notify_admins()',
        'public.pujanow_bookings_guard_update()']) f
     where to_regprocedure(f) is null
    union all
    -- every trigger the migration created, plus the 3 existing ones this script relies on
    -- (table, trigger name, the exact public function it must call)
    select 'trigger ' || t.tbl || '.' || t.trg || ' -> ' || t.fn from (values
        ('bookings',              'pn_bookings_prepare_insert', 'public.pujanow_bookings_prepare_insert()'),
        ('bookings',              'pn_bookings_notify_admins',  'public.pujanow_bookings_notify_admins()'),
        ('pujas',                 'pn_pujas_require_package',   'public.pujanow_pujas_require_package()'),
        ('puja_packages',         'pn_packages_sync_puja',      'public.pujanow_packages_sync_puja()'),
        ('cities',                'pn_set_updated_at',          'public.pujanow_set_updated_at()'),
        ('puja_packages',         'pn_set_updated_at',          'public.pujanow_set_updated_at()'),
        ('pricing_settings',      'pn_set_updated_at',          'public.pujanow_set_updated_at()'),
        ('cancellation_rules',    'pn_set_updated_at',          'public.pujanow_set_updated_at()'),
        ('payments',              'pn_set_updated_at',          'public.pujanow_set_updated_at()'),
        ('bookings',              'pn_bookings_guard_update',   'public.pujanow_bookings_guard_update()'),   -- existing
        ('pujas',                 'pn_set_updated_at',          'public.pujanow_set_updated_at()'),          -- existing
        ('categories',            'pn_set_updated_at',          'public.pujanow_set_updated_at()')) t(tbl, trg, fn)   -- existing
     where not exists (select 1 from pg_trigger tg
                        where tg.tgrelid = to_regclass('public.' || t.tbl) and tg.tgname = t.trg
                          and tg.tgfoid = to_regprocedure(t.fn) and not tg.tgisinternal)
    union all
    -- every index the migration created
    select 'index ' || i from unnest(array['idx_pandit_service_cities_city','idx_puja_packages_puja','idx_bookings_city_date',
                                           'idx_bookings_pandit_date','idx_payments_booking','idx_payments_customer']) i
     where to_regclass('public.' || i) is null
  ) s;
  if v_missing is not null then
    raise exception 'ROLLBACK REFUSED: the marketplace migration is not (fully) applied; missing: %. Nothing was changed.', v_missing;
  end if;

  -- J. The user running this must own (or be a member of the owner of) every table and function it
  --    changes. ALTER/DROP and DISABLE TRIGGER need ownership, and only the table owner reads every
  --    row past the RLS policies, which the checks below depend on. Checked first, so the script
  --    refuses cleanly with the real reason instead of failing later.
  select string_agg(x, ', ') into v_missing from (
    select 'table ' || c.relname as x from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind = 'r'
       and c.relname in ('bookings','profiles','categories','pujas','cities','pandit_service_cities',
                         'puja_packages','pricing_settings','cancellation_rules','payments')
       and not pg_has_role(current_user, c.relowner, 'USAGE')
    union all
    select 'function ' || p.oid::regprocedure::text from pg_proc p
     where p.oid in (select to_regprocedure(f) from unnest(array[
             'public.pujanow_slot_time(text)', 'public.pujanow_quote(uuid, uuid, text)',
             'public.pujanow_pandit_busy_slots(uuid, date, date)', 'public.pujanow_pandit_speaks(text[], text)',
             'public.pujanow_bookings_prepare_insert()', 'public.pujanow_pujas_require_package()',
             'public.pujanow_packages_sync_puja()', 'public.pujanow_record_payment(text, text)',
             'public.pujanow_record_payment_failure(text, text)', 'public.pujanow_bookings_notify_admins()',
             'public.pujanow_bookings_guard_update()']) f)
       and not pg_has_role(current_user, p.proowner, 'USAGE')
  ) s;
  if v_missing is not null then
    raise exception 'ROLLBACK REFUSED: the current user (%) does not own: %. Run this as "postgres" in the SQL Editor. Nothing was changed.', current_user, v_missing;
  end if;

  -- C. Find the migration's transaction time: every one of its 24 cities was inserted at that instant.
  select min(created_at) into v_t from public.cities where slug = any(v_city_slugs);
  select count(*) into v_n from public.cities where slug = any(v_city_slugs) and created_at = v_t;
  if v_t is null or v_n <> 24 then
    raise exception 'ROLLBACK REFUSED: cannot identify the migration''s own rows (expected 24 seeded cities with one timestamp, found %). Nothing was changed.', v_n;
  end if;
  insert into pn_rollback_marker values (v_t);

  -- D. Saved pre-migration values (STEP 0) must be present, complete and taken BEFORE the migration.
  if not exists (select 1 from pn_rollback_saved_pujas) or not exists (select 1 from pn_rollback_saved_categories) then
    v_problems := v_problems || 'STEP 0 values were not pasted into this script.'::text;
  else
    select count(*) into v_n from public.pujas p where p.created_at < v_t
       and not exists (select 1 from pn_rollback_saved_pujas s where s.id = p.id);
    if v_n > 0 then v_problems := v_problems || format('%s pre-migration puja(s) are missing from the saved STEP 0 values.', v_n); end if;
    select count(*) into v_n from pn_rollback_saved_pujas s where not exists (select 1 from public.pujas p where p.id = s.id and p.slug = s.slug);
    if v_n > 0 then v_problems := v_problems || format('%s saved puja(s) no longer exist or changed slug.', v_n); end if;
    select count(*) into v_n from pn_rollback_saved_pujas s join public.categories c on c.id = s.category_id where c.created_at >= v_t;
    if v_n > 0 then v_problems := v_problems || 'The saved STEP 0 values were taken AFTER the migration (they point to new categories).'::text; end if;
    select count(*) into v_n from pn_rollback_saved_pujas s
     where s.category_id is not null and not exists (select 1 from public.categories c where c.id = s.category_id);
    if v_n > 0 then v_problems := v_problems || format('%s saved category id(s) no longer exist.', v_n); end if;
    select count(*) into v_n from public.categories c where c.created_at < v_t
       and not exists (select 1 from pn_rollback_saved_categories s where s.id = c.id);
    if v_n > 0 then v_problems := v_problems || format('%s pre-migration categor(ies) are missing from the saved STEP 0 values.', v_n); end if;
    select count(*) into v_n from pn_rollback_saved_pujas s join public.pujas p on p.id = s.id where p.starting_price <> s.starting_price;
    if v_n > 0 then v_problems := v_problems || format('%s puja starting price(s) changed after the migration (packages were edited).', v_n); end if;
    -- D2. A row whose updated_at is neither the saved value nor the migration's time was edited
    --     between STEP 0 and the migration; restoring the saved value would undo that edit.
    select count(*) into v_n from pn_rollback_saved_pujas s join public.pujas p on p.id = s.id
     where p.updated_at <> s.updated_at and p.updated_at <> v_t;
    if v_n > 0 then v_problems := v_problems || format('STEP 0 is out of date: %s puja(s) were edited between STEP 0 and the migration.', v_n); end if;
    select count(*) into v_n from pn_rollback_saved_categories s join public.categories c on c.id = s.id
     where c.updated_at <> s.updated_at and c.updated_at <> v_t;
    if v_n > 0 then v_problems := v_problems || format('STEP 0 is out of date: %s categor(ies) were edited between STEP 0 and the migration.', v_n); end if;
  end if;

  -- E. Pujas and categories must not have been edited after the migration.
  select count(*) into v_n from public.pujas where updated_at > v_t;
  if v_n > 0 then v_problems := v_problems || format('%s puja(s) were edited after the migration.', v_n); end if;
  select count(*) into v_n from public.categories where updated_at > v_t;
  if v_n > 0 then v_problems := v_problems || format('%s categor(ies) were edited after the migration.', v_n); end if;
  select count(*) into v_n from public.pujas p join public.categories c on c.id = p.category_id
   where c.slug = any(v_cat_slugs) and c.created_at = v_t
     and not (p.slug = any(v_draft_slugs) and p.created_at = v_t)
     and not exists (select 1 from pn_rollback_saved_pujas s where s.id = p.id);
  if v_n > 0 then v_problems := v_problems || format('%s puja(s) created after the migration use a new category.', v_n); end if;

  -- E2. categories.is_active must be exactly as the migration left it, because dropping the
  --     column makes every category visible again. Only an original seed category that the
  --     migration itself hid (updated in its transaction) may be hidden.
  select count(*) into v_n from public.categories c
   where not c.is_active
     and not (c.slug in ('prosperity','wellbeing','peace-harmony','protection','new-beginnings','festivals')
              and c.created_at < v_t and c.updated_at = v_t);
  if v_n > 0 then v_problems := v_problems || format('%s categor(ies) were hidden after the migration (they would become visible again).', v_n); end if;

  -- F. Draft pujas: still inactive, unedited and unreferenced.
  select count(*) into v_n from public.pujas where slug = any(v_draft_slugs) and created_at = v_t and is_active;
  if v_n > 0 then v_problems := v_problems || format('%s draft puja(s) were activated.', v_n); end if;
  select count(*) into v_n from public.puja_pandits pp join public.pujas p on p.id = pp.puja_id
   where p.slug = any(v_draft_slugs) and p.created_at = v_t;
  if v_n > 0 then v_problems := v_problems || format('%s pandit service link(s) point to draft pujas.', v_n); end if;
  select count(*) into v_n from public.bookings b join public.pujas p on p.id = b.puja_id
   where p.slug = any(v_draft_slugs) and p.created_at = v_t;
  if v_n > 0 then v_problems := v_problems || format('%s booking(s) point to draft pujas.', v_n); end if;

  -- G. No payments, and no booking holds data in the new columns (or was created after the migration).
  select count(*) into v_n from public.payments;
  if v_n > 0 then v_problems := v_problems || format('%s payment record(s) exist.', v_n); end if;
  select count(*) into v_n from public.bookings b
   where b.created_at >= v_t
      or b.city_id is not null or b.package_id is not null or b.package_tier is not null or b.language is not null
      or b.ritual_preference is not null or b.gotra is not null or b.muhurat_preference is not null
      or b.samagri_option is not null or b.dakshina_amount is not null or b.samagri_amount is not null
      or b.platform_fee is not null or b.tax_amount is not null or b.discount_amount <> 0 or b.payment_plan is not null
      or b.advance_amount is not null or b.amount_paid <> 0 or b.cancellation_reason is not null
      or b.cancelled_by is not null or b.cancelled_at is not null or b.refund_percent is not null
      or b.refund_amount is not null or b.refund_status is not null or b.refund_reference is not null;
  if v_n > 0 then v_problems := v_problems || format('%s booking(s) were created after the migration or hold package/city/payment/cancellation/refund data.', v_n); end if;
  select count(*) into v_n from public.profiles where city_id is not null;
  if v_n > 0 then v_problems := v_problems || format('%s profile(s) have a chosen city.', v_n); end if;

  -- H. Pandit city mappings: exactly the ones the migration created, unchanged.
  select count(*) into v_n from public.pandit_service_cities where created_at <> v_t;
  if v_n > 0 then v_problems := v_problems || format('%s pandit city mapping(s) were added after the migration.', v_n); end if;
  select count(*) into v_n from (
    (select p.id, c.id from public.pandits p join public.cities c
        on p.location ~* ('(^|[^a-z])' || c.name || '([^a-z]|$)')
        or (c.slug = 'bengaluru' and p.location ~* 'bangalore')
        or (c.slug = 'gurugram'  and p.location ~* 'gurgaon')
        or (c.slug = 'delhi'     and p.location ~* 'new delhi')
      where c.created_at = v_t
     except select pandit_id, city_id from public.pandit_service_cities)
    union all
    (select pandit_id, city_id from public.pandit_service_cities
     except
     select p.id, c.id from public.pandits p join public.cities c
        on p.location ~* ('(^|[^a-z])' || c.name || '([^a-z]|$)')
        or (c.slug = 'bengaluru' and p.location ~* 'bangalore')
        or (c.slug = 'gurugram'  and p.location ~* 'gurgaon')
        or (c.slug = 'delhi'     and p.location ~* 'new delhi')
      where c.created_at = v_t)
  ) d;
  if v_n > 0 then v_problems := v_problems || format('%s pandit city mapping(s) differ from what the migration created (removed, added, or pandit location changed).', v_n); end if;

  -- I. Admin configuration created by the migration must be unchanged.
  select count(*) into v_n from public.cities where created_at <> v_t or updated_at <> v_t;
  if v_n > 0 then v_problems := v_problems || format('%s cit(ies) were added or edited after the migration.', v_n); end if;
  select count(*) into v_n from public.puja_packages where created_at <> v_t or updated_at <> v_t or tier <> 'basic';
  if v_n > 0 then v_problems := v_problems || format('%s package(s) were added or edited after the migration.', v_n); end if;
  select count(*) into v_n from public.pricing_settings where updated_at <> v_t;
  if v_n > 0 then v_problems := v_problems || 'Pricing settings were changed after the migration.'::text; end if;
  select count(*) into v_n from public.cancellation_rules where updated_at <> v_t;
  if v_n > 0 then v_problems := v_problems || format('%s cancellation rule(s) were changed after the migration.', v_n); end if;

  if cardinality(v_problems) > 0 then
    raise exception E'ROLLBACK REFUSED. Nothing was changed.\n - %', array_to_string(v_problems, E'\n - ');
  end if;
end $$;


-- ============================================================================
-- 1. Restore the booking guard to the exact live code (snapshot 2026-11-25).
--    Its trigger pn_bookings_guard_update and its privileges are unchanged.
-- ============================================================================
CREATE OR REPLACE FUNCTION public.pujanow_bookings_guard_update()
 RETURNS trigger
 LANGUAGE plpgsql
AS $function$
declare
  v_today date := (now() at time zone 'Asia/Kolkata')::date;
begin
  -- Admin / SQL editor: anything, but keep the server-owned fields consistent.
  if auth.uid() is null or public.pujanow_is_admin() then
    if old.status = 'pending' and new.status in ('confirmed', 'rejected') and new.status is distinct from old.status then
      new.responded_at := coalesce(new.responded_at, now());
    end if;
    return new;
  end if;

  -- Participants may change only the status (plus the reason, validated below).
  if (to_jsonb(new) - 'status' - 'updated_at' - 'rejection_reason' - 'responded_at')
     is distinct from
     (to_jsonb(old) - 'status' - 'updated_at' - 'rejection_reason' - 'responded_at') then
    raise exception 'Only the booking status can be changed' using errcode = '42501';
  end if;

  new.responded_at := old.responded_at;            -- server-owned

  if new.status = old.status then
    new.rejection_reason := old.rejection_reason;  -- no silent reason edits
    return new;
  end if;

  -- Devotee cancels.
  if old.customer_id = auth.uid()
     and old.status in ('pending', 'confirmed') and new.status = 'cancelled' then
    new.rejection_reason := old.rejection_reason;
    return new;
  end if;

  if public.pujanow_is_pandit_owner(old.pandit_id) then
    -- Accept.
    if old.status = 'pending' and new.status = 'confirmed' then
      if old.scheduled_date < v_today then
        raise exception 'This booking date has already passed, so it can''t be accepted.' using errcode = '22023';
      end if;
      -- Serialise accepts for the same pandit + slot so two requests can't both win.
      perform pg_advisory_xact_lock(hashtext(old.pandit_id::text || '|' || old.scheduled_date::text || '|' || old.scheduled_time));
      if exists (
        select 1 from public.bookings b
         where b.pandit_id = old.pandit_id and b.id <> old.id and b.status = 'confirmed'
           and b.scheduled_date = old.scheduled_date and b.scheduled_time = old.scheduled_time) then
        raise exception 'You already have a confirmed booking on this date at %.', old.scheduled_time using errcode = '23505';
      end if;
      new.rejection_reason := null;
      new.responded_at := now();
      return new;
    end if;

    -- Decline (reason required).
    if old.status = 'pending' and new.status = 'rejected' then
      new.rejection_reason := nullif(btrim(coalesce(new.rejection_reason, '')), '');
      if new.rejection_reason is null then
        raise exception 'Please give a reason for declining this booking.' using errcode = '23514';
      end if;
      new.responded_at := now();
      return new;
    end if;

    -- After the ceremony / later change of plans.
    if old.status = 'confirmed' and new.status in ('completed', 'cancelled') then
      new.rejection_reason := old.rejection_reason;
      return new;
    end if;
  end if;

  raise exception 'Booking status cannot change from % to %', old.status, new.status using errcode = '42501';
end;
$function$;


-- ============================================================================
-- 2. Remove the triggers the migration added to existing tables.
-- ============================================================================
drop trigger pn_bookings_prepare_insert on public.bookings;
drop trigger pn_bookings_notify_admins  on public.bookings;
drop trigger pn_pujas_require_package   on public.pujas;


-- ============================================================================
-- 3. Put pujas back in their saved categories (and restore their saved
--    updated_at, which the migration's category move had overwritten).
-- ============================================================================
alter table public.pujas disable trigger pn_set_updated_at;
update public.pujas p
   set category_id = s.category_id,
       updated_at  = s.updated_at
  from pn_rollback_saved_pujas s
 where s.id = p.id
   and (p.category_id is distinct from s.category_id or p.updated_at is distinct from s.updated_at);
alter table public.pujas enable trigger pn_set_updated_at;

alter table public.categories disable trigger pn_set_updated_at;
update public.categories c
   set updated_at = s.updated_at
  from pn_rollback_saved_categories s
 where s.id = c.id and c.updated_at is distinct from s.updated_at;
alter table public.categories enable trigger pn_set_updated_at;


-- ============================================================================
-- 4. Delete only the rows the migration inserted into existing tables.
--    (Checked above: inactive, unedited, nothing refers to them.)
-- ============================================================================
delete from public.pujas
 where slug in ('namakaran-puja','annaprashan','mundan-ceremony','bhoomi-puja','office-shop-opening-puja',
                'vehicle-puja','birthday-puja','engagement-ceremony','hindu-marriage-ceremony','godh-bharai',
                'pre-wedding-haldi-puja','marriage-anniversary-puja','kaal-sarp-dosh-puja','shani-shanti-puja',
                'hanuman-chalisa-path','aksharabhyasam')
   and created_at = (select migrated_at from pn_rollback_marker)
   and not is_active;

delete from public.categories c
 where c.slug in ('daily-puja','festival-puja','griha-home','marriage-life-events',
                  'business-office','health-shanti-dosha','online-puja')
   and c.created_at = (select migrated_at from pn_rollback_marker)
   and not exists (select 1 from public.pujas p where p.category_id = c.id);


-- ============================================================================
-- 5. Drop the new functions that nothing depends on any more.
-- ============================================================================
drop function public.pujanow_record_payment(text, text);
drop function public.pujanow_record_payment_failure(text, text);
drop function public.pujanow_quote(uuid, uuid, text);
drop function public.pujanow_pandit_busy_slots(uuid, date, date);
drop function public.pujanow_bookings_prepare_insert();
drop function public.pujanow_bookings_notify_admins();
drop function public.pujanow_pujas_require_package();


-- ============================================================================
-- 6. Drop the new columns on existing tables (checked above: no data in them).
-- ============================================================================
drop index public.idx_bookings_pandit_date;
drop index public.idx_bookings_city_date;
alter table public.bookings
  drop column city_id,
  drop column package_id,
  drop column package_tier,
  drop column language,
  drop column ritual_preference,
  drop column gotra,
  drop column muhurat_preference,
  drop column samagri_option,
  drop column dakshina_amount,
  drop column samagri_amount,
  drop column platform_fee,
  drop column tax_amount,
  drop column discount_amount,
  drop column payment_plan,
  drop column advance_amount,
  drop column amount_paid,
  drop column cancellation_reason,
  drop column cancelled_by,
  drop column cancelled_at,
  drop column refund_percent,
  drop column refund_amount,
  drop column refund_status,
  drop column refund_reference;
alter table public.profiles   drop column city_id;      -- also removes its column grant
alter table public.categories drop column is_active;


-- ============================================================================
-- 7. Drop the new tables (their policies, indexes and triggers go with them),
--    then the last helper functions.
-- ============================================================================
drop table public.payments;
drop table public.puja_packages;
drop table public.pandit_service_cities;
drop table public.cancellation_rules;
drop table public.pricing_settings;
drop table public.cities;

drop function public.pujanow_packages_sync_puja();
drop function public.pujanow_pandit_speaks(text[], text);
drop function public.pujanow_slot_time(text);


-- ============================================================================
-- 8. Final self-check before committing. Any mismatch undoes everything.
--    It checks the objects and rows this script handles; it is not a full
--    comparison of the whole database with the snapshot.
-- ============================================================================
do $$
declare
  v_left text;
  v_t    timestamptz := (select migrated_at from pn_rollback_marker);
begin
  -- Everything the migration created must be gone.
  select string_agg(x, ', ') into v_left from (
    select 'table ' || t as x from unnest(array['cities','pandit_service_cities','puja_packages','pricing_settings',
                                                'cancellation_rules','payments']) t
     where to_regclass('public.' || t) is not null
    union all
    -- by name, so no overload of any of them survives either
    select 'function ' || p.oid::regprocedure::text from pg_proc p
     where p.pronamespace = 'public'::regnamespace
       and p.proname in ('pujanow_slot_time','pujanow_quote','pujanow_pandit_busy_slots','pujanow_pandit_speaks',
                         'pujanow_bookings_prepare_insert','pujanow_pujas_require_package','pujanow_packages_sync_puja',
                         'pujanow_record_payment','pujanow_record_payment_failure','pujanow_bookings_notify_admins')
    union all
    select 'trigger ' || tg.tgname from pg_trigger tg
     where tg.tgname in ('pn_bookings_prepare_insert','pn_bookings_notify_admins','pn_pujas_require_package','pn_packages_sync_puja')
    union all
    select 'index ' || i from unnest(array['idx_pandit_service_cities_city','idx_puja_packages_puja','idx_bookings_city_date',
                                           'idx_bookings_pandit_date','idx_payments_booking','idx_payments_customer']) i
     where to_regclass('public.' || i) is not null
    union all
    select 'column ' || table_name || '.' || column_name from information_schema.columns
     where table_schema = 'public'
       and ((table_name = 'profiles' and column_name = 'city_id') or (table_name = 'categories' and column_name = 'is_active')
            or (table_name = 'bookings' and column_name in ('city_id','package_id','package_tier','language','ritual_preference',
                  'gotra','muhurat_preference','samagri_option','dakshina_amount','samagri_amount','platform_fee','tax_amount',
                  'discount_amount','payment_plan','advance_amount','amount_paid','cancellation_reason','cancelled_by',
                  'cancelled_at','refund_percent','refund_amount','refund_status','refund_reference')))
    union all
    select 'draft puja ' || slug from public.pujas
     where created_at = v_t
       and slug in ('namakaran-puja','annaprashan','mundan-ceremony','bhoomi-puja','office-shop-opening-puja',
                    'vehicle-puja','birthday-puja','engagement-ceremony','hindu-marriage-ceremony','godh-bharai',
                    'pre-wedding-haldi-puja','marriage-anniversary-puja','kaal-sarp-dosh-puja','shani-shanti-puja',
                    'hanuman-chalisa-path','aksharabhyasam')
    union all
    select 'category ' || slug from public.categories
     where created_at = v_t
       and slug in ('daily-puja','festival-puja','griha-home','marriage-life-events','business-office','health-shanti-dosha','online-puja')
  ) s;
  if v_left is not null then
    raise exception 'ROLLBACK SELF-CHECK FAILED, everything undone. Still present: %', v_left;
  end if;

  -- The existing objects this script touched must be back as they were.
  select string_agg(x, ', ') into v_left from (
    select 'puja ' || s.slug || ' not restored' as x from pn_rollback_saved_pujas s join public.pujas p on p.id = s.id
     where p.category_id is distinct from s.category_id or p.updated_at is distinct from s.updated_at
    union all
    select 'category ' || s.slug || ' not restored' from pn_rollback_saved_categories s join public.categories c on c.id = s.id
     where c.updated_at is distinct from s.updated_at
    union all
    -- triggers that must exist, call the exact function, and be enabled (tgenabled 'O' = fires normally)
    select 'trigger ' || t.tbl || '.' || t.trg || ' missing, disabled or calling another function' from (values
        ('bookings',   'pn_bookings_guard_update', 'public.pujanow_bookings_guard_update()'),
        ('pujas',      'pn_set_updated_at',        'public.pujanow_set_updated_at()'),
        ('categories', 'pn_set_updated_at',        'public.pujanow_set_updated_at()')) t(tbl, trg, fn)
     where not exists (select 1 from pg_trigger tg
                        where tg.tgrelid = to_regclass('public.' || t.tbl) and tg.tgname = t.trg
                          and tg.tgfoid = to_regprocedure(t.fn) and tg.tgenabled = 'O')
    union all
    -- the snapshot grants EXECUTE on the guard to anon and authenticated
    select 'guard EXECUTE for ' || r || ' missing' from unnest(array['anon','authenticated']) r
     where not has_function_privilege(r, 'public.pujanow_bookings_guard_update()', 'EXECUTE')
  ) s;
  if v_left is not null then
    raise exception 'ROLLBACK SELF-CHECK FAILED, everything undone: %', v_left;
  end if;

  -- Compared without carriage returns: the live code has Windows (CRLF) line endings, which the SQL Editor may
  -- turn into plain line breaks when this file is pasted. Every other character must match the snapshot exactly
  -- (this includes its language, return type, SECURITY and SET options, which pg_get_functiondef prints).
  if md5(replace(pg_get_functiondef('public.pujanow_bookings_guard_update()'::regprocedure), chr(13), '')) <> 'c0bc66b85fc6a959e4c4abc6b5148ea5' then
    raise exception 'ROLLBACK SELF-CHECK FAILED, everything undone: pujanow_bookings_guard_update does not match the snapshot.';
  end if;
end $$;

commit;

-- After commit (read-only), compare with the row counts saved before the migration:
--   select (select count(*) from public.bookings) as bookings, (select count(*) from public.profiles) as profiles,
--          (select count(*) from public.pandits) as pandits, (select count(*) from public.pujas) as pujas,
--          (select count(*) from public.puja_pandits) as puja_pandits, (select count(*) from public.reviews) as reviews,
--          (select count(*) from public.categories) as categories;
-- Notifications created while the marketplace was live are kept (count may be higher).
