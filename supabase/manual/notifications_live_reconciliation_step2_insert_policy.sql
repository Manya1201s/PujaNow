-- ============================================================================
-- PujaNow: notifications — reconciliation step 2 of 2: browser inserts limited to own inbox or admin
-- FOR REVIEW. Run manually in the Supabase SQL Editor as "postgres", and ONLY after:
--   1. notifications_live_reconciliation.sql has been run and verify_notifications_live.sql shows it, and
--   2. the current frontend is deployed (it no longer writes notifications into another user's inbox;
--      the database triggers from step 1 create those notifications instead).
-- Running this earlier would make the older frontend's "notify the pandit" insert fail.
--
-- Change: pn_notifications_insert
--   before: with check ((user_id = auth.uid()) or pujanow_shares_booking_with(user_id) or pujanow_is_admin())
--   after:  with check ((user_id = auth.uid()) or pujanow_is_admin())
-- Why: today a customer and a pandit who share a booking can write any title, body and link into each
-- other's inbox from the browser. Reading, mark-as-read and delete rules are unchanged. This only
-- narrows who can insert; it never widens access.
--
-- Safeguards (any failure raises an error and changes nothing; the whole file is one transaction):
--   1. all four step-1 notification triggers exist, are enabled and point to the step-1 functions;
--   2. pn_notifications_insert exists as a permissive INSERT policy for "authenticated";
--   3. its check is exactly the pre-step-2 expression above. Already tightened, missing or different
--      -> stop. (So running this file a second time stops with "already tightened"; that is expected.)
--
-- Undo (as "postgres"):
--   alter policy pn_notifications_insert on public.notifications
--     with check ((user_id = auth.uid()) or public.pujanow_shares_booking_with(user_id) or public.pujanow_is_admin());
-- ============================================================================

begin;

do $$
declare
  v_check text;
begin
  -- 1. Step 1 must be in place: all four notification triggers, enabled, on the right functions.
  if (select count(*) from pg_trigger t
       where not t.tgisinternal and t.tgenabled = 'O' and (t.tgrelid, t.tgname, t.tgfoid) in (
         (to_regclass('public.bookings')::oid, 'pn_bookings_notify_new_request'::name, to_regprocedure('public.pujanow_bookings_notify_new_request()')::oid),
         (to_regclass('public.bookings')::oid, 'pn_bookings_notify_assignment'::name, to_regprocedure('public.pujanow_bookings_notify_assignment()')::oid),
         (to_regclass('public.samagri_orders')::oid, 'pn_samagri_orders_notify'::name, to_regprocedure('public.pujanow_samagri_orders_notify()')::oid),
         (to_regclass('public.samagri_orders')::oid, 'pn_samagri_orders_notify_status'::name, to_regprocedure('public.pujanow_samagri_orders_notify()')::oid))) <> 4 then
    raise exception 'Step 1 (notifications_live_reconciliation.sql) is not fully applied: a notification trigger is missing, disabled or points to another function. Nothing was changed.';
  end if;

  -- 2. The policy must exist as a permissive INSERT policy for authenticated.
  select with_check into v_check from pg_policies
   where schemaname = 'public' and tablename = 'notifications' and policyname = 'pn_notifications_insert'
     and cmd = 'INSERT' and roles = '{authenticated}' and permissive = 'PERMISSIVE';
  if not found then
    raise exception 'Policy pn_notifications_insert is missing or is not a permissive INSERT policy for authenticated. Nothing was changed.';
  end if;

  -- 3. Its current check must be exactly the pre-step-2 policy (as in the 2 Dec snapshot).
  if v_check = '((user_id = auth.uid()) OR pujanow_is_admin())' then
    raise exception 'pn_notifications_insert is already tightened (step 2 was applied before). Nothing was changed.';
  end if;
  if v_check is distinct from '((user_id = auth.uid()) OR pujanow_shares_booking_with(user_id) OR pujanow_is_admin())' then
    raise exception 'pn_notifications_insert has an unexpected check: %. Review it first. Nothing was changed.', coalesce(v_check, '(none)');
  end if;
end $$;

alter policy pn_notifications_insert on public.notifications
  with check ((user_id = auth.uid()) or public.pujanow_is_admin());

commit;

-- Next: run supabase/manual/verify_notifications_live.sql again; "insert_policy_state" should be "own_or_admin".
