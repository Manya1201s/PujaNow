-- =====================================================================================================
-- PujaNow: UNDO of booking_cancel_wording_fix.sql (manual, live project ezadlkpczmbtqjbrjxyc)
-- =====================================================================================================
-- NOT APPLIED. Run by hand in the SQL Editor (role postgres) only if the wording fix must be reverted.
--
-- Restores pujanow_bookings_after_status_change() to the exact definition seen on live in the 2 Dec 2026
-- snapshot (supabase/manual/live_schema_snapshot_2026-12-02.txt, functions[], line endings normalised).
-- Changes nothing else. Notifications already delivered are not changed or removed.
--
-- Preflight (any failure raises, nothing is changed):
--   1. the function is currently exactly the wording-fix version (md5 of pg_get_functiondef with line
--      endings normalised = c457ccb0c7adeb55ce7c8aea36f767fd); any other text is refused;
--   2. notifications reconciliation step 1 has NOT been applied (its triggers pn_bookings_notify_new_request /
--      pn_bookings_notify_assignment are absent). If it has, use the undo in
--      notifications_live_reconciliation.sql instead, so the two changes are reverted together;
--   3. trigger pn_bookings_after_status_change is present, enabled and bound to this function.
-- =====================================================================================================

begin;

do $$
declare
  v_fn  oid := to_regprocedure('public.pujanow_bookings_after_status_change()')::oid;
  v_def text;
begin
  if v_fn is null then
    raise exception 'Function public.pujanow_bookings_after_status_change() is missing. Nothing was changed.';
  end if;
  v_def := replace(pg_get_functiondef(v_fn), E'\r', '');   -- line endings normalised to LF
  if md5(v_def) = '2c10d0b4f2af90f7f239c6a38da760b2' then
    raise exception 'The function is already the original 2 Dec version. Nothing was changed.';
  end if;
  if md5(v_def) <> 'c457ccb0c7adeb55ce7c8aea36f767fd' then
    raise exception 'The function is not the wording-fix version. Review it before undoing. Nothing was changed.';
  end if;
  if exists (select 1 from pg_trigger
              where tgrelid = to_regclass('public.bookings')
                and tgname in ('pn_bookings_notify_new_request', 'pn_bookings_notify_assignment') and not tgisinternal) then
    raise exception 'Notifications reconciliation step 1 is applied. Use its undo instead. Nothing was changed.';
  end if;
  if not exists (select 1 from pg_trigger
                  where tgrelid = to_regclass('public.bookings') and tgname = 'pn_bookings_after_status_change'
                    and tgfoid = v_fn and tgenabled = 'O' and not tgisinternal) then
    raise exception 'Trigger pn_bookings_after_status_change is missing, disabled or changed. Nothing was changed.';
  end if;
end $$;

CREATE OR REPLACE FUNCTION public.pujanow_bookings_after_status_change()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_pandit_profile uuid;
  v_when   text := to_char(new.scheduled_date, 'FMDD Mon YYYY') || ' at ' || new.scheduled_time;
  v_what   text := new.puja_name || ' on ' || v_when || ' (' || new.booking_ref || ')';
  v_by_customer boolean := auth.uid() is not null and auth.uid() = new.customer_id;
  v_pandit text := coalesce(new.pandit_name, 'Your pandit');
begin
  select profile_id into v_pandit_profile from public.pandits where id = new.pandit_id;

  -- Devotee
  insert into public.notifications (user_id, type, title, body, link)
  select new.customer_id, x.type, x.title, x.body, '/dashboard/bookings'
  from (values
    ('confirmed', 'booking_confirmed', 'Booking accepted',
       v_pandit || ' accepted your booking for ' || v_what || '.'),
    ('rejected',  'booking_rejected',  'Booking request declined',
       v_pandit || ' declined your booking for ' || v_what || '. Reason: ' || coalesce(new.rejection_reason, 'not given') || ' You can book another pandit.'),
    ('cancelled', 'booking_cancelled', 'Booking cancelled',
       case when v_by_customer then 'You cancelled your booking for ' || v_what || '.'
            else 'Your booking for ' || v_what || ' was cancelled by ' || v_pandit || '.' end),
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
         'You accepted ' || v_what || ' for ' || new.customer_name || '.'),
      ('rejected',  'booking_rejected',  'Booking declined',
         'You declined ' || v_what || '. The devotee has been notified.'),
      ('cancelled', 'booking_cancelled', 'Booking cancelled',
         case when v_by_customer then new.customer_name || ' cancelled ' || v_what || '.'
              else 'You cancelled ' || v_what || '. The devotee has been notified.' end),
      ('completed', 'message',           'Puja marked completed',
         v_what || ' is marked as completed.')
    ) as x(status, type, title, body)
    where x.status = new.status;
  end if;

  return null;
end;
$function$;

commit;
