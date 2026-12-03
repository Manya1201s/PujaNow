-- ============================================================================
-- PujaNow: notifications — reconciliation for the LIVE database (step 1 of 2)
-- FOR REVIEW. Do not run until approved. Run manually in the Supabase SQL Editor as "postgres".
--
-- Evidence: supabase/manual/live_schema_snapshot_2026-12-02.txt
--   (inspect_live_schema_v2.sql, generated 2026-12-02 18:41:13 UTC, PostgreSQL 17.11, user postgres)
--   None of the objects of supabase/migrations/20261202140000_notifications.sql are on live:
--   no pn_bookings_notify_new_request / pn_bookings_notify_assignment / pn_samagri_orders_notify(_status)
--   triggers or their functions, no 'order_update' type, no notifications_link_internal, the old
--   pn_notifications_insert policy, and notifications is not in supabase_realtime.
--
-- What this file does (same content as the repository migration, with the differences listed below):
--   1. notifications_type_check also allows 'order_update'. Existing types unchanged.
--   2. notifications_link_internal: new rows must link inside the site. NOT VALID (old rows untouched).
--   3. New booking request -> the assigned pandit is notified by the database.
--   4. Pandit assigned / replaced -> devotee, new pandit and previous pandit, only when pandit_id changes.
--   5. pujanow_bookings_after_status_change: same trigger, same events; changes made by PujaNow (an
--      admin) are no longer described as made by the pandit.
--   6. Samagri orders: order placed -> customer and admins; status changed -> customer.
--   7. notifications is added to the supabase_realtime publication.
--
-- Differences from supabase/migrations/20261202140000_notifications.sql (deliberate):
--   a. The insert-policy tightening is NOT in this file. It is step 2
--      (notifications_live_reconciliation_step2_insert_policy.sql), to run only after the frontend
--      that no longer writes into other users' inboxes is deployed. The live frontend may still do so.
--   b. Stricter preflight: stops if the live status-change function is not exactly the version in the
--      snapshot, if any unexpected trigger exists on bookings / samagri_orders / notifications, or if an
--      existing notification link would break the new link rule.
--   c. "You pay on delivery." in the order-placed message is only added for cash / UPI on delivery.
--   d. "create or replace trigger" instead of drop + create (same result, PostgreSQL 14+).
--
-- Not touched: notification rows (none changed or deleted), the read / mark-as-read / delete policies,
-- bookings and marketplace triggers (pn_bookings_notify_admins, guard, prepare_insert), payments.
--
-- Safe to re-run: every step checks the current state first. One transaction: an error changes nothing.
--
-- Undo (as "postgres"), if ever needed:
--   drop trigger if exists pn_bookings_notify_new_request on public.bookings;
--   drop trigger if exists pn_bookings_notify_assignment on public.bookings;
--   drop trigger if exists pn_samagri_orders_notify on public.samagri_orders;
--   drop trigger if exists pn_samagri_orders_notify_status on public.samagri_orders;
--   drop function if exists public.pujanow_bookings_notify_new_request();
--   drop function if exists public.pujanow_bookings_notify_assignment();
--   drop function if exists public.pujanow_samagri_orders_notify();
--   -- restore pujanow_bookings_after_status_change from live_schema_snapshot_2026-12-02.txt (functions[])
--   alter table public.notifications drop constraint if exists notifications_link_internal;
--   alter publication supabase_realtime drop table public.notifications;
--   -- the widened type check can stay (narrow it only once no 'order_update' rows exist)
-- ============================================================================

begin;

-- 0. Preflight: stop before changing anything if live differs from the snapshot -----------------
do $$
declare
  v_def     text;
  v_unknown text;
  v_bad     int;
