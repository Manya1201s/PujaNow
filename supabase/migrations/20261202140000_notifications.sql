-- ============================================================================
-- PujaNow: notifications — server-side events, safer inserts, realtime
-- Target: the live database in supabase/manual/live_schema_snapshot.json.
-- Uses the existing public.notifications table; no new notification system.
-- Every existing notification row is kept. Safe to re-run. One transaction.
--
--  1. notifications.type also allows 'order_update' (Samagri orders). Existing
--     types are unchanged.
--  2. New links must point inside the site ('/...', not '//host' or 'https://...').
--     Added NOT VALID: existing rows are not checked or changed.
--  3. New booking request -> assigned pandit: created by the database when the
--     booking is inserted (was a separate browser insert that could fail).
--  4. Pandit (re)assigned -> devotee, new pandit and previous pandit: created by
--     the database only when pandit_id actually changes, so a retried or repeated
--     assignment cannot notify twice.
--  5. pujanow_bookings_after_status_change: same events as before (fires once per
--     status change), but a cancellation or confirmation made by PujaNow (an admin)
--     is no longer described as made by the pandit.
--  6. Samagri orders: "order placed" -> customer and admins; status changes ->
--     customer. Once per insert / per actual status change.
--  7. Inserting notifications directly from the browser is limited to your own
--     inbox or an admin. Before, any customer/pandit sharing a booking could write
--     arbitrary notifications (any title, body and link) into the other's inbox.
--     Reading, mark-as-read and delete rules are unchanged.
--  8. Realtime: public.notifications is added to the supabase_realtime publication
--     (if it exists) so unread counts update live. Realtime applies RLS, so each
--     user only receives their own rows.
--
-- Run BEFORE deploying the frontend that stops inserting these notifications
-- itself (otherwise new booking requests would briefly go un-notified).
--
-- Undo (as "postgres"):
--   drop trigger pn_bookings_notify_new_request on public.bookings;
--   drop trigger pn_bookings_notify_assignment on public.bookings;
--   drop trigger pn_samagri_orders_notify on public.samagri_orders;
--   drop function public.pujanow_bookings_notify_new_request();
--   drop function public.pujanow_bookings_notify_assignment();
--   drop function public.pujanow_samagri_orders_notify();
--   -- restore the previous pujanow_bookings_after_status_change from live_schema_snapshot.json
--   alter policy pn_notifications_insert on public.notifications with check
--     ((user_id = auth.uid()) or public.pujanow_shares_booking_with(user_id) or public.pujanow_is_admin());
--   alter table public.notifications drop constraint notifications_link_internal;
--   alter publication supabase_realtime drop table public.notifications;
--   -- the widened type check can stay (or be narrowed once no 'order_update' rows exist)
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.notifications') is null or to_regclass('public.bookings') is null
     or to_regclass('public.pandits') is null or to_regclass('public.samagri_orders') is null then
    raise exception 'Expected PujaNow tables are missing. Nothing was changed.';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'notifications' and policyname = 'pn_notifications_insert') then
    raise exception 'Expected policy pn_notifications_insert is missing. Nothing was changed.';
  end if;
  if exists (select 1 from public.notifications where type not in ('booking_request','booking_accepted','booking_rejected',
               'booking_confirmed','booking_cancelled','payment_status','reminder','message','admin_announcement','order_update')) then
    raise exception 'notifications contains an unexpected type. Nothing was changed.';
  end if;
end $$;


-- 1. Types ---------------------------------------------------------------------
alter table public.notifications drop constraint if exists notifications_type_check;
alter table public.notifications add constraint notifications_type_check check (type = any (array[
  'booking_request','booking_accepted','booking_rejected','booking_confirmed','booking_cancelled',
  'payment_status','reminder','message','admin_announcement','order_update']::text[]));


-- 2. Internal links only (new rows) ----------------------------------------------
do $$
begin
  if not exists (select 1 from pg_constraint where conrelid = 'public.notifications'::regclass and conname = 'notifications_link_internal') then
    alter table public.notifications add constraint notifications_link_internal
      check (link is null or (left(link, 1) = '/' and left(link, 2) <> '//' and position(E'\\' in link) = 0 and char_length(link) <= 300))
      not valid;
  end if;
end $$;


-- 3. New booking request -> pandit ------------------------------------------------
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

drop trigger if exists pn_bookings_notify_new_request on public.bookings;
create trigger pn_bookings_notify_new_request
  after insert on public.bookings
  for each row execute function public.pujanow_bookings_notify_new_request();


-- 4. Pandit (re)assigned ------------------------------------------------------------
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

drop trigger if exists pn_bookings_notify_assignment on public.bookings;
create trigger pn_bookings_notify_assignment
  after update of pandit_id on public.bookings
  for each row
  when (old.pandit_id is distinct from new.pandit_id and new.pandit_id is not null)
  execute function public.pujanow_bookings_notify_assignment();


-- 5. Status changes: who did it ------------------------------------------------------
-- Same trigger (pn_bookings_after_status_change, WHEN status changed) and same events as the live
-- version in live_schema_snapshot.json; only the wording for changes made by PujaNow is new.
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


-- 6. Samagri orders -------------------------------------------------------------------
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
            'Your Samagri order ' || new.order_ref || ' has been received and is awaiting confirmation. '
              || 'You pay on delivery.',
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

drop trigger if exists pn_samagri_orders_notify on public.samagri_orders;
create trigger pn_samagri_orders_notify
  after insert on public.samagri_orders
  for each row execute function public.pujanow_samagri_orders_notify();

drop trigger if exists pn_samagri_orders_notify_status on public.samagri_orders;
create trigger pn_samagri_orders_notify_status
  after update of status on public.samagri_orders
  for each row
  when (old.status is distinct from new.status)
  execute function public.pujanow_samagri_orders_notify();


-- 7. Browser inserts: own inbox or admin only --------------------------------------------
alter policy pn_notifications_insert on public.notifications
  with check ((user_id = auth.uid()) or public.pujanow_is_admin());


-- 8. Realtime ---------------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications') then
    execute 'alter publication supabase_realtime add table public.notifications';
  end if;
end $$;

commit;


/*
================================================================================
 VERIFY (read-only, run after this file)
================================================================================
select
  (select count(*) from pg_trigger where not tgisinternal and tgname in
     ('pn_bookings_notify_new_request','pn_bookings_notify_assignment','pn_samagri_orders_notify',
      'pn_samagri_orders_notify_status','pn_bookings_after_status_change'))                  as triggers_5,
  (select with_check from pg_policies where tablename = 'notifications' and policyname = 'pn_notifications_insert') as insert_policy,
  exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'notifications') as realtime_on,
  (select count(*) from public.notifications)                                                as notifications_kept;
================================================================================
*/
