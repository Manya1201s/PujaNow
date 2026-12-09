# PujaNow: Database Handover

**Prepared:** 8 December 2026 · **Live project ref:** `ezadlkpczmbtqjbrjxyc` (`https://ezadlkpczmbtqjbrjxyc.supabase.co`) · **PostgreSQL:** 17.11
**Scope:** documentation only. Nothing in this document was run against the live database while writing it.

Related documents: [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md) (commands) · [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) · [../../TRANSFER_HANDOVER.md](../../TRANSFER_HANDOVER.md) · [../../PROJECT_STATUS.md](../../PROJECT_STATUS.md)

---

## 1. Read this first

1. **The live database was built by hand in the Supabase SQL Editor, not by the Supabase CLI.** The migration history table (`supabase_migrations.schema_migrations`) was empty in the 2 Dec snapshot. The live state therefore comes from **the objects that exist**, not from file names.
2. **Never run `supabase db push` (or `supabase migration up`) against the live project.** With an empty history, the CLI would try to apply *every* file in `supabase/migrations/`, including superseded files and files marked DO NOT RUN.
3. **The `supabase/migrations/` folder is not a clean replay path.** It contains a superseded base schema, two files marked DO NOT RUN, and a notifications migration that must not be run on live. The authoritative backup is a `pg_dump` of the live database; see [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md).
4. **Wrong-project warning.** The owner's Supabase account has (or had) another project with an 8-table schema (`pandit_profiles`, `customer_profiles`, …) from a different folder. It is **not** this app's database. This app's database is `ezadlkpczmbtqjbrjxyc`. The local CLI link file names it `puja-bolt`; the dashboard display name is UNKNOWN to this audit.
5. **No personal data appears in this document.** Row information is limited to counts.

## 2. Evidence used, and how fresh it is

| Code | Source | Date | What it proves |
|---|---|---|---|
| S | `supabase/manual/live_schema_snapshot_2026-12-02.txt`, produced by `inspect_live_schema_v2.sql` (read-only) run by the owner | 2 Dec 2026 | Full schema: tables, columns, constraints, indexes, policies, triggers, function bodies, grants, publications, storage buckets and policies, row counts |
| P | Anonymous read-only HTTP probes (publishable key, GET and OPTIONS only) | 8 Dec 2026 | Whether specific tables, columns, RPCs and edge functions exist; public row counts |
| V | Output of `supabase/manual/verify_notifications_live.sql` (read-only) run by the owner. **The output file itself is not stored in the repository.** | 8 Dec 2026 | Notifications reconciliation step 1: `step1_ok = true`; `pujanow_bookings_after_status_change()` md5 `f792446d8c690d4c67cc85f926d1a706`, which is byte-identical to step 1 §5 |
| O | Owner's statements in the handover request, not backed by an output stored here | 8 Dec 2026 | Labelled **owner-reported** wherever used |

**Freshness rule:** anything not proven by P or V is known only **as of 2 Dec** (S). Before acting on the database, take a fresh snapshot (section 8).

## 3. Migration and SQL-file status

### A. SQL files committed to GitHub (`main` @ `6d6e6a7`)

| File | Purpose |
|---|---|
| `supabase/pujanow_complete_schema.sql` | Full schema for an **empty** project (destructive variant). Never applied to live. |
| `supabase/pujanow_safe_schema.sql` | Non-destructive base schema (`pn_*` policies, helpers). **This is what live was built from.** |
| `supabase/migrations/20261112120147_create_pujanow_schema.sql` | Original base schema. Superseded: its policy names are not on live. |
| `supabase/migrations/20261112120303_make_pandit_profile_nullable.sql` | `pandits.profile_id` nullable (needed by demo pandits) |
| `supabase/migrations/20261112120349_seed_pujanow_catalog.sql` | Catalogue seed: categories, pujas, **6 demo pandits**, Samagri categories and products |
| `supabase/migrations/20261113120000_fix_catalog_images.sql` | Image URL corrections (data only) |
| `supabase/migrations/20261115120000_pandit_management.sql` | Availability, blocked dates, service cities, verification events, pandit guard, photo storage |
| `supabase/migrations/20261116120000_booking_requests.sql` | Booking guard, status-change notifications |
| `supabase/migrations/20261118120000_marketplace_core.sql` | Marketplace core. **Header says DO NOT RUN** (stale header; the reviewed variant below is what was applied) |
| `supabase/manual/ready_to_run/01_marketplace_core_reviewed.sql` | **The applied marketplace-core file**: cities, packages, pricing, cancellation rules, payments, quote, booking insert trigger |
| `supabase/manual/ready_to_run/00_live_preflight_readonly.sql` | Read-only preflight for the marketplace file |
| `supabase/manual/ready_to_run/01_marketplace_core_rollback*.sql` (v1, v2, v3) | Marketplace rollback. **v3 is current**; v1 and v2 are obsolete |
| `supabase/migrations/20261120120000_guides_samagri_discovery.sql` | Old combined guides file. **DO NOT RUN**; replaced by `20261202130000_puja_guides.sql` |
| `supabase/migrations/20261202120000_samagri_secure_orders.sql` | Samagri step 1: secure checkout RPC, stock reservation |
| `supabase/migrations/20261202120100_samagri_lock_direct_inserts.sql` | Samagri step 2: close direct inserts |
| `supabase/migrations/20261202130000_puja_guides.sql` | Guide fields on `pujas`, `puja_samagri_products` |
| `supabase/migrations/20261202140000_notifications.sql` | Repository notifications migration. **Do not run on live**; live uses the reconciliation files below |
| `supabase/migrations/20261202150000_reviews_guard.sql` | Stops reviews being moved to another pandit or booking |
| `supabase/manual/notifications_live_reconciliation.sql` | Notifications step 1 for live |
| `supabase/manual/notifications_live_reconciliation_step2_insert_policy.sql` | Notifications step 2: tighten the notification insert policy |
| `supabase/manual/verify_notifications_live.sql` | Read-only verification for notifications |
| `supabase/manual/booking_cancel_wording_fix.sql` + `_rollback.sql` | Admin cancel/confirm wording. **Superseded** by notifications step 1 (identical function) |
| `supabase/manual/phase1_auth_admin_setup.sql` | Read-only auth checks plus the manual "promote first admin" statement |
| `supabase/manual/inspect_live_schema.sql`, `inspect_live_schema_v2.sql` | Read-only schema snapshot queries (use v2) |
| `supabase/manual/live_schema_snapshot.json` | Older snapshot (25 Nov) |
| `supabase/manual/live_schema_snapshot_2026-12-02.txt` | Current reference snapshot (2 Dec) |

### B. Verified as applied on live

| Item | Evidence |
|---|---|
| Base schema equivalent to `pujanow_safe_schema.sql` | S: live policy, trigger and function names match it |
| `make_pandit_profile_nullable` (effect) | S: `pandits.profile_id` nullable; demo pandits have no profile |
| Catalogue seed incl. 6 demo pandits | S and P |
| `20261115120000_pandit_management.sql` | S |
| `20261116120000_booking_requests.sql` | S |
| `01_marketplace_core_reviewed.sql` (marketplace core) | S and P: cities, packages, pricing settings, cancellation rules, payments, `pujanow_quote` |
| Samagri step 1 (`20261202120000`) | P: RPC `pujanow_create_samagri_order` and column `samagri_orders.stock_reserved` exist. Its stock triggers come from the same file but were not directly observed |
| Notifications reconciliation step 1 | V: `step1_ok = true`, all checks true, expected triggers present, no duplicates, realtime configured; the status-change function is byte-identical to step 1 §5 |

### B*. Owner-reported as applied (no stored evidence)

| Item | What would prove it |
|---|---|
| Samagri step 2 (`20261202120100`) | Policy `pn_samagri_orders_insert` WITH CHECK = `(pujanow_is_admin() AND (stock_reserved = false))` in a fresh snapshot |
| Notifications step 2 | `insert_policy_state = own_or_admin (step 2 applied)` in the `verify_notifications_live.sql` output |

Recommendation: save the 8 Dec verify output and a fresh snapshot into `supabase/manual/` (both are schema-only, no personal data) so these become verified.

### C. Not applied, or not verified