begin
  if to_regclass('public.notifications') is null or to_regclass('public.bookings') is null
     or to_regclass('public.pandits') is null or to_regclass('public.samagri_orders') is null
     or to_regclass('public.profiles') is null then
    raise exception 'Expected PujaNow tables are missing. Nothing was changed.';
  end if;

  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notifications'
                  and policyname = 'pn_notifications_insert') then
    raise exception 'Expected policy pn_notifications_insert is missing. Nothing was changed.';
  end if;

  -- Columns the new functions read.
  if (select count(*) from information_schema.columns where table_schema = 'public' and (
        (table_name = 'bookings' and column_name in ('pandit_id','customer_id','customer_name','puja_name','scheduled_date',
                                                     'scheduled_time','city','booking_ref','status','pandit_name',
                                                     'rejection_reason','cancellation_reason'))
     or (table_name = 'samagri_orders' and column_name in ('customer_id','order_ref','city','status','payment_method'))
     or (table_name = 'pandits' and column_name in ('profile_id','display_name'))
     or (table_name = 'profiles' and column_name = 'role'))) <> 20 then
    raise exception 'A column used by the notification functions is missing. Nothing was changed.';
  end if;

  if exists (select 1 from public.notifications where type not in ('booking_request','booking_accepted','booking_rejected',
               'booking_confirmed','booking_cancelled','payment_status','reminder','message','admin_announcement','order_update')) then
    raise exception 'notifications contains an unexpected type. Nothing was changed.';
  end if;

  -- Existing links must already satisfy the new rule; otherwise something still writes such links and
  -- would start failing once the rule exists.
  select count(*) into v_bad from public.notifications
   where link is not null and not (left(link, 1) = '/' and left(link, 2) <> '//' and position(E'\\' in link) = 0 and char_length(link) <= 300);
  if v_bad > 0 then
    raise exception '% existing notification(s) have a link outside the site. Review them first. Nothing was changed.', v_bad;
  end if;

  -- The status-change function is replaced only if it is exactly the version seen in the snapshot
  -- (md5 of pg_get_functiondef; live stores it with Windows line endings, so the md5 with line endings
  -- removed is accepted too) or already this file's version (re-run).
  v_def := pg_get_functiondef('public.pujanow_bookings_after_status_change()'::regprocedure);
  if md5(v_def) <> '7daad51aed1dd90818cdc44df836c79a'
     and md5(replace(v_def, E'\r', '')) <> '2c10d0b4f2af90f7f239c6a38da760b2'
     and position('v_actor' in v_def) = 0 then
    raise exception 'pujanow_bookings_after_status_change differs from the 2 Dec snapshot. Review it before running this. Nothing was changed.';
  end if;
  if not exists (select 1 from pg_trigger where tgrelid = 'public.bookings'::regclass and tgname = 'pn_bookings_after_status_change'
                  and tgfoid = 'public.pujanow_bookings_after_status_change()'::regprocedure and not tgisinternal) then
    raise exception 'Trigger pn_bookings_after_status_change is missing or points elsewhere. Nothing was changed.';
  end if;

  -- No unexpected triggers (another trigger could already send these notifications -> duplicates).
  select string_agg(c.relname || '.' || t.tgname, ', ') into v_unknown
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
     and (c.relname, t.tgname) not in (
       ('bookings','pn_bookings_after_status_change'), ('bookings','pn_bookings_guard_update'),
       ('bookings','pn_bookings_notify_admins'), ('bookings','pn_bookings_prepare_insert'), ('bookings','pn_set_updated_at'),
       ('bookings','pn_bookings_notify_new_request'), ('bookings','pn_bookings_notify_assignment'),
       ('samagri_orders','pn_orders_guard_update'), ('samagri_orders','pn_set_updated_at'),
       ('samagri_orders','pn_samagri_orders_notify'), ('samagri_orders','pn_samagri_orders_notify_status'),
       ('samagri_orders','pn_samagri_orders_stock'), ('samagri_orders','pn_samagri_orders_stock_delete'))
     and c.relname in ('bookings', 'samagri_orders', 'notifications');
  if v_unknown is not null then
    raise exception 'Unexpected trigger(s): %. Review them before running this. Nothing was changed.', v_unknown;
  end if;
end $$;


-- 1. Types: allow 'order_update' (only if not allowed yet) ----------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass
                  and conname = 'notifications_type_check' and pg_get_constraintdef(oid) like '%''order_update''%') then
    alter table public.notifications drop constraint if exists notifications_type_check;
    alter table public.notifications add constraint notifications_type_check check (type = any (array[
      'booking_request','booking_accepted','booking_rejected','booking_confirmed','booking_cancelled',
      'payment_status','reminder','message','admin_announcement','order_update']::text[]));
  end if;
end $$;


-- 2. Internal links only (new rows) ----------------------------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_link_internal') then
    alter table public.notifications add constraint notifications_link_internal
      check (link is null or (left(link, 1) = '/' and left(link, 2) <> '//' and position(E'\\' in link) = 0 and char_length(link) <= 300))
      not valid;
  end if;
end $$;


