-- ============================================================================
-- PujaNow: secure Samagri orders (step 2 of 2) — close the old direct-insert path
--
-- RUN ONLY AFTER:
--   1. 20261202120000_samagri_secure_orders.sql has been run, and
--   2. the frontend that places orders through pujanow_create_samagri_order
--      (src/lib/data.ts createSamagriOrder) is deployed.
-- Running it earlier makes checkout fail for visitors still on the old frontend.
--
-- After this, signed-in customers can no longer insert into samagri_orders or
-- samagri_order_items directly (where they could set their own total, create an
-- order without items, skip stock, or add items to a pending order later). Orders
-- are created only by pujanow_create_samagri_order. Reading orders, order history,
-- admin status changes and admin deletes are unchanged. Policies keep their names;
-- nothing is dropped. Safe to re-run.
--
-- Undo (as "postgres"): re-run section 4 of 20261202120000_samagri_secure_orders.sql.
-- ============================================================================

begin;

do $$
begin
  if to_regprocedure('public.pujanow_create_samagri_order(jsonb, text, text, text, text)') is null then
    raise exception 'Run 20261202120000_samagri_secure_orders.sql first. Nothing was changed.';
  end if;
end $$;

-- Only an admin may insert an order row directly (there is no admin screen that does; kept for manual fixes),
-- and never one that claims reserved stock.
alter policy pn_samagri_orders_insert on public.samagri_orders
  with check (public.pujanow_is_admin() and (stock_reserved = false));

-- Only an admin may insert order items directly, and never into an order that holds reserved stock.
alter policy pn_samagri_order_items_insert on public.samagri_order_items
  with check (
    public.pujanow_is_admin()
    and not exists (select 1 from public.samagri_orders o
                     where o.id = samagri_order_items.order_id and o.stock_reserved)
  );

commit;