| Item | Status |
|---|---|
| `20261202130000_puja_guides.sql` | **Not applied** (P: `pujas.significance`, `puja_samagri_products`, `pujanow_pandits_available_on` missing). Blocked until the marketplace rollback window is formally retired |
| `20261120120000_guides_samagri_discovery.sql` | **Not applied; must never be run** |
| `20261202140000_notifications.sql` | **Not applied; must not be run on live** (its effect is delivered by the reconciliation files) |
| `20261112120147_create_pujanow_schema.sql` | Superseded; not on live |
| `pujanow_complete_schema.sql` | Never applied (destructive) |
| `20261202150000_reviews_guard.sql` | Not on live as of 2 Dec; **UNKNOWN** since |
| `20261113120000_fix_catalog_images.sql` | **UNKNOWN** (not checked; data-only) |
| `booking_cancel_wording_fix.sql` | Not needed: superseded by step 1, which is verified |
| Marketplace rollback v3 | Not run (correct). Kept only for the rollback window |

### D. Manual changes on live

- **All schema changes** were made by pasting files into the SQL Editor (sections B and B*). That is why live function bodies carry Windows line endings (CRLF) while the repository files use LF.
- **First admin account:** promoted by hand with `phase1_auth_admin_setup.sql` (an admin exists, since the owner uses the admin dashboard). Which account is admin is personal data and is not recorded here.
- **Data changes through the app** (not SQL): bookings, verifications and so on. The **Pune booking for Pt. Suresh Dikshit** (Rudrabhishek, 3 Dec 2026, ₹0 paid) was last **verified as `pending`**. The owner reports an action was later taken on it in the admin UI, so its **current state is UNKNOWN until rechecked** with the read-only query in `fake_pandits_safety_audit.md` §11.8.
- Any change made through the Supabase dashboard table editor since 2 Dec: **UNKNOWN**.

### E. Objects whose live state is UNKNOWN

- Samagri step 2 and notifications step 2 policies (owner-reported, section B*).
- Reviews guard trigger `pn_reviews_guard`.
- Samagri stock triggers `pn_samagri_orders_stock`, `pn_samagri_orders_stock_delete` (inferred present).
- Catalogue image URLs (fix file).
- Row counts and data since 2 Dec (only public counts were probed on 8 Dec).
- Storage object count and size in `pandit-photos`.
- Auth configuration: email confirmation, SMTP, Site URL, redirect URLs, templates, providers, rate limits.
- Edge-function secrets (functions are not deployed; secrets may or may not be set).
- Supabase plan tier, region, project owner and organization members, and whether platform backups (PITR or daily) exist.

## 4. Live schema overview

The full object-level inventory as of 2 Dec is in **Appendix A** below.

### 4.1 Tables (21, RLS enabled on all)

| Area | Tables |
|---|---|
| Identity | `profiles` (1:1 with `auth.users`; `role` ∈ customer, pandit, admin) |
| Catalogue | `categories`, `pujas`, `puja_packages`, `puja_pandits`, `cities` |
| Pandits | `pandits`, `pandit_service_cities`, `pandit_weekly_availability`, `pandit_blocked_dates`, `pandit_verification_events` |
| Bookings and money | `bookings`, `payments`, `pricing_settings` (single row), `cancellation_rules` |
| Samagri | `samagri_categories`, `samagri_products`, `samagri_orders`, `samagri_order_items` |
| Engagement | `notifications`, `reviews` |

Row counts on 2 Dec: bookings 4, notifications 9, samagri orders 2, payments 0, reviews 0, profiles 3, pandits 7. On 8 Dec (P): 7 verified pandits, 6 of them demo; 0 reviews; `online_payments_enabled = false`.

### 4.2 Keys, constraints and types

- Primary keys are `uuid` (`gen_random_uuid()`), except `cancellation_rules` (keyed by `stage`).
- Foreign keys link bookings → pandits, pujas, cities, packages; profile → `auth.users`; and so on. See Appendix A1.
- **There are no Postgres enums.** Statuses are `text` columns with CHECK constraints:
  - `bookings.status`: pending, confirmed, completed, cancelled, rejected;
  - `bookings.payment_status`: pending, paid, failed, refunded;
  - `bookings.refund_status`: not_applicable, pending_review, initiated, completed, rejected;
  - `bookings.payment_plan`: full, advance, pay_later;
  - `pandits.verification_status`: pending, verified, rejected;
  - `samagri_orders.status`: pending, paid, shipped, delivered, cancelled;
  - `payments.status`: created, paid, failed;
  - `notifications.type`: widened by step 1 to include `order_update`.
- `bookings.booking_ref` is unique; it is generated in the browser.

### 4.3 Triggers and server-side logic (the business rules live here)

| Object | Role |
|---|---|
| `pujanow_bookings_prepare_insert` (trigger `pn_bookings_prepare_insert`) | Sets the price server-side from package, pandit, pricing settings; validates verified pandit, city, language, weekly hours, blocked dates, slot conflicts, date window, pay-later setting |
| `pujanow_bookings_guard_update` | Who may change what: accept, decline (needs reason), cancel, complete; computes refund % and amount from `cancellation_rules`; records `cancelled_by`/`cancelled_at`; refund status `not_applicable` when nothing was paid |
| `pujanow_bookings_after_status_change` | In-app notifications on status change, with actor wording (customer, pandit or PujaNow) |
| `pujanow_bookings_notify_admins` | Admin alerts: new unassigned booking, declines, pandit cancelling a confirmed booking |
| `pujanow_bookings_notify_new_request`, `pujanow_bookings_notify_assignment` | Step 1: notify the pandit of a new request or an assignment |
| `pujanow_samagri_orders_notify` | Step 1: order placed and status notifications |
| Samagri: `pn_order_items_set_price`, `pn_order_items_sync_total`, `pn_orders_guard_update`, stock triggers | Server-side prices, totals, status rules, stock |
| `pn_on_auth_user_created` (on `auth.users`) → `pujanow_handle_new_user()` | Creates the `profiles` row for each new sign-up (role customer or pandit) |
| `pn_pandits_*` | Pandit guard (what a pandit may edit; verification by admin only), verification events |
| `set_updated_at` triggers | Timestamps |

**RPCs called by the frontend:**
- `pujanow_quote`
- `pujanow_pandit_busy_slots`
- `pujanow_pandit_blocked_dates`
- `pujanow_create_samagri_order`
- `pujanow_pandits_available_on`: **missing on live**; it comes with Guides and the frontend falls back.

**Server-only functions:** `pujanow_record_payment` and `pujanow_record_payment_failure`, with no execute grant for `anon` or `authenticated`; they are called only by the edge functions using the service role.

### 4.4 RLS model (summary)

- **Public read** (`anon`, `authenticated`): active catalogue, cities, packages, verified pandits and their schedules, published reviews, pricing settings, cancellation rules.
- **Customers:** their own profile, bookings, orders, notifications and reviews.
- **Pandits:** their own pandit row and schedule, and bookings assigned to them.
- **Admins:** everything, through `pujanow_is_admin()`.
- **A user cannot raise their own role.** The profile insert allows only customer or pandit, and the column update grant excludes `role`.
- Full policy text: Appendix A2.

### 4.5 Realtime

- **On 2 Dec:** `supabase_realtime` contained `public.bookings`.
- **Since step 1 (verified, V):** it also contains `public.notifications`.

### 4.6 Storage

- Bucket `pandit-photos` (public read).
- Uploads and deletes only into the uploader's own folder (`<auth.uid()>/…`) by a user with role pandit, or by an admin.
- Policies: Appendix A7.
- Object count and size: UNKNOWN.

### 4.7 Auth dependencies

- **Profile creation at sign-up.** `profiles.id` references `auth.users(id)` `ON DELETE CASCADE`. A profile is created at sign-up by trigger **`pn_on_auth_user_created` on `auth.users`**, which calls `public.pujanow_handle_new_user()` (defined in `pujanow_safe_schema.sql`, lines 405–430).
  - The trigger is in the `auth` schema, so a dump limited to `public` **does not include it**. Check for it after any restore (BACKUP_RESTORE_GUIDE §8).
- **Cascades.** `bookings.customer_id` references `profiles(id)` `ON DELETE CASCADE`. **Deleting an auth user deletes their profile and all their bookings.** Pandit and puja references use `ON DELETE SET NULL`.
- The frontend uses email and password with PKCE email-confirmation links redirecting to `<site origin>/`.
- The Auth configuration lives in the Supabase dashboard, **not** in the database dump. Record it by hand (BACKUP_RESTORE_GUIDE §5).

## 5. Objects added on live after 2 Dec (not in Appendix A)

