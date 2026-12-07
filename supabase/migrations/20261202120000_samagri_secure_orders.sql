-- ============================================================================
-- PujaNow: secure Samagri order creation and stock handling (step 1 of 2)
--
-- Written against the live schema in supabase/manual/live_schema_snapshot.json
-- (samagri_products / samagri_orders / samagri_order_items, their RLS policies
-- and the triggers pn_order_items_set_price, pn_order_items_sync_total,
-- pn_orders_guard_update). Additive and safe to re-run. Nothing is deleted.
--
-- What it adds:
--   1. samagri_orders.stock_reserved (default false): true only for orders whose
--      stock was taken by the new order function. Orders placed before this
--      migration stay false, so cancelling them never inflates stock.
--   2. public.pujanow_create_samagri_order(...): one transaction that checks the
--      signed-in customer, the delivery details, the payment method and every
--      cart line; locks the products; takes prices from samagri_products (never
--      from the browser); inserts the order and its items; and takes the stock.
--      If anything fails, nothing is created and no stock changes.
--   3. Trigger pn_samagri_orders_stock: when an admin cancels a reserved order its
--      stock goes back; reopening a cancelled order takes it again (refused if
--      there is not enough); deleting an uncancelled reserved order returns it.
--      stock_reserved cannot be changed by updates.
--   4. The existing customer INSERT policies are tightened so the old direct path
--      cannot create orders that claim reserved stock or add items to them.
--
-- The old direct-insert path (used by the current live frontend) keeps working
-- until step 2 (20261202120100_samagri_lock_direct_inserts.sql) is run AFTER the
-- new frontend is deployed.
--
-- Undo (only if needed, as "postgres"):
--   drop trigger pn_samagri_orders_stock on public.samagri_orders;
--   drop trigger pn_samagri_orders_stock_delete on public.samagri_orders;
--   drop function public.pujanow_samagri_orders_stock();
--   drop function public.pujanow_create_samagri_order(jsonb, text, text, text, text);
--   alter policy pn_samagri_orders_insert on public.samagri_orders
--     with check ((customer_id = auth.uid()) and (status = 'pending'));
--   alter policy pn_samagri_order_items_insert on public.samagri_order_items
--     with check (public.pujanow_owns_pending_order(order_id) or public.pujanow_is_admin());
--   -- keep the stock_reserved column (dropping it loses which orders hold stock).
-- ============================================================================

begin;

do $$
begin
  if to_regclass('public.samagri_products') is null or to_regclass('public.samagri_orders') is null
     or to_regclass('public.samagri_order_items') is null or to_regclass('public.profiles') is null then
    raise exception 'Samagri tables are missing; this is not the PujaNow database. Nothing was changed.';
  end if;
  if to_regprocedure('public.pujanow_is_admin()') is null
     or to_regprocedure('public.pujanow_owns_pending_order(uuid)') is null then
    raise exception 'Expected PujaNow helper functions are missing. Nothing was changed.';
  end if;
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'samagri_orders' and policyname = 'pn_samagri_orders_insert')
     or not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'samagri_order_items' and policyname = 'pn_samagri_order_items_insert') then
    raise exception 'Expected Samagri insert policies are missing. Nothing was changed.';
  end if;
end $$;


-- 1. Which orders hold stock ----------------------------------------------------
alter table public.samagri_orders add column if not exists stock_reserved boolean not null default false;
comment on column public.samagri_orders.stock_reserved is
  'True when this order''s quantities were taken from samagri_products.stock by pujanow_create_samagri_order. Set only by that function.';


-- 2. Order creation ---------------------------------------------------------------
create or replace function public.pujanow_create_samagri_order(
  p_items          jsonb,   -- [{"product_id": "<uuid>", "quantity": <whole number>}, ...]
  p_address        text,
  p_city           text,
  p_pincode        text,
  p_payment_method text
) returns public.samagri_orders
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid     uuid := auth.uid();
  v_address text := btrim(coalesce(p_address, ''));
  v_city    text := btrim(coalesce(p_city, ''));
  v_pincode text := btrim(coalesce(p_pincode, ''));
  v_payment text := btrim(coalesce(p_payment_method, ''));
  v_ids     uuid[] := '{}';
  v_qtys    int[]  := '{}';
  v_elem    jsonb;
  v_qty     numeric;
  v_problem text;
  v_total   bigint;
  v_ref     text;
  v_order   public.samagri_orders;