-- 3. New booking request -> pandit ------------------------------------------------------------------
create or replace function public.pujanow_bookings_notify_new_request()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile uuid;
begin
  if new.pandit_id is null or new.status <> 'pending' then
    return null;
  end if;
  select profile_id into v_profile from public.pandits where id = new.pandit_id;
  if v_profile is null then
    return null;
  end if;
  insert into public.notifications (user_id, type, title, body, link)
  values (v_profile, 'booking_request', 'New booking request',
          coalesce(new.customer_name, 'A devotee') || ' requested ' || new.puja_name || ' on '
            || to_char(new.scheduled_date, 'FMDD Mon YYYY') || ' at ' || new.scheduled_time || ' in ' || new.city
            || '. Tap to accept or decline.',
          '/pandit-dashboard/bookings?booking=' || new.id);
  return null;
end;
$$;
revoke all on function public.pujanow_bookings_notify_new_request() from public, anon, authenticated;

create or replace trigger pn_bookings_notify_new_request
  after insert on public.bookings
  for each row execute function public.pujanow_bookings_notify_new_request();


-- 4. Pandit (re)assigned ------------------------------------------------------------------------------
create or replace function public.pujanow_bookings_notify_assignment()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_new_profile uuid;
  v_old_profile uuid;
  v_what text := new.puja_name || ' on ' || to_char(new.scheduled_date, 'FMDD Mon YYYY') || ' at ' || new.scheduled_time
                 || ' (' || new.booking_ref || ')';
  v_name text;
begin
  select profile_id, display_name into v_new_profile, v_name from public.pandits where id = new.pandit_id;
  v_name := coalesce(new.pandit_name, v_name, 'A pandit');
  if old.pandit_id is not null then
    select profile_id into v_old_profile from public.pandits where id = old.pandit_id;
  end if;

  insert into public.notifications (user_id, type, title, body, link)
  values (new.customer_id, 'message',
          case when old.pandit_id is null then 'Pandit assigned' else 'Your pandit has changed' end,
          v_name || ' has been ' || case when old.pandit_id is null then 'assigned' else 'assigned instead' end
            || ' for ' || v_what || '.' || case when new.status = 'pending' then ' They will confirm shortly.' else '' end,
          '/dashboard/bookings');

  if v_new_profile is not null then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_new_profile, 'booking_request', 'New booking assigned to you',
            'PujaNow assigned you ' || v_what || ' in ' || new.city || '.'
              || case when new.status = 'pending' then ' Tap to accept or decline.' else '' end,
            '/pandit-dashboard/bookings?booking=' || new.id);
  end if;

  if v_old_profile is not null and v_old_profile is distinct from v_new_profile then
    insert into public.notifications (user_id, type, title, body, link)
    values (v_old_profile, 'message', 'Booking reassigned',
            v_what || ' has been reassigned to another pandit by PujaNow.',
            '/pandit-dashboard/bookings');
  end if;
  return null;
end;
$$;
revoke all on function public.pujanow_bookings_notify_assignment() from public, anon, authenticated;

create or replace trigger pn_bookings_notify_assignment
  after update of pandit_id on public.bookings
  for each row
  when (old.pandit_id is distinct from new.pandit_id and new.pandit_id is not null)
  execute function public.pujanow_bookings_notify_assignment();


-- 5. Status changes: who did it ---------------------------------------------------------------------
-- Same trigger (pn_bookings_after_status_change, WHEN status changed) and the same events as the live
-- version; only the wording for changes made by PujaNow is new. Identical to the repository migration.
create or replace function public.pujanow_bookings_after_status_change()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_pandit_profile uuid;
  v_when   text := to_char(new.scheduled_date, 'FMDD Mon YYYY') || ' at ' || new.scheduled_time;
  v_what   text := new.puja_name || ' on ' || v_when || ' (' || new.booking_ref || ')';
  v_pandit text := coalesce(new.pandit_name, 'Your pandit');
  v_actor  text;   -- 'customer' | 'pandit' | 'pujanow' (an admin, or a change without a signed-in user)
  v_reason text := nullif(btrim(coalesce(to_jsonb(new) ->> 'cancellation_reason', '')), '');