| Object | Source | Evidence |
|---|---|---|
| Column `samagri_orders.stock_reserved boolean not null default false` | Samagri step 1 | P |
| Function `pujanow_create_samagri_order(jsonb, text, text, text, text)`: execute `authenticated` only | Samagri step 1 | P |
| Function `pujanow_samagri_orders_stock()`; triggers `pn_samagri_orders_stock`, `pn_samagri_orders_stock_delete` | Samagri step 1 | Inferred (same file) |
| Constraint `notifications_type_check` replaced (adds `order_update`, among others) and `notifications_link_internal` added (internal links only, ≤ 300 chars) | Notifications step 1 | V |
| Functions `pujanow_bookings_notify_new_request()`, `pujanow_bookings_notify_assignment()`, `pujanow_samagri_orders_notify()` (security definer, no public execute) | Notifications step 1 | V |
| Triggers `pn_bookings_notify_new_request`, `pn_bookings_notify_assignment`, `pn_samagri_orders_notify`, `pn_samagri_orders_notify_status` | Notifications step 1 | V |
| `pujanow_bookings_after_status_change()` replaced (actor wording) | Notifications step 1 | V (exact md5) |
| `public.notifications` added to `supabase_realtime` | Notifications step 1 | V |
| Policy changes: `pn_samagri_orders_insert`, `pn_samagri_order_items_insert` (admin-only inserts) | Samagri step 2 | Owner-reported |
| Policy change: `pn_notifications_insert` (own inbox or admin) | Notifications step 2 | Owner-reported |

## 6. Rebuilding the schema without a dump (fallback only)

Use the `pg_dump`-based restore in [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md). Only if no dump exists, an approximation of live can be rebuilt on an **empty** project by running these files in the SQL Editor, in this order:

1. `pujanow_safe_schema.sql`
2. `20261112120303_make_pandit_profile_nullable.sql`
3. `20261112120349_seed_pujanow_catalog.sql`: this seeds the 6 demo pandits; remove or reject them afterwards
4. `20261113120000_fix_catalog_images.sql`
5. `20261115120000_pandit_management.sql`
6. `20261116120000_booking_requests.sql`
7. `manual/ready_to_run/01_marketplace_core_reviewed.sql`
8. `20261202120000_samagri_secure_orders.sql`, then `20261202120100_samagri_lock_direct_inserts.sql`
9. `manual/notifications_live_reconciliation.sql`, then `manual/notifications_live_reconciliation_step2_insert_policy.sql`
10. Optionally `20261202150000_reviews_guard.sql` and `20261202130000_puja_guides.sql`, which are **not** on live today

Caveats:
- This sequence was exercised piecewise in local test databases (PGlite, PostgreSQL 16.4), **not end-to-end against a real Supabase project**.
- Equivalence to live is **UNKNOWN**: dashboard edits and catalogue data changed through the admin UI would be missing, and so would all users and transactional data.
- Afterwards, compare the result with the snapshot by running `inspect_live_schema_v2.sql` on the new project.

## 7. Known database issues to hand over

1. **Six demo pandits** (`a0000001…` to `a0000006…`) are verified and bookable with invented ratings and no login. They have **not** been unpublished. See `fake_pandits_safety_audit.md` and `demo_vs_live_audit.md`.
2. **Ratings are static columns** (`pandits.rating`, `total_reviews`, `total_bookings`). Nothing derives them from reviews.
3. **Guides not applied**; `pujanow_pandits_available_on` is missing on live.
4. **Reviews guard** status UNKNOWN; there is no review form in the app.
5. **`booking_ref` is generated in the browser**, protected by a unique constraint.
6. **Trigger and helper functions are executable by `anon`** through default grants. The risk is low, because trigger functions can't be called through the API.

## 8. Read-only checks before any future database work

Run these in the SQL Editor as `postgres`. All three are read-only.

1. `supabase/manual/inspect_live_schema_v2.sql`: save the output as `supabase/manual/live_schema_snapshot_<date>.txt`. It contains schema and counts only.
2. `supabase/manual/verify_notifications_live.sql`: save the output next to it.
3. The Pune booking post-check in `supabase/manual/fake_pandits_safety_audit.md` §11.8. **Do not commit its output**, because it contains a booking reference.


---

## Appendix A. Live schema inventory (snapshot 2026-12-02, PostgreSQL 17.11)

Generated from `supabase/manual/live_schema_snapshot_2026-12-02.txt` (schema only; no rows). Objects added on live after 2 Dec are listed in section 4, not here.

Extensions: `pg_stat_statements 1.11`, `pgcrypto 1.3`, `plpgsql 1.0`, `supabase_vault 0.3.2`, `uuid-ossp 1.1`.

### A1. Tables and columns

#### `public.bookings` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `customer_id` | uuid | no |  |
| `pandit_id` | uuid | yes |  |
| `puja_id` | uuid | yes |  |
| `puja_name` | text | no |  |
| `pandit_name` | text | yes |  |
| `scheduled_date` | date | no |  |
| `scheduled_time` | text | no |  |
| `customer_name` | text | no |  |
| `customer_phone` | text | no |  |
| `customer_email` | text | yes |  |
| `address` | text | no |  |
| `city` | text | no |  |
| `pincode` | text | yes |  |
| `instructions` | text | yes |  |
| `amount` | integer | no | `0` |
| `status` | text | no | `'pending'::text` |
| `payment_status` | text | no | `'pending'::text` |
| `payment_method` | text | yes |  |
| `booking_ref` | text | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |
| `rejection_reason` | text | yes |  |
| `responded_at` | timestamp with time zone | yes |  |
| `city_id` | uuid | yes |  |
| `package_id` | uuid | yes |  |
| `package_tier` | text | yes |  |
| `language` | text | yes |  |
| `ritual_preference` | text | yes |  |
| `gotra` | text | yes |  |
| `muhurat_preference` | text | yes |  |
| `samagri_option` | text | yes |  |
| `dakshina_amount` | integer | yes |  |
| `samagri_amount` | integer | yes |  |
| `platform_fee` | integer | yes |  |
| `tax_amount` | integer | yes |  |
| `discount_amount` | integer | no | `0` |
| `payment_plan` | text | yes |  |
| `advance_amount` | integer | yes |  |
| `amount_paid` | integer | no | `0` |
| `cancellation_reason` | text | yes |  |
| `cancelled_by` | uuid | yes |  |
| `cancelled_at` | timestamp with time zone | yes |  |
| `refund_percent` | integer | yes |  |
| `refund_amount` | integer | yes |  |
| `refund_status` | text | yes |  |
| `refund_reference` | text | yes |  |

Constraints:

- `bookings_advance_amount_check` (check): `CHECK (((advance_amount IS NULL) OR (advance_amount >= 0)))`
- `bookings_amount_check` (check): `CHECK ((amount >= 0))`
- `bookings_amount_paid_check` (check): `CHECK ((amount_paid >= 0))`
- `bookings_cancellation_reason_check` (check): `CHECK (((cancellation_reason IS NULL) OR (char_length(cancellation_reason) <= 500)))`
- `bookings_dakshina_amount_check` (check): `CHECK (((dakshina_amount IS NULL) OR (dakshina_amount >= 0)))`
- `bookings_discount_amount_check` (check): `CHECK ((discount_amount >= 0))`
- `bookings_gotra_check` (check): `CHECK (((gotra IS NULL) OR (char_length(gotra) <= 80)))`
- `bookings_language_check` (check): `CHECK (((language IS NULL) OR (char_length(language) <= 40)))`
- `bookings_muhurat_preference_check` (check): `CHECK (((muhurat_preference IS NULL) OR (char_length(muhurat_preference) <= 300)))`
- `bookings_package_tier_check` (check): `CHECK (((package_tier IS NULL) OR (package_tier = ANY (ARRAY['basic'::text, 'standard'::text, 'premium'::text]))))`
- `bookings_payment_plan_check` (check): `CHECK (((payment_plan IS NULL) OR (payment_plan = ANY (ARRAY['full'::text, 'advance'::text, 'pay_later'::text]))))`
- `bookings_payment_status_check` (check): `CHECK ((payment_status = ANY (ARRAY['pending'::text, 'paid'::text, 'failed'::text, 'refunded'::text])))`
- `bookings_platform_fee_check` (check): `CHECK (((platform_fee IS NULL) OR (platform_fee >= 0)))`
- `bookings_refund_amount_check` (check): `CHECK (((refund_amount IS NULL) OR (refund_amount >= 0)))`
- `bookings_refund_percent_check` (check): `CHECK (((refund_percent IS NULL) OR ((refund_percent >= 0) AND (refund_percent <= 100))))`
- `bookings_refund_reference_check` (check): `CHECK (((refund_reference IS NULL) OR (char_length(refund_reference) <= 120)))`
- `bookings_refund_status_check` (check): `CHECK (((refund_status IS NULL) OR (refund_status = ANY (ARRAY['not_applicable'::text, 'pending_review'::text, 'initiated'::text, 'completed'::text, 'rejected'::text]))))`
- `bookings_rejection_reason_check` (check): `CHECK (((rejection_reason IS NULL) OR ((char_length(rejection_reason) >= 1) AND (char_length(rejection_reason) <= 500))))`
- `bookings_ritual_preference_check` (check): `CHECK (((ritual_preference IS NULL) OR (char_length(ritual_preference) <= 500)))`
- `bookings_samagri_amount_check` (check): `CHECK (((samagri_amount IS NULL) OR (samagri_amount >= 0)))`
- `bookings_samagri_option_check` (check): `CHECK (((samagri_option IS NULL) OR (samagri_option = ANY (ARRAY['included'::text, 'separate'::text, 'own'::text]))))`
- `bookings_status_check` (check): `CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'completed'::text, 'cancelled'::text, 'rejected'::text])))`
- `bookings_tax_amount_check` (check): `CHECK (((tax_amount IS NULL) OR (tax_amount >= 0)))`
- `bookings_cancelled_by_fkey` (foreign key): `FOREIGN KEY (cancelled_by) REFERENCES profiles(id) ON DELETE SET NULL`
- `bookings_city_id_fkey` (foreign key): `FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL`
- `bookings_customer_id_fkey` (foreign key): `FOREIGN KEY (customer_id) REFERENCES profiles(id) ON DELETE CASCADE`
- `bookings_package_id_fkey` (foreign key): `FOREIGN KEY (package_id) REFERENCES puja_packages(id) ON DELETE SET NULL`
- `bookings_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE SET NULL`
- `bookings_puja_id_fkey` (foreign key): `FOREIGN KEY (puja_id) REFERENCES pujas(id) ON DELETE SET NULL`
- `bookings_pkey` (primary key): `PRIMARY KEY (id)`
- `bookings_booking_ref_key` (unique): `UNIQUE (booking_ref)`