begin
  -- Who is ordering
  if v_uid is null then
    raise exception 'Please sign in to place an order.' using errcode = '42501';
  end if;
  if not exists (select 1 from public.profiles where id = v_uid) then
    raise exception 'Your account profile was not found. Please sign out and sign in again.' using errcode = '42501';
  end if;

  -- Delivery details and payment method
  if v_address = '' or length(v_address) > 500 then
    raise exception 'Please enter your delivery address (up to 500 characters).' using errcode = '22023';
  end if;
  if v_city = '' or length(v_city) > 100 then
    raise exception 'Please enter your city (up to 100 characters).' using errcode = '22023';
  end if;
  if v_pincode !~ '^[1-9][0-9]{5}$' then
    raise exception 'Enter a valid 6-digit pincode.' using errcode = '22023';
  end if;
  if v_payment not in ('cod', 'upi_on_delivery') then
    raise exception 'This payment method is not available. Choose cash or UPI on delivery.' using errcode = '22023';
  end if;

  -- Cart lines: only product_id and quantity are read; prices sent by the browser are ignored.
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Your cart is empty.' using errcode = '22023';
  end if;
  if jsonb_array_length(p_items) > 50 then
    raise exception 'An order can contain at most 50 different products.' using errcode = '22023';
  end if;
  for v_elem in select e from jsonb_array_elements(p_items) e loop
    if jsonb_typeof(v_elem) <> 'object'
       or jsonb_typeof(v_elem -> 'product_id') is distinct from 'string'
       or (v_elem ->> 'product_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'Your cart contains an invalid product. Please remove it and try again.' using errcode = '22023';
    end if;
    if jsonb_typeof(v_elem -> 'quantity') is distinct from 'number' or (v_elem ->> 'quantity') !~ '^[0-9]+$' then
      raise exception 'Quantities must be whole numbers.' using errcode = '22023';
    end if;
    v_qty := (v_elem ->> 'quantity')::numeric;
    if v_qty < 1 or v_qty > 1000 then
      raise exception 'Each quantity must be between 1 and 1000.' using errcode = '22023';
    end if;
    v_ids  := v_ids  || (v_elem ->> 'product_id')::uuid;
    v_qtys := v_qtys || v_qty::int;
  end loop;
  if (select count(distinct x) from unnest(v_ids) x) <> cardinality(v_ids) then
    raise exception 'The same product appears more than once in your cart. Please refresh your cart.' using errcode = '22023';
  end if;

  -- Lock the products (in a fixed order, so two checkouts cannot deadlock or both take the last units).
  perform 1 from public.samagri_products where id = any(v_ids) order by id for update;

  select string_agg(
           case when p.id is null or not p.is_active then 'A product in your cart is no longer available'
                         || coalesce(' ("' || p.name || '")', '')
                when p.stock = 0 then format('"%s" is out of stock', p.name)
                else format('Only %s of "%s" left in stock', p.stock, p.name) end,
           '; ' order by c.ord)
    into v_problem
    from unnest(v_ids, v_qtys) with ordinality c(id, qty, ord)
    left join public.samagri_products p on p.id = c.id
   where p.id is null or not p.is_active or p.stock < c.qty;
  if v_problem is not null then
    raise exception '%. Please update your cart.', v_problem using errcode = 'P0001';
  end if;

  select sum(p.price::bigint * c.qty) into v_total
    from unnest(v_ids, v_qtys) c(id, qty) join public.samagri_products p on p.id = c.id;
  if v_total > 2147483647 then
    raise exception 'This order is too large to place online. Please split it into smaller orders.' using errcode = '22003';
  end if;

  -- Order, items and stock in this one transaction
  for i in 1..5 loop
    v_ref := 'SM' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 10));
    exit when not exists (select 1 from public.samagri_orders where order_ref = v_ref);
  end loop;

  insert into public.samagri_orders (customer_id, order_ref, total, status, payment_method, address, city, pincode, stock_reserved)
  values (v_uid, v_ref, v_total::int, 'pending', v_payment, v_address, v_city, v_pincode, true)
  returning * into v_order;

  insert into public.samagri_order_items (order_id, product_id, product_name, product_image, unit_price, quantity, subtotal)
  select v_order.id, p.id, p.name, p.image_url, p.price, c.qty, p.price * c.qty
    from unnest(v_ids, v_qtys) with ordinality c(id, qty, ord)
    join public.samagri_products p on p.id = c.id
   order by c.ord;

  update public.samagri_products p
     set stock = p.stock - c.qty
    from unnest(v_ids, v_qtys) c(id, qty)
   where p.id = c.id;

  select * into v_order from public.samagri_orders where id = v_order.id;   -- total as kept by pn_order_items_sync_total
  return v_order;
