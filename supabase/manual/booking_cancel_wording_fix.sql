-- =====================================================================================================
-- PujaNow: booking status-change notification wording fix (manual, live project ezadlkpczmbtqjbrjxyc)
-- =====================================================================================================
-- NOT APPLIED. Review, then run by hand in the Supabase SQL Editor (role postgres). Never via db push.
--
-- Problem (live, 2 Dec 2026 snapshot): pujanow_bookings_after_status_change() only recognises the
-- customer as an actor. Any other change is worded as if the pandit made it, so:
--   * an admin cancellation tells the devotee "...was cancelled by <pandit name>." and leaves out the
--     reason;
--   * "Confirm on Pandit's Behalf" tells the devotee "<pandit name> accepted your booking..." and tells
--     the pandit "You accepted...".
--
-- Change: replaces that ONE function. The body is copied verbatim from section 5 of
-- notifications_live_reconciliation.sql (identical to the repository migration
-- 20261202140000_notifications.sql). The actor is now 'customer', 'pandit' (the signed-in user owns the
-- booking's pandit profile) or 'pujanow' (an admin, or the SQL Editor with no signed-in user).
--
--   Event                  Actor     Devotee is told                                      Pandit is told
--   cancelled              pujanow   "...was cancelled by PujaNow. Reason: <reason>"      "PujaNow cancelled ..."
--                                    (" Reason: ..." only when a non-blank reason exists)
--   cancelled              pandit    "...was cancelled by <pandit>."  (unchanged)         "You cancelled ..." (unchanged)
--   cancelled              customer  "You cancelled ..."  (unchanged)                     "<name> cancelled ..." (unchanged)
--   confirmed              pujanow   "Your booking for ... with <pandit> is confirmed."   "PujaNow confirmed ... on your behalf."
--   confirmed              pandit    "<pandit> accepted your booking ..." (unchanged)     "You accepted ..." (unchanged)
--   rejected / completed   any       unchanged
--
-- Not changed: the trigger itself (pn_bookings_after_status_change, AFTER UPDATE, WHEN status changed),
-- notification types, recipients, links, any other trigger or function, policies, constraints,
-- publications, grants (CREATE OR REPLACE keeps the existing ones), and all table rows. The booking card
-- in the devotee's dashboard keeps showing bookings.cancellation_reason as before.
--
-- Compatibility:
--   * notifications_live_reconciliation.sql (step 1) can still run afterwards: its preflight accepts a
--     function containing v_actor, and it re-creates the identical body.
--   * Running this file after step 1 is accepted too and changes nothing.
--   * verify_notifications_live.sql: fn_status_change_new_wording becomes true; step1_ok stays false
--     until step 1 is applied.
--
-- Preflight (any failure raises, the transaction is aborted, nothing is changed):
--   1. the function exists and is exactly the 2 Dec live version or exactly this file's version
--      (md5 of pg_get_functiondef with line endings normalised; any other text is refused);
--   2. trigger pn_bookings_after_status_change exists on public.bookings, is enabled, calls this
--      function and fires only when the status changes;
--   3. the bookings columns the function reads all exist.
--
-- Undo: booking_cancel_wording_fix_rollback.sql (restores the exact 2 Dec live definition). Already
-- delivered notifications are not changed by either file.
--
-- Read-only check after running:
--   select position('v_actor' in pg_get_functiondef('public.pujanow_bookings_after_status_change()'::regprocedure)) > 0
--      and position('was cancelled by PujaNow.' in pg_get_functiondef('public.pujanow_bookings_after_status_change()'::regprocedure)) > 0
--      as wording_fix_applied;
-- =====================================================================================================

begin;

do $$
declare
  v_fn  oid := to_regprocedure('public.pujanow_bookings_after_status_change()')::oid;
  v_def text;
begin
  -- 1. Function: exactly the live version seen on 2 Dec, or already this version.
  if v_fn is null then
    raise exception 'Function public.pujanow_bookings_after_status_change() is missing. Nothing was changed.';
  end if;
  -- md5 of pg_get_functiondef with line endings normalised to LF:
  --   2c10d0b4… = the 2 Dec live version (stored there with CRLF, raw md5 7daad51a…)
  --   c457ccb0… = this file's version (identical in reconciliation step 1 and the repo migration)
  v_def := replace(pg_get_functiondef(v_fn), E'\r', '');
  if md5(v_def) not in ('2c10d0b4f2af90f7f239c6a38da760b2', 'c457ccb0c7adeb55ce7c8aea36f767fd') then
    raise exception 'pujanow_bookings_after_status_change differs from the 2 Dec snapshot. Review it before running this. Nothing was changed.';
  end if;

  -- 2. Trigger: present, enabled, bound to this function, fires only on a status change.
  if not exists (
    select 1 from pg_trigger t
     where t.tgrelid = to_regclass('public.bookings')
       and t.tgname = 'pn_bookings_after_status_change'
       and t.tgfoid = v_fn
       and t.tgenabled = 'O'
       and not t.tgisinternal
       and pg_get_triggerdef(t.oid) like '%AFTER UPDATE ON public.bookings FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status))%') then
    raise exception 'Trigger pn_bookings_after_status_change is missing, disabled or changed. Nothing was changed.';
  end if;

  -- 3. Columns the function reads.
  if (select count(*) from information_schema.columns
       where table_schema = 'public' and table_name = 'bookings'
         and column_name in ('id','customer_id','customer_name','pandit_id','pandit_name','puja_name','scheduled_date',
                             'scheduled_time','booking_ref','status','rejection_reason','cancellation_reason')) <> 12
     or (select count(*) from information_schema.columns
          where table_schema = 'public' and table_name = 'pandits' and column_name in ('id','profile_id')) <> 2 then
    raise exception 'A column used by the notification function is missing. Nothing was changed.';
  end if;
end $$;

-- Status changes: who did it ---------------------------------------------------------------------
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

commit;