Indexes:

- `CREATE UNIQUE INDEX bookings_booking_ref_key ON public.bookings USING btree (booking_ref)`
- `CREATE UNIQUE INDEX bookings_pkey ON public.bookings USING btree (id)`
- `CREATE INDEX idx_bookings_city_date ON public.bookings USING btree (city_id, scheduled_date)`
- `CREATE INDEX idx_bookings_customer_created ON public.bookings USING btree (customer_id, created_at DESC)`
- `CREATE INDEX idx_bookings_date ON public.bookings USING btree (scheduled_date)`
- `CREATE INDEX idx_bookings_pandit_created ON public.bookings USING btree (pandit_id, created_at DESC)`
- `CREATE INDEX idx_bookings_pandit_date ON public.bookings USING btree (pandit_id, scheduled_date) WHERE (status = 'confirmed'::text)`
- `CREATE INDEX idx_bookings_status ON public.bookings USING btree (status)`

Table grants: authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.cancellation_rules` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `stage` | text | no |  |
| `label` | text | no |  |
| `refund_percent` | integer | no |  |
| `description` | text | yes |  |
| `sort_order` | integer | no | `0` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `cancellation_rules_refund_percent_check` (check): `CHECK (((refund_percent >= 0) AND (refund_percent <= 100)))`
- `cancellation_rules_stage_check` (check): `CHECK ((stage = ANY (ARRAY['before_assignment'::text, 'after_assignment'::text, 'pandit_travelling'::text, 'after_arrival'::text, 'after_puja_start'::text])))`
- `cancellation_rules_pkey` (primary key): `PRIMARY KEY (stage)`

Indexes:

- `CREATE UNIQUE INDEX cancellation_rules_pkey ON public.cancellation_rules USING btree (stage)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.categories` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `name` | text | no |  |
| `slug` | text | no |  |
| `description` | text | yes |  |
| `icon` | text | yes |  |
| `sort_order` | integer | no | `0` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |
| `is_active` | boolean | no | `true` |

Constraints:

- `categories_pkey` (primary key): `PRIMARY KEY (id)`
- `categories_name_key` (unique): `UNIQUE (name)`
- `categories_slug_key` (unique): `UNIQUE (slug)`

Indexes:

- `CREATE UNIQUE INDEX categories_name_key ON public.categories USING btree (name)`
- `CREATE UNIQUE INDEX categories_pkey ON public.categories USING btree (id)`
- `CREATE UNIQUE INDEX categories_slug_key ON public.categories USING btree (slug)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.cities` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `name` | text | no |  |
| `slug` | text | no |  |
| `state` | text | yes |  |
| `latitude` | numeric | yes |  |
| `longitude` | numeric | yes |  |
| `is_popular` | boolean | no | `false` |
| `is_active` | boolean | no | `true` |
| `sort_order` | integer | no | `100` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `cities_name_check` (check): `CHECK (((char_length(name) >= 2) AND (char_length(name) <= 80)))`
- `cities_pkey` (primary key): `PRIMARY KEY (id)`
- `cities_name_key` (unique): `UNIQUE (name)`
- `cities_slug_key` (unique): `UNIQUE (slug)`

Indexes:

- `CREATE UNIQUE INDEX cities_name_key ON public.cities USING btree (name)`
- `CREATE UNIQUE INDEX cities_pkey ON public.cities USING btree (id)`
- `CREATE UNIQUE INDEX cities_slug_key ON public.cities USING btree (slug)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.notifications` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `user_id` | uuid | no |  |
| `type` | text | no |  |
| `title` | text | no |  |
| `body` | text | no |  |
| `link` | text | yes |  |
| `is_read` | boolean | no | `false` |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `notifications_type_check` (check): `CHECK ((type = ANY (ARRAY['booking_request'::text, 'booking_accepted'::text, 'booking_rejected'::text, 'booking_confirmed'::text, 'booking_cancelled'::text, 'payment_status'::text, 'reminder'::text, 'message'::text, 'admin_announcement'::text])))`
- `notifications_user_id_fkey` (foreign key): `FOREIGN KEY (user_id) REFERENCES profiles(id) ON DELETE CASCADE`
- `notifications_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE INDEX idx_notifications_unread ON public.notifications USING btree (user_id) WHERE (NOT is_read)`
- `CREATE INDEX idx_notifications_user_created ON public.notifications USING btree (user_id, created_at DESC)`
- `CREATE UNIQUE INDEX notifications_pkey ON public.notifications USING btree (id)`

Table grants: authenticated: DELETE, INSERT, SELECT
Column grant: authenticated UPDATE on (is_read)

#### `public.pandit_blocked_dates` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `pandit_id` | uuid | no |  |
| `blocked_date` | date | no |  |
| `note` | text | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pandit_blocked_dates_note_check` (check): `CHECK (((note IS NULL) OR (char_length(note) <= 200)))`
- `pandit_blocked_dates_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `pandit_blocked_dates_pkey` (primary key): `PRIMARY KEY (id)`
- `pandit_blocked_dates_unique` (unique): `UNIQUE (pandit_id, blocked_date)`

Indexes:

- `CREATE UNIQUE INDEX pandit_blocked_dates_pkey ON public.pandit_blocked_dates USING btree (id)`
- `CREATE UNIQUE INDEX pandit_blocked_dates_unique ON public.pandit_blocked_dates USING btree (pandit_id, blocked_date)`

Table grants: authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.pandit_service_cities` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `pandit_id` | uuid | no |  |
| `city_id` | uuid | no |  |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pandit_service_cities_city_id_fkey` (foreign key): `FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE CASCADE`
- `pandit_service_cities_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `pandit_service_cities_pkey` (primary key): `PRIMARY KEY (id)`
- `pandit_service_cities_unique` (unique): `UNIQUE (pandit_id, city_id)`

Indexes:

- `CREATE INDEX idx_pandit_service_cities_city ON public.pandit_service_cities USING btree (city_id)`
- `CREATE UNIQUE INDEX pandit_service_cities_pkey ON public.pandit_service_cities USING btree (id)`
- `CREATE UNIQUE INDEX pandit_service_cities_unique ON public.pandit_service_cities USING btree (pandit_id, city_id)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT

#### `public.pandit_verification_events` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `pandit_id` | uuid | no |  |
| `from_status` | text | yes |  |
| `to_status` | text | no |  |
| `reason` | text | yes |  |
| `actor_id` | uuid | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pandit_verification_events_actor_id_fkey` (foreign key): `FOREIGN KEY (actor_id) REFERENCES profiles(id) ON DELETE SET NULL`
- `pandit_verification_events_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `pandit_verification_events_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE INDEX idx_pandit_verification_events_pandit ON public.pandit_verification_events USING btree (pandit_id, created_at DESC)`
- `CREATE UNIQUE INDEX pandit_verification_events_pkey ON public.pandit_verification_events USING btree (id)`

Table grants: authenticated: SELECT

#### `public.pandit_weekly_availability` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `pandit_id` | uuid | no |  |
| `weekday` | smallint | no |  |
| `start_time` | time without time zone | no |  |
| `end_time` | time without time zone | no |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pandit_weekly_availability_range_chk` (check): `CHECK ((end_time > start_time))`
- `pandit_weekly_availability_weekday_check` (check): `CHECK (((weekday >= 0) AND (weekday <= 6)))`
- `pandit_weekly_availability_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `pandit_weekly_availability_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE INDEX idx_pandit_weekly_availability_pandit ON public.pandit_weekly_availability USING btree (pandit_id, weekday, start_time)`
- `CREATE UNIQUE INDEX pandit_weekly_availability_pkey ON public.pandit_weekly_availability USING btree (id)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.pandits` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `profile_id` | uuid | yes |  |
| `display_name` | text | no |  |
| `photo_url` | text | yes |  |
| `experience_years` | integer | no | `5` |
| `languages` | _text | no | `'{}'::text[]` |
| `specializations` | _text | no | `'{}'::text[]` |
| `location` | text | no |  |
| `service_radius_km` | integer | no | `15` |
| `rating` | numeric | no | `5.0` |
| `total_reviews` | integer | no | `0` |
| `total_bookings` | integer | no | `0` |
| `base_price` | integer | no | `1500` |
| `verification_status` | text | no | `'pending'::text` |
| `is_available` | boolean | no | `true` |
| `bio` | text | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |
| `rejection_reason` | text | yes |  |
| `reviewed_at` | timestamp with time zone | yes |  |
| `submitted_at` | timestamp with time zone | yes |  |

Constraints:

- `pandits_base_price_check` (check): `CHECK ((base_price >= 0))`
- `pandits_experience_years_check` (check): `CHECK ((experience_years >= 0))`
- `pandits_rating_check` (check): `CHECK (((rating >= (0)::numeric) AND (rating <= (5)::numeric)))`
- `pandits_rejection_reason_check` (check): `CHECK (((rejection_reason IS NULL) OR (char_length(rejection_reason) <= 1000)))`
- `pandits_service_radius_km_check` (check): `CHECK ((service_radius_km >= 0))`
- `pandits_total_bookings_check` (check): `CHECK ((total_bookings >= 0))`
- `pandits_total_reviews_check` (check): `CHECK ((total_reviews >= 0))`
- `pandits_verification_status_check` (check): `CHECK ((verification_status = ANY (ARRAY['pending'::text, 'verified'::text, 'rejected'::text])))`
- `pandits_profile_id_fkey` (foreign key): `FOREIGN KEY (profile_id) REFERENCES profiles(id) ON DELETE SET NULL`
- `pandits_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE INDEX idx_pandits_review_queue ON public.pandits USING btree (submitted_at) WHERE (verification_status = 'pending'::text)`
- `CREATE INDEX idx_pandits_verified_rating ON public.pandits USING btree (verification_status, rating DESC)`
- `CREATE UNIQUE INDEX pandits_pkey ON public.pandits USING btree (id)`
- `CREATE UNIQUE INDEX pandits_profile_id_key ON public.pandits USING btree (profile_id) WHERE (profile_id IS NOT NULL)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.payments` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `booking_id` | uuid | no |  |
| `customer_id` | uuid | no |  |
| `purpose` | text | no |  |
| `amount` | integer | no |  |
| `currency` | text | no | `'INR'::text` |
| `status` | text | no | `'created'::text` |
| `razorpay_order_id` | text | no |  |
| `razorpay_payment_id` | text | yes |  |
| `failure_reason` | text | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `payments_amount_check` (check): `CHECK ((amount > 0))`
- `payments_purpose_check` (check): `CHECK ((purpose = ANY (ARRAY['full'::text, 'advance'::text, 'balance'::text])))`
- `payments_status_check` (check): `CHECK ((status = ANY (ARRAY['created'::text, 'paid'::text, 'failed'::text])))`
- `payments_booking_id_fkey` (foreign key): `FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE`
- `payments_customer_id_fkey` (foreign key): `FOREIGN KEY (customer_id) REFERENCES profiles(id) ON DELETE CASCADE`
- `payments_pkey` (primary key): `PRIMARY KEY (id)`
- `payments_razorpay_order_id_key` (unique): `UNIQUE (razorpay_order_id)`
- `payments_razorpay_payment_id_key` (unique): `UNIQUE (razorpay_payment_id)`

Indexes:

- `CREATE INDEX idx_payments_booking ON public.payments USING btree (booking_id, created_at DESC)`
- `CREATE INDEX idx_payments_customer ON public.payments USING btree (customer_id, created_at DESC)`
- `CREATE UNIQUE INDEX payments_pkey ON public.payments USING btree (id)`
- `CREATE UNIQUE INDEX payments_razorpay_order_id_key ON public.payments USING btree (razorpay_order_id)`
- `CREATE UNIQUE INDEX payments_razorpay_payment_id_key ON public.payments USING btree (razorpay_payment_id)`

Table grants: authenticated: SELECT

#### `public.pricing_settings` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | boolean | no | `true` |
| `platform_fee_flat` | integer | no | `0` |
| `platform_fee_percent` | numeric | no | `0` |
| `tax_percent` | numeric | no | `0` |
| `advance_percent` | integer | no | `50` |
| `online_payments_enabled` | boolean | no | `false` |
| `allow_pay_later` | boolean | no | `true` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pricing_settings_advance_percent_check` (check): `CHECK (((advance_percent >= 10) AND (advance_percent <= 100)))`
- `pricing_settings_id_check` (check): `CHECK (id)`
- `pricing_settings_platform_fee_flat_check` (check): `CHECK ((platform_fee_flat >= 0))`
- `pricing_settings_platform_fee_percent_check` (check): `CHECK (((platform_fee_percent >= (0)::numeric) AND (platform_fee_percent <= (50)::numeric)))`
- `pricing_settings_tax_percent_check` (check): `CHECK (((tax_percent >= (0)::numeric) AND (tax_percent <= (50)::numeric)))`
- `pricing_settings_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE UNIQUE INDEX pricing_settings_pkey ON public.pricing_settings USING btree (id)`

Table grants: anon: SELECT; authenticated: SELECT, UPDATE

#### `public.profiles` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no |  |
| `email` | text | no | `''::text` |
| `role` | text | no | `'customer'::text` |
| `full_name` | text | yes |  |
| `phone` | text | yes |  |
| `avatar_url` | text | yes |  |
| `location` | text | yes |  |
| `bio` | text | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |
| `city_id` | uuid | yes |  |

Constraints:

- `profiles_role_check` (check): `CHECK ((role = ANY (ARRAY['customer'::text, 'pandit'::text, 'admin'::text])))`
- `profiles_city_id_fkey` (foreign key): `FOREIGN KEY (city_id) REFERENCES cities(id) ON DELETE SET NULL`
- `profiles_id_fkey` (foreign key): `FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE`
- `profiles_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE UNIQUE INDEX profiles_pkey ON public.profiles USING btree (id)`

Table grants: authenticated: INSERT, SELECT
Column grant: anon SELECT on (full_name, id)
Column grant: authenticated UPDATE on (avatar_url, bio, city_id, full_name, location, phone)

#### `public.puja_packages` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `puja_id` | uuid | no |  |
| `tier` | text | no |  |
| `name` | text | no |  |
| `description` | text | yes |  |
| `dakshina` | integer | no |  |
| `samagri_charge` | integer | no | `0` |
| `inclusions` | _text | no | `'{}'::text[]` |
| `exclusions` | _text | no | `'{}'::text[]` |
| `is_active` | boolean | no | `true` |
| `sort_order` | integer | no | `0` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `puja_packages_dakshina_check` (check): `CHECK ((dakshina >= 0))`
- `puja_packages_description_check` (check): `CHECK (((description IS NULL) OR (char_length(description) <= 500)))`
- `puja_packages_name_check` (check): `CHECK (((char_length(name) >= 2) AND (char_length(name) <= 60)))`
- `puja_packages_samagri_charge_check` (check): `CHECK ((samagri_charge >= 0))`
- `puja_packages_tier_check` (check): `CHECK ((tier = ANY (ARRAY['basic'::text, 'standard'::text, 'premium'::text])))`
- `puja_packages_puja_id_fkey` (foreign key): `FOREIGN KEY (puja_id) REFERENCES pujas(id) ON DELETE CASCADE`
- `puja_packages_pkey` (primary key): `PRIMARY KEY (id)`
- `puja_packages_tier_unique` (unique): `UNIQUE (puja_id, tier)`

Indexes:

- `CREATE INDEX idx_puja_packages_puja ON public.puja_packages USING btree (puja_id, sort_order)`
- `CREATE UNIQUE INDEX puja_packages_pkey ON public.puja_packages USING btree (id)`
- `CREATE UNIQUE INDEX puja_packages_tier_unique ON public.puja_packages USING btree (puja_id, tier)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.puja_pandits` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `puja_id` | uuid | no |  |
| `pandit_id` | uuid | no |  |
| `custom_price` | integer | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `puja_pandits_custom_price_check` (check): `CHECK (((custom_price IS NULL) OR (custom_price >= 0)))`
- `puja_pandits_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `puja_pandits_puja_id_fkey` (foreign key): `FOREIGN KEY (puja_id) REFERENCES pujas(id) ON DELETE CASCADE`
- `puja_pandits_pkey` (primary key): `PRIMARY KEY (id)`
- `puja_pandits_puja_id_pandit_id_key` (unique): `UNIQUE (puja_id, pandit_id)`

Indexes:

- `CREATE INDEX idx_puja_pandits_pandit ON public.puja_pandits USING btree (pandit_id)`
- `CREATE INDEX idx_puja_pandits_puja ON public.puja_pandits USING btree (puja_id)`
- `CREATE UNIQUE INDEX puja_pandits_pkey ON public.puja_pandits USING btree (id)`
- `CREATE UNIQUE INDEX puja_pandits_puja_id_pandit_id_key ON public.puja_pandits USING btree (puja_id, pandit_id)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.pujas` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `name` | text | no |  |
| `slug` | text | no |  |
| `description` | text | no |  |
| `short_description` | text | yes |  |
| `category_id` | uuid | yes |  |
| `image_url` | text | yes |  |
| `starting_price` | integer | no | `1100` |
| `duration_mins` | integer | no | `90` |
| `popularity` | integer | no | `0` |
| `benefits` | _text | yes |  |
| `samagri_items` | _text | yes |  |
| `is_featured` | boolean | no | `false` |
| `is_active` | boolean | no | `true` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `pujas_duration_mins_check` (check): `CHECK ((duration_mins > 0))`
- `pujas_popularity_check` (check): `CHECK ((popularity >= 0))`
- `pujas_starting_price_check` (check): `CHECK ((starting_price >= 0))`
- `pujas_category_id_fkey` (foreign key): `FOREIGN KEY (category_id) REFERENCES categories(id) ON DELETE SET NULL`
- `pujas_pkey` (primary key): `PRIMARY KEY (id)`
- `pujas_slug_key` (unique): `UNIQUE (slug)`

Indexes:

- `CREATE INDEX idx_pujas_active_popularity ON public.pujas USING btree (is_active, popularity DESC)`
- `CREATE INDEX idx_pujas_category ON public.pujas USING btree (category_id)`
- `CREATE INDEX idx_pujas_featured ON public.pujas USING btree (is_featured) WHERE is_featured`
- `CREATE UNIQUE INDEX pujas_pkey ON public.pujas USING btree (id)`
- `CREATE UNIQUE INDEX pujas_slug_key ON public.pujas USING btree (slug)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.reviews` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `booking_id` | uuid | no |  |
| `customer_id` | uuid | no |  |
| `pandit_id` | uuid | no |  |
| `rating` | integer | no |  |
| `comment` | text | yes |  |
| `is_published` | boolean | no | `true` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `reviews_rating_check` (check): `CHECK (((rating >= 1) AND (rating <= 5)))`
- `reviews_booking_id_fkey` (foreign key): `FOREIGN KEY (booking_id) REFERENCES bookings(id) ON DELETE CASCADE`
- `reviews_customer_id_fkey` (foreign key): `FOREIGN KEY (customer_id) REFERENCES profiles(id) ON DELETE CASCADE`
- `reviews_pandit_id_fkey` (foreign key): `FOREIGN KEY (pandit_id) REFERENCES pandits(id) ON DELETE CASCADE`
- `reviews_pkey` (primary key): `PRIMARY KEY (id)`
- `reviews_booking_id_key` (unique): `UNIQUE (booking_id)`

Indexes:

- `CREATE INDEX idx_reviews_customer ON public.reviews USING btree (customer_id)`
- `CREATE INDEX idx_reviews_pandit_created ON public.reviews USING btree (pandit_id, created_at DESC)`
- `CREATE UNIQUE INDEX reviews_booking_id_key ON public.reviews USING btree (booking_id)`
- `CREATE UNIQUE INDEX reviews_pkey ON public.reviews USING btree (id)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.samagri_categories` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `name` | text | no |  |
| `slug` | text | no |  |
| `sort_order` | integer | no | `0` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `samagri_categories_pkey` (primary key): `PRIMARY KEY (id)`
- `samagri_categories_name_key` (unique): `UNIQUE (name)`
- `samagri_categories_slug_key` (unique): `UNIQUE (slug)`

Indexes:

- `CREATE UNIQUE INDEX samagri_categories_name_key ON public.samagri_categories USING btree (name)`
- `CREATE UNIQUE INDEX samagri_categories_pkey ON public.samagri_categories USING btree (id)`
- `CREATE UNIQUE INDEX samagri_categories_slug_key ON public.samagri_categories USING btree (slug)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.samagri_order_items` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `order_id` | uuid | no |  |
| `product_id` | uuid | yes |  |
| `product_name` | text | no |  |
| `product_image` | text | yes |  |
| `unit_price` | integer | no |  |
| `quantity` | integer | no |  |
| `subtotal` | integer | no |  |
| `created_at` | timestamp with time zone | no | `now()` |

Constraints:

- `samagri_order_items_quantity_check` (check): `CHECK ((quantity > 0))`
- `samagri_order_items_subtotal_check` (check): `CHECK ((subtotal >= 0))`
- `samagri_order_items_unit_price_check` (check): `CHECK ((unit_price >= 0))`
- `samagri_order_items_order_id_fkey` (foreign key): `FOREIGN KEY (order_id) REFERENCES samagri_orders(id) ON DELETE CASCADE`
- `samagri_order_items_product_id_fkey` (foreign key): `FOREIGN KEY (product_id) REFERENCES samagri_products(id) ON DELETE SET NULL`
- `samagri_order_items_pkey` (primary key): `PRIMARY KEY (id)`

Indexes:

- `CREATE INDEX idx_samagri_order_items_order ON public.samagri_order_items USING btree (order_id)`
- `CREATE INDEX idx_samagri_order_items_product ON public.samagri_order_items USING btree (product_id)`
- `CREATE UNIQUE INDEX samagri_order_items_pkey ON public.samagri_order_items USING btree (id)`

Table grants: authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.samagri_orders` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `customer_id` | uuid | no |  |
| `order_ref` | text | no |  |
| `total` | integer | no | `0` |
| `status` | text | no | `'pending'::text` |
| `payment_method` | text | yes |  |
| `address` | text | no |  |
| `city` | text | no |  |
| `pincode` | text | yes |  |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `samagri_orders_status_check` (check): `CHECK ((status = ANY (ARRAY['pending'::text, 'paid'::text, 'shipped'::text, 'delivered'::text, 'cancelled'::text])))`
- `samagri_orders_total_check` (check): `CHECK ((total >= 0))`
- `samagri_orders_customer_id_fkey` (foreign key): `FOREIGN KEY (customer_id) REFERENCES profiles(id) ON DELETE CASCADE`
- `samagri_orders_pkey` (primary key): `PRIMARY KEY (id)`
- `samagri_orders_order_ref_key` (unique): `UNIQUE (order_ref)`

Indexes:

- `CREATE INDEX idx_samagri_orders_customer_created ON public.samagri_orders USING btree (customer_id, created_at DESC)`
- `CREATE UNIQUE INDEX samagri_orders_order_ref_key ON public.samagri_orders USING btree (order_ref)`
- `CREATE UNIQUE INDEX samagri_orders_pkey ON public.samagri_orders USING btree (id)`

Table grants: authenticated: DELETE, INSERT, SELECT, UPDATE

#### `public.samagri_products` (RLS enabled)

| Column | Type | Null | Default |
|---|---|---|---|
| `id` | uuid | no | `gen_random_uuid()` |
| `name` | text | no |  |
| `slug` | text | no |  |
| `description` | text | yes |  |
| `category_id` | uuid | yes |  |
| `image_url` | text | yes |  |
| `price` | integer | no | `0` |
| `unit` | text | no | `'piece'::text` |
| `stock` | integer | no | `50` |
| `is_active` | boolean | no | `true` |
| `created_at` | timestamp with time zone | no | `now()` |
| `updated_at` | timestamp with time zone | no | `now()` |

Constraints:

- `samagri_products_price_check` (check): `CHECK ((price >= 0))`
- `samagri_products_stock_check` (check): `CHECK ((stock >= 0))`
- `samagri_products_category_id_fkey` (foreign key): `FOREIGN KEY (category_id) REFERENCES samagri_categories(id) ON DELETE SET NULL`
- `samagri_products_pkey` (primary key): `PRIMARY KEY (id)`
- `samagri_products_slug_key` (unique): `UNIQUE (slug)`