begin
  select profile_id into v_pandit_profile from public.pandits where id = new.pandit_id;
  v_actor := case when auth.uid() is not null and auth.uid() = new.customer_id then 'customer'
                  when auth.uid() is not null and auth.uid() = v_pandit_profile then 'pandit'
                  else 'pujanow' end;

  -- Devotee
  insert into public.notifications (user_id, type, title, body, link)
  select new.customer_id, x.type, x.title, x.body, '/dashboard/bookings'
  from (values
    ('confirmed', 'booking_confirmed', 'Booking accepted',
       case when v_actor = 'pandit' then v_pandit || ' accepted your booking for ' || v_what || '.'
            else 'Your booking for ' || v_what || ' with ' || v_pandit || ' is confirmed.' end),
    ('rejected',  'booking_rejected',  'Booking request declined',
       v_pandit || ' declined your booking for ' || v_what || '. Reason: ' || coalesce(new.rejection_reason, 'not given') || ' You can book another pandit.'),
    ('cancelled', 'booking_cancelled', 'Booking cancelled',
       case when v_actor = 'customer' then 'You cancelled your booking for ' || v_what || '.'
            when v_actor = 'pandit'   then 'Your booking for ' || v_what || ' was cancelled by ' || v_pandit || '.'
            else 'Your booking for ' || v_what || ' was cancelled by PujaNow.' || coalesce(' Reason: ' || v_reason, '') end),
    ('completed', 'message',           'Puja completed',
       'Your ' || v_what || ' is marked as completed. Thank you for booking with PujaNow.')
  ) as x(status, type, title, body)
  where x.status = new.status;

  -- Pandit (when the booking is assigned to a pandit with a login account)
  if v_pandit_profile is not null then
    insert into public.notifications (user_id, type, title, body, link)
    select v_pandit_profile, x.type, x.title, x.body, '/pandit-dashboard/bookings?booking=' || new.id
    from (values
      ('confirmed', 'booking_accepted',  'Booking accepted',
         case when v_actor = 'pandit' then 'You accepted ' || v_what || ' for ' || new.customer_name || '.'
              else 'PujaNow confirmed ' || v_what || ' for ' || new.customer_name || ' on your behalf.' end),
      ('rejected',  'booking_rejected',  'Booking declined',
         'You declined ' || v_what || '. The devotee has been notified.'),
      ('cancelled', 'booking_cancelled', 'Booking cancelled',
         case when v_actor = 'customer' then new.customer_name || ' cancelled ' || v_what || '.'
              when v_actor = 'pandit'   then 'You cancelled ' || v_what || '. The devotee has been notified.'
              else 'PujaNow cancelled ' || v_what || '. The devotee has been notified.' end),
      ('completed', 'message',           'Puja marked completed',
         v_what || ' is marked as completed.')
    ) as x(status, type, title, body)
    where x.status = new.status;
  end if;

  return null;
end;
$$;


-- 6. Samagri orders ------------------------------------------------------------------------------------
create or replace function public.pujanow_samagri_orders_notify()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, title, body, link)
    values (new.customer_id, 'order_update', 'Order placed',
            'Your Samagri order ' || new.order_ref || ' has been received and is awaiting confirmation.'
              || case when new.payment_method in ('cod', 'upi_on_delivery') then ' You pay on delivery.' else '' end,
            '/dashboard/orders');
    insert into public.notifications (user_id, type, title, body, link)
    select pr.id, 'order_update', 'New Samagri order',
           'Order ' || new.order_ref || ' was placed for delivery in ' || new.city || '. Review and update its status.',
           '/admin/samagri-orders'
      from public.profiles pr
     where pr.role = 'admin' and pr.id <> new.customer_id;
    return null;
  end if;

  -- UPDATE (the trigger only fires when the status actually changed)
  insert into public.notifications (user_id, type, title, body, link)
  select new.customer_id, 'order_update', x.title, x.body, '/dashboard/orders'
    from (values
      ('pending',   'Order back in progress', 'Your Samagri order ' || new.order_ref || ' is pending again. We will update you soon.'),
      ('paid',      'Payment received',       'We received the payment for your Samagri order ' || new.order_ref || '.'),
      ('shipped',   'Order shipped',          'Your Samagri order ' || new.order_ref || ' is on its way.'),
      ('delivered', 'Order delivered',        'Your Samagri order ' || new.order_ref || ' has been delivered. Thank you for shopping with PujaNow.'),
      ('cancelled', 'Order cancelled',        'Your Samagri order ' || new.order_ref || ' was cancelled. Contact us if you have any questions.')
    ) as x(status, title, body)
   where x.status = new.status;
  return null;
end;
$$;
revoke all on function public.pujanow_samagri_orders_notify() from public, anon, authenticated;

create or replace trigger pn_samagri_orders_notify
  after insert on public.samagri_orders
  for each row execute function public.pujanow_samagri_orders_notify();

create or replace trigger pn_samagri_orders_notify_status
  after update of status on public.samagri_orders
  for each row
  when (old.status is distinct from new.status)
  execute function public.pujanow_samagri_orders_notify();


-- 7. Realtime (only if the publication exists and the table is not in it yet) -----------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

commit;

-- Next: run supabase/manual/verify_notifications_live.sql (read-only).
