-- ============================================================================
-- PujaNow: reviews cannot be moved to another pandit or booking
-- Target: the live database in supabase/manual/live_schema_snapshot.json.
--
-- Found in the RLS audit (2026-12-02): pn_reviews_update lets a customer update
-- their own review with only "customer_id = auth.uid()" checked, so after posting
-- a legitimate review for a completed booking they could change its pandit_id
-- (or booking_id) and make a "verified" review appear on any pandit they never
-- booked. Nothing in the app changes these fields after a review is posted.
--
-- This adds a BEFORE UPDATE guard (same pattern as pujanow_pandits_guard): for
-- non-admins, booking_id, pandit_id, customer_id and created_at cannot change.
-- Rating, comment and is_published stay editable exactly as before (whether
-- customers may publish their own reviews without moderation is a business
-- decision, unchanged here). Admins and the SQL editor are not restricted.
-- No policy is changed. No data is changed. Safe to re-run. One transaction.
--
-- Undo (as "postgres"):
--   drop trigger pn_reviews_guard on public.reviews;
--   drop function public.pujanow_reviews_guard();
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.reviews') is null or to_regprocedure('public.pujanow_is_admin()') is null then
    raise exception 'Expected PujaNow objects are missing. Nothing was changed.';
  end if;
end $$;

create or replace function public.pujanow_reviews_guard()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  if auth.uid() is null or public.pujanow_is_admin() then
    return new;
  end if;
  if new.booking_id  is distinct from old.booking_id
     or new.pandit_id   is distinct from old.pandit_id
     or new.customer_id is distinct from old.customer_id
     or new.created_at  is distinct from old.created_at then
    raise exception 'Only the rating and comment of a review can be changed' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.pujanow_reviews_guard() from public, anon, authenticated;

drop trigger if exists pn_reviews_guard on public.reviews;
create trigger pn_reviews_guard
  before update on public.reviews
  for each row execute function public.pujanow_reviews_guard();

commit;