Indexes:

- `CREATE INDEX idx_samagri_products_active ON public.samagri_products USING btree (is_active, name)`
- `CREATE INDEX idx_samagri_products_category ON public.samagri_products USING btree (category_id)`
- `CREATE UNIQUE INDEX samagri_products_pkey ON public.samagri_products USING btree (id)`
- `CREATE UNIQUE INDEX samagri_products_slug_key ON public.samagri_products USING btree (slug)`

Table grants: anon: SELECT; authenticated: DELETE, INSERT, SELECT, UPDATE

### A2. RLS policies

| Table | Policy | Command | Roles | USING | WITH CHECK |
|---|---|---|---|---|---|
| bookings | `pn_bookings_delete_admin` | DELETE | authenticated | `pujanow_is_admin()` | `` |
| bookings | `pn_bookings_insert` | INSERT | authenticated | `` | `((customer_id = auth.uid()) AND (status = 'pending'::text) AND (payment_status = 'pending'::text))` |
| bookings | `pn_bookings_select` | SELECT | authenticated | `((customer_id = auth.uid()) OR pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` | `` |
| bookings | `pn_bookings_update` | UPDATE | authenticated | `((customer_id = auth.uid()) OR pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` | `((customer_id = auth.uid()) OR pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` |
| cancellation_rules | `pn_cancellation_rules_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| cancellation_rules | `pn_cancellation_rules_select` | SELECT | anon, authenticated | `true` | `` |
| categories | `pn_categories_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| categories | `pn_categories_select` | SELECT | anon, authenticated | `true` | `` |
| cities | `pn_cities_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| cities | `pn_cities_select` | SELECT | anon, authenticated | `(is_active OR pujanow_is_admin())` | `` |
| notifications | `pn_notifications_delete` | DELETE | authenticated | `((user_id = auth.uid()) OR pujanow_is_admin())` | `` |
| notifications | `pn_notifications_insert` | INSERT | authenticated | `` | `((user_id = auth.uid()) OR pujanow_shares_booking_with(user_id) OR pujanow_is_admin())` |
| notifications | `pn_notifications_select` | SELECT | authenticated | `((user_id = auth.uid()) OR pujanow_is_admin())` | `` |
| notifications | `pn_notifications_update` | UPDATE | authenticated | `(user_id = auth.uid())` | `(user_id = auth.uid())` |
| pandit_blocked_dates | `pn_blocked_dates_owner` | ALL | authenticated | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` |
| pandit_service_cities | `pn_service_cities_select` | SELECT | anon, authenticated | `((EXISTS ( SELECT 1 FROM pandits p WHERE ((p.id = pandit_service_cities.pandit_id) AND ((p.verification_status = 'verified'::text) OR (p.profile_id = auth.uid()))))) OR pujanow_is_admin())` | `` |
| pandit_service_cities | `pn_service_cities_write` | ALL | authenticated | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` |
| pandit_verification_events | `pn_verification_events_admin_select` | SELECT | authenticated | `pujanow_is_admin()` | `` |
| pandit_weekly_availability | `pn_weekly_availability_select` | SELECT | anon, authenticated | `((EXISTS ( SELECT 1 FROM pandits p WHERE ((p.id = pandit_weekly_availability.pandit_id) AND ((p.verification_status = 'verified'::text) OR (p.profile_id = auth.uid()))))) OR pujanow_is_admin())` | `` |
| pandit_weekly_availability | `pn_weekly_availability_write` | ALL | authenticated | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` | `(pujanow_is_pandit_owner(pandit_id) OR pujanow_is_admin())` |
| pandits | `pn_pandits_delete_admin` | DELETE | authenticated | `pujanow_is_admin()` | `` |
| pandits | `pn_pandits_insert` | INSERT | authenticated | `` | `(pujanow_is_admin() OR ((profile_id = auth.uid()) AND (EXISTS ( SELECT 1 FROM profiles WHERE ((profiles.id = auth.uid()) AND (profiles.role = 'pandit'::text))))))` |
| pandits | `pn_pandits_select` | SELECT | anon, authenticated | `((verification_status = 'verified'::text) OR (profile_id = auth.uid()) OR pujanow_is_admin())` | `` |
| pandits | `pn_pandits_update` | UPDATE | authenticated | `((profile_id = auth.uid()) OR pujanow_is_admin())` | `((profile_id = auth.uid()) OR pujanow_is_admin())` |
| payments | `pn_payments_select` | SELECT | authenticated | `((customer_id = auth.uid()) OR pujanow_is_admin())` | `` |
| pricing_settings | `pn_pricing_settings_admin_update` | UPDATE | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| pricing_settings | `pn_pricing_settings_select` | SELECT | anon, authenticated | `true` | `` |
| profiles | `pn_profiles_insert_self` | INSERT | authenticated | `` | `((id = auth.uid()) AND (role = ANY (ARRAY['customer'::text, 'pandit'::text])))` |
| profiles | `pn_profiles_select` | SELECT | authenticated | `((id = auth.uid()) OR pujanow_is_admin())` | `` |
| profiles | `pn_profiles_update` | UPDATE | authenticated | `((id = auth.uid()) OR pujanow_is_admin())` | `((id = auth.uid()) OR pujanow_is_admin())` |
| puja_packages | `pn_puja_packages_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| puja_packages | `pn_puja_packages_select` | SELECT | anon, authenticated | `((is_active AND (EXISTS ( SELECT 1 FROM pujas p WHERE ((p.id = puja_packages.puja_id) AND p.is_active)))) OR pujanow_is_admin())` | `` |
| puja_pandits | `pn_puja_pandits_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| puja_pandits | `pn_puja_pandits_pandit_delete` | DELETE | authenticated | `pujanow_is_pandit_owner(pandit_id)` | `` |
| puja_pandits | `pn_puja_pandits_pandit_insert` | INSERT | authenticated | `` | `(pujanow_is_pandit_owner(pandit_id) AND (EXISTS ( SELECT 1 FROM pujas pj WHERE ((pj.id = puja_pandits.puja_id) AND pj.is_active))))` |
| puja_pandits | `pn_puja_pandits_pandit_update` | UPDATE | authenticated | `pujanow_is_pandit_owner(pandit_id)` | `(pujanow_is_pandit_owner(pandit_id) AND (EXISTS ( SELECT 1 FROM pujas pj WHERE ((pj.id = puja_pandits.puja_id) AND pj.is_active))))` |
| puja_pandits | `pn_puja_pandits_select` | SELECT | anon, authenticated | `((EXISTS ( SELECT 1 FROM pandits p WHERE ((p.id = puja_pandits.pandit_id) AND ((p.verification_status = 'verified'::text) OR (p.profile_id = auth.uid()))))) OR pujanow_is_admin())` | `` |
| pujas | `pn_pujas_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| pujas | `pn_pujas_select` | SELECT | anon, authenticated | `(is_active OR pujanow_is_admin())` | `` |
| reviews | `pn_reviews_delete` | DELETE | authenticated | `((customer_id = auth.uid()) OR pujanow_is_admin())` | `` |
| reviews | `pn_reviews_insert` | INSERT | authenticated | `` | `((customer_id = auth.uid()) AND (EXISTS ( SELECT 1 FROM bookings b WHERE ((b.id = reviews.booking_id) AND (b.customer_id = auth.uid()) AND (b.status = 'completed'::text) AND (b.pandit_id = reviews.pandit_id)))))` |
| reviews | `pn_reviews_select` | SELECT | anon, authenticated | `(is_published OR (customer_id = auth.uid()) OR pujanow_is_admin())` | `` |
| reviews | `pn_reviews_update` | UPDATE | authenticated | `((customer_id = auth.uid()) OR pujanow_is_admin())` | `((customer_id = auth.uid()) OR pujanow_is_admin())` |
| samagri_categories | `pn_samagri_categories_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| samagri_categories | `pn_samagri_categories_select` | SELECT | anon, authenticated | `true` | `` |
| samagri_order_items | `pn_samagri_order_items_delete_admin` | DELETE | authenticated | `pujanow_is_admin()` | `` |
| samagri_order_items | `pn_samagri_order_items_insert` | INSERT | authenticated | `` | `(pujanow_owns_pending_order(order_id) OR pujanow_is_admin())` |
| samagri_order_items | `pn_samagri_order_items_select` | SELECT | authenticated | `(pujanow_is_admin() OR (EXISTS ( SELECT 1 FROM samagri_orders o WHERE ((o.id = samagri_order_items.order_id) AND (o.customer_id = auth.uid())))))` | `` |
| samagri_order_items | `pn_samagri_order_items_update_admin` | UPDATE | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| samagri_orders | `pn_samagri_orders_delete_admin` | DELETE | authenticated | `pujanow_is_admin()` | `` |
| samagri_orders | `pn_samagri_orders_insert` | INSERT | authenticated | `` | `((customer_id = auth.uid()) AND (status = 'pending'::text))` |
| samagri_orders | `pn_samagri_orders_select` | SELECT | authenticated | `((customer_id = auth.uid()) OR pujanow_is_admin())` | `` |
| samagri_orders | `pn_samagri_orders_update_admin` | UPDATE | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| samagri_products | `pn_samagri_products_admin_write` | ALL | authenticated | `pujanow_is_admin()` | `pujanow_is_admin()` |
| samagri_products | `pn_samagri_products_select` | SELECT | anon, authenticated | `(is_active OR pujanow_is_admin())` | `` |