end;
$$;

revoke all on function public.pujanow_create_samagri_order(jsonb, text, text, text, text) from public, anon;
grant execute on function public.pujanow_create_samagri_order(jsonb, text, text, text, text) to authenticated;


-- 3. Stock follows cancellation ---------------------------------------------------
create or replace function public.pujanow_samagri_orders_stock()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_short text;
begin
  if tg_op = 'DELETE' then
    if old.stock_reserved and old.status <> 'cancelled' then
      update public.samagri_products p set stock = p.stock + i.qty
        from (select product_id, sum(quantity)::int qty from public.samagri_order_items
               where order_id = old.id and product_id is not null group by product_id) i
       where p.id = i.product_id;
    end if;
    return old;
  end if;

  new.stock_reserved := old.stock_reserved;   -- only pujanow_create_samagri_order sets it
  if not old.stock_reserved or new.status is not distinct from old.status then
    return new;
  end if;

  if new.status = 'cancelled' then
    update public.samagri_products p set stock = p.stock + i.qty
      from (select product_id, sum(quantity)::int qty from public.samagri_order_items
             where order_id = new.id and product_id is not null group by product_id) i
     where p.id = i.product_id;
  elsif old.status = 'cancelled' then
    perform 1 from public.samagri_products
     where id in (select product_id from public.samagri_order_items where order_id = new.id)
     order by id for update;
    select string_agg(format('only %s of "%s" left', p.stock, p.name), '; ') into v_short
      from (select product_id, sum(quantity)::int qty from public.samagri_order_items
             where order_id = new.id and product_id is not null group by product_id) i
      join public.samagri_products p on p.id = i.product_id
     where p.stock < i.qty;
    if v_short is not null then
      raise exception 'Order % cannot be reopened: not enough stock (%).', new.order_ref, v_short using errcode = '23514';
    end if;
    update public.samagri_products p set stock = p.stock - i.qty
      from (select product_id, sum(quantity)::int qty from public.samagri_order_items
             where order_id = new.id and product_id is not null group by product_id) i
     where p.id = i.product_id;
  end if;
  return new;
end;
$$;

revoke all on function public.pujanow_samagri_orders_stock() from public, anon, authenticated;

drop trigger if exists pn_samagri_orders_stock on public.samagri_orders;
create trigger pn_samagri_orders_stock
  before update on public.samagri_orders
  for each row execute function public.pujanow_samagri_orders_stock();

drop trigger if exists pn_samagri_orders_stock_delete on public.samagri_orders;
create trigger pn_samagri_orders_stock_delete
  before delete on public.samagri_orders
  for each row execute function public.pujanow_samagri_orders_stock();


-- 4. The old direct path cannot touch reserved stock --------------------------------
alter policy pn_samagri_orders_insert on public.samagri_orders
  with check ((customer_id = auth.uid()) and (status = 'pending') and (stock_reserved = false));

alter policy pn_samagri_order_items_insert on public.samagri_order_items
  with check (
    (public.pujanow_owns_pending_order(samagri_order_items.order_id) or public.pujanow_is_admin())
    and not exists (select 1 from public.samagri_orders o
                     where o.id = samagri_order_items.order_id and o.stock_reserved)
  );

commit;
