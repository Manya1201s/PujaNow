-- ============================================================================
-- PujaNow: verify the notifications reconciliation on the LIVE database. READ ONLY.
-- One SELECT inside a READ ONLY transaction that is rolled back; PostgreSQL refuses any write.
-- Run in the Supabase SQL Editor as "postgres" before step 1 (baseline), after step 1, and after step 2.
-- Result: one cell "verification" (JSON). "step1_ok" = every step-1 check passed.
-- Contains no personal data: definitions, flags and counts only.
-- ============================================================================

begin transaction read only;

with
trg as (
  select c.relname as tbl, t.tgname as name, t.tgenabled::text as enabled,
         t.tgfoid::regprocedure::text as func, pg_get_triggerdef(t.oid) as def
    from pg_trigger t join pg_class c on c.oid = t.tgrelid
   where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
     and c.relname in ('bookings', 'samagri_orders', 'notifications')
),
fn as (
  select p.oid::regprocedure::text as sig, p.prosecdef as secdef, p.proconfig as config,
         pg_get_functiondef(p.oid) as def,
         has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
         has_function_privilege('authenticated', p.oid, 'EXECUTE') as auth_exec
    from pg_proc p
   where p.pronamespace = 'public'::regnamespace
     and p.proname in ('pujanow_bookings_notify_new_request', 'pujanow_bookings_notify_assignment',
                       'pujanow_bookings_after_status_change', 'pujanow_samagri_orders_notify', 'pujanow_bookings_notify_admins')
),
con as (
  select conname as name, pg_get_constraintdef(oid) as def, convalidated as validated
    from pg_constraint where conrelid = 'public.notifications'::regclass
),
pol as (
  select policyname as name, cmd, roles::text as roles, permissive, qual as using_expr, with_check
    from pg_policies where schemaname = 'public' and tablename = 'notifications'
),
unexpected as (
  -- triggers outside the known set (same list as the step-1 preflight)
  select tbl || '.' || name as trigger from trg
   where (tbl, name) not in (
     ('bookings','pn_bookings_after_status_change'), ('bookings','pn_bookings_guard_update'),
     ('bookings','pn_bookings_notify_admins'), ('bookings','pn_bookings_prepare_insert'), ('bookings','pn_set_updated_at'),
     ('bookings','pn_bookings_notify_new_request'), ('bookings','pn_bookings_notify_assignment'),
     ('samagri_orders','pn_orders_guard_update'), ('samagri_orders','pn_set_updated_at'),
     ('samagri_orders','pn_samagri_orders_notify'), ('samagri_orders','pn_samagri_orders_notify_status'),
     ('samagri_orders','pn_samagri_orders_stock'), ('samagri_orders','pn_samagri_orders_stock_delete'))
),
chk as (
  select
    -- triggers: present, enabled ('O'), right function, right event
    exists (select 1 from trg where tbl = 'bookings' and name = 'pn_bookings_notify_new_request' and enabled = 'O'
              and func = 'pujanow_bookings_notify_new_request()' and def like '%AFTER INSERT ON public.bookings FOR EACH ROW%') as trg_new_request,
    exists (select 1 from trg where tbl = 'bookings' and name = 'pn_bookings_notify_assignment' and enabled = 'O'
              and func = 'pujanow_bookings_notify_assignment()' and def like '%AFTER UPDATE OF pandit_id ON public.bookings%'
              and def like '%old.pandit_id IS DISTINCT FROM new.pandit_id%') as trg_assignment,
    exists (select 1 from trg where tbl = 'bookings' and name = 'pn_bookings_after_status_change' and enabled = 'O'
              and func = 'pujanow_bookings_after_status_change()' and def like '%old.status IS DISTINCT FROM new.status%') as trg_status_change,
    exists (select 1 from trg where tbl = 'samagri_orders' and name = 'pn_samagri_orders_notify' and enabled = 'O'
              and func = 'pujanow_samagri_orders_notify()' and def like '%AFTER INSERT ON public.samagri_orders%') as trg_samagri_placed,
    exists (select 1 from trg where tbl = 'samagri_orders' and name = 'pn_samagri_orders_notify_status' and enabled = 'O'
              and func = 'pujanow_samagri_orders_notify()' and def like '%AFTER UPDATE OF status ON public.samagri_orders%'
              and def like '%old.status IS DISTINCT FROM new.status%') as trg_samagri_status,
    -- Marketplace admin alerts: same trigger, same function, function body unchanged since the 2 Dec snapshot
    -- (md5 as stored on live with Windows line endings, or the same text with line endings removed)
    exists (select 1 from trg where tbl = 'bookings' and name = 'pn_bookings_notify_admins' and enabled = 'O'
              and func = 'pujanow_bookings_notify_admins()')
      and exists (select 1 from fn where sig = 'pujanow_bookings_notify_admins()'
              and (md5(def) = '525c58e25383aae923022fe5a7fb1cca' or md5(replace(def, E'\r', '')) = '8d9fe59d68ff8f89c7a1ee25a96cbfd6')) as trg_admins_unchanged,
    -- functions: SECURITY DEFINER, search_path=public, expected content, not callable from the browser (new ones)
    exists (select 1 from fn where sig = 'pujanow_bookings_notify_new_request()' and secdef and config @> '{search_path=public}'
              and def like '%''booking_request'', ''New booking request''%' and not anon_exec and not auth_exec) as fn_new_request,
    exists (select 1 from fn where sig = 'pujanow_bookings_notify_assignment()' and secdef and config @> '{search_path=public}'
              and def like '%''New booking assigned to you''%' and def like '%''Booking reassigned''%' and not anon_exec and not auth_exec) as fn_assignment,
    exists (select 1 from fn where sig = 'pujanow_bookings_after_status_change()' and secdef and config @> '{search_path=public}'
              and def like '%v_actor%' and def like '%was cancelled by PujaNow.%') as fn_status_change_new_wording,
    exists (select 1 from fn where sig = 'pujanow_samagri_orders_notify()' and secdef and config @> '{search_path=public}'
              and def like '%''order_update'', ''Order placed''%' and def like '%''New Samagri order''%' and not anon_exec and not auth_exec) as fn_samagri,
    -- constraints
    exists (select 1 from con where name = 'notifications_type_check' and validated and def like '%''order_update''%'
              and def like '%''booking_request''%' and def like '%''admin_announcement''%') as con_type_check,
    exists (select 1 from con where name = 'notifications_link_internal' and def like '%"left"(link, 1) = ''/''::text%'
              and def like '%"left"(link, 2) <> ''//''::text%' and def like '%char_length(link) <= 300%') as con_link_internal,
    -- realtime
    exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public'
              and tablename = 'notifications') as realtime_notifications,
    -- duplicates: exactly one trigger per notification event
    (select count(*) from trg where func = 'pujanow_bookings_notify_new_request()') = 1
      and (select count(*) from trg where func = 'pujanow_bookings_notify_assignment()') = 1
      and (select count(*) from trg where func = 'pujanow_bookings_after_status_change()') = 1
      and (select count(*) from trg where func = 'pujanow_samagri_orders_notify()') = 2 as no_duplicate_triggers,
    -- no trigger outside the known set (an unknown one could send the same notifications again)
    not exists (select 1 from unexpected) as no_unexpected_triggers
)
select jsonb_pretty(jsonb_build_object(
  'generated_at', now(),
  'current_user', current_user,
  'step1_ok', (select trg_new_request and trg_assignment and trg_status_change and trg_samagri_placed and trg_samagri_status
                      and trg_admins_unchanged and fn_new_request and fn_assignment and fn_status_change_new_wording and fn_samagri
                      and con_type_check and con_link_internal and realtime_notifications and no_duplicate_triggers
                      and no_unexpected_triggers from chk),
  'checks', (select to_jsonb(chk) from chk),
  'unexpected_triggers', (select coalesce(jsonb_agg(trigger order by trigger), '[]'::jsonb) from unexpected),
  'insert_policy_state', coalesce((select case
       when cmd <> 'INSERT' or roles <> '{authenticated}' or permissive <> 'PERMISSIVE' then 'UNEXPECTED: wrong command, role or type; review'
       when with_check = '((user_id = auth.uid()) OR pujanow_is_admin())' then 'own_or_admin (step 2 applied)'
       when with_check = '((user_id = auth.uid()) OR pujanow_shares_booking_with(user_id) OR pujanow_is_admin())' then 'shares_booking (step 2 not applied)'
       else 'UNEXPECTED: review' end
     from pol where name = 'pn_notifications_insert'), 'MISSING: pn_notifications_insert does not exist'),
  'link_rule_validated', (select validated from con where name = 'notifications_link_internal'),
  'triggers', (select jsonb_agg(jsonb_build_object('table', tbl, 'name', name, 'enabled', enabled, 'function', func, 'definition', def)
                                order by tbl, name) from trg),
  'functions', (select jsonb_agg(jsonb_build_object('signature', sig, 'security_definer', secdef, 'config', config,
                                                    'anon_execute', anon_exec, 'authenticated_execute', auth_exec, 'md5', md5(def))
                                 order by sig) from fn),
  'constraints', (select jsonb_agg(jsonb_build_object('name', name, 'validated', validated, 'definition', def) order by name) from con),
  'policies', (select jsonb_agg(jsonb_build_object('name', name, 'command', cmd, 'roles', roles, 'permissive', permissive, 'using', using_expr, 'with_check', with_check)
                                order by name) from pol),
  'supabase_realtime_tables', (select jsonb_agg(schemaname || '.' || tablename order by tablename)
                                 from pg_publication_tables where pubname = 'supabase_realtime'),
  'notification_rows', jsonb_build_object(
     'total', (select count(*) from public.notifications),
     'by_type', (select jsonb_object_agg(type, n) from (select type, count(*) n from public.notifications group by type) s),
     'links_breaking_link_rule', (select count(*) from public.notifications where link is not null and not
         (left(link, 1) = '/' and left(link, 2) <> '//' and position(E'\\' in link) = 0 and char_length(link) <= 300)))
)) as verification;

rollback;