### A3. Triggers

| Table | Trigger | Enabled | Definition |
|---|---|---|---|
| auth.users | `pn_on_auth_user_created` | O | `AFTER INSERT ON auth.users FOR EACH ROW EXECUTE FUNCTION pujanow_handle_new_user()` |
| bookings | `pn_bookings_after_status_change` | O | `AFTER UPDATE ON public.bookings FOR EACH ROW WHEN ((old.status IS DISTINCT FROM new.status)) EXECUTE FUNCTION pujanow_bookings_after_status_change()` |
| bookings | `pn_bookings_guard_update` | O | `BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION pujanow_bookings_guard_update()` |
| bookings | `pn_bookings_notify_admins` | O | `AFTER INSERT OR UPDATE OF status ON public.bookings FOR EACH ROW EXECUTE FUNCTION pujanow_bookings_notify_admins()` |
| bookings | `pn_bookings_prepare_insert` | O | `BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION pujanow_bookings_prepare_insert()` |
| bookings | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| cancellation_rules | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.cancellation_rules FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| categories | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.categories FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| cities | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.cities FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| pandit_blocked_dates | `pn_blocked_dates_check` | O | `BEFORE INSERT OR UPDATE ON public.pandit_blocked_dates FOR EACH ROW EXECUTE FUNCTION pujanow_blocked_dates_check()` |
| pandit_weekly_availability | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.pandit_weekly_availability FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| pandit_weekly_availability | `pn_weekly_availability_check` | O | `BEFORE INSERT OR UPDATE ON public.pandit_weekly_availability FOR EACH ROW EXECUTE FUNCTION pujanow_weekly_availability_check()` |
| pandits | `pn_pandits_after_status_change` | O | `AFTER UPDATE ON public.pandits FOR EACH ROW WHEN ((old.verification_status IS DISTINCT FROM new.verification_status)) EXECUTE FUNCTION pujanow_pandits_after_status_change()` |
| pandits | `pn_pandits_guard` | O | `BEFORE INSERT OR UPDATE ON public.pandits FOR EACH ROW EXECUTE FUNCTION pujanow_pandits_guard()` |
| pandits | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.pandits FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| payments | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.payments FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| pricing_settings | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.pricing_settings FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| profiles | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.profiles FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| puja_packages | `pn_packages_sync_puja` | O | `AFTER INSERT OR DELETE OR UPDATE ON public.puja_packages FOR EACH ROW EXECUTE FUNCTION pujanow_packages_sync_puja()` |
| puja_packages | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.puja_packages FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| pujas | `pn_pujas_require_package` | O | `BEFORE INSERT OR UPDATE OF is_active ON public.pujas FOR EACH ROW EXECUTE FUNCTION pujanow_pujas_require_package()` |
| pujas | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.pujas FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| reviews | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.reviews FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| samagri_categories | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.samagri_categories FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| samagri_order_items | `pn_order_items_set_price` | O | `BEFORE INSERT ON public.samagri_order_items FOR EACH ROW EXECUTE FUNCTION pujanow_order_items_set_price()` |
| samagri_order_items | `pn_order_items_sync_total` | O | `AFTER INSERT OR DELETE OR UPDATE ON public.samagri_order_items FOR EACH ROW EXECUTE FUNCTION pujanow_order_items_sync_total()` |
| samagri_orders | `pn_orders_guard_update` | O | `BEFORE UPDATE ON public.samagri_orders FOR EACH ROW WHEN ((pg_trigger_depth() = 0)) EXECUTE FUNCTION pujanow_orders_guard_update()` |
| samagri_orders | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.samagri_orders FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |
| samagri_products | `pn_set_updated_at` | O | `BEFORE UPDATE ON public.samagri_products FOR EACH ROW EXECUTE FUNCTION pujanow_set_updated_at()` |

### A4. Functions

| Function | Returns | Lang | Security definer | Config | EXECUTE granted to |
|---|---|---|---|---|---|
| `pujanow_blocked_dates_check()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_bookings_after_status_change()` | trigger | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_bookings_guard_update()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_bookings_notify_admins()` | trigger | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_bookings_prepare_insert()` | trigger | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_handle_new_user()` | trigger | plpgsql | yes | search_path=public | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_is_admin()` | boolean | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_is_own_pandit_photo(text)` | boolean | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_is_pandit_owner(uuid)` | boolean | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_order_items_set_price()` | trigger | plpgsql | yes | search_path=public | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_order_items_sync_total()` | trigger | plpgsql | yes | search_path=public | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_orders_guard_update()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_owns_pending_order(uuid)` | boolean | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_packages_sync_puja()` | trigger | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_pandit_blocked_dates(uuid,date,date)` | SETOF date | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_pandit_busy_slots(uuid,date,date)` | TABLE(busy_date date, start_time time without time zone, end_time time without time zone) | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_pandit_speaks(text[],text)` | boolean | sql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_pandits_after_status_change()` | trigger | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_pandits_guard()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_pujas_require_package()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_quote(uuid,uuid,text)` | TABLE(dakshina integer, samagri integer, platform_fee integer, tax integer, discount integer, total integer, due_now integer, advance_percent integer) | plpgsql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_record_payment_failure(text,text)` | void | plpgsql | yes | search_path=public | postgres, service_role |
| `pujanow_record_payment(text,text)` | bookings | plpgsql | yes | search_path=public | postgres, service_role |
| `pujanow_set_updated_at()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_shares_booking_with(uuid)` | boolean | sql | yes | search_path=public | anon, authenticated, postgres, service_role |
| `pujanow_slot_time(text)` | time without time zone | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |
| `pujanow_weekly_availability_check()` | trigger | plpgsql | no |  | PUBLIC, anon, authenticated, postgres, service_role |

### A5. Enums and custom types

None in `public` (the snapshot reports no enums; statuses are `text` columns with CHECK constraints).

### A6. Realtime publications

- `supabase_realtime`: `bookings`
- `supabase_realtime_messages_publication`: `realtime.messages`

### A7. Storage

Buckets: `pandit-photos` (public)

| Policy (storage.objects) | Command | Roles | USING | WITH CHECK |
|---|---|---|---|---|
| `pn_pandit_photos_delete` | DELETE | authenticated | `((bucket_id = 'pandit-photos'::text) AND (((storage.foldername(name))[1] = (auth.uid())::text) OR pujanow_is_admin()))` | `` |
| `pn_pandit_photos_insert` | INSERT | authenticated | `` | `((bucket_id = 'pandit-photos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text) AND (EXISTS ( SELECT 1 FROM profiles pr WHERE ((pr.id = auth.uid()) AND (pr.role = 'pandit'::text)))))` |
| `pn_pandit_photos_select` | SELECT | authenticated | `((bucket_id = 'pandit-photos'::text) AND (((storage.foldername(name))[1] = (auth.uid())::text) OR pujanow_is_admin()))` | `` |
| `pn_pandit_photos_update` | UPDATE | authenticated | `((bucket_id = 'pandit-photos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))` | `((bucket_id = 'pandit-photos'::text) AND ((storage.foldername(name))[1] = (auth.uid())::text))` |

### A8. Row counts on 2 Dec (counts only)

`bookings` 4 · `cancellation_rules` 5 · `categories` 13 · `cities` 24 · `notifications` 9 · `pandit_blocked_dates` 0 · `pandit_service_cities` 7 · `pandit_verification_events` 1 · `pandit_weekly_availability` 6 · `pandits` 7 · `payments` 0 · `pricing_settings` 1 · `profiles` 3 · `puja_packages` 12 · `puja_pandits` 27 · `pujas` 28 · `reviews` 0 · `samagri_categories` 6 · `samagri_order_items` 2 · `samagri_orders` 2 · `samagri_products` 12
