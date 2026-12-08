# PujaNow: Production Readiness Audit

**Date:** 8 December 2026 · **Type:** audit only. No code, migration, file or database record was changed, and no SQL was run against live Supabase.
**Live project:** `ezadlkpczmbtqjbrjxyc` (PostgreSQL 17.11) · **Production frontend:** https://puja-now.vercel.app

---

## 0. How this was checked

### Evidence used

| # | Source | What it can prove |
|---|---|---|
| E1 | Repository source: the live app only (`App.tsx` routes, `*Page.tsx`, `components/`, `lib/`) | What the code does |
| E2 | Live schema snapshot `supabase/manual/live_schema_snapshot_2026-12-02.txt` (from `inspect_live_schema_v2.sql`, run by you on 2 Dec) | Tables, columns, constraints, triggers, function bodies, grants and RLS policies **as of 2 Dec** |
| E3 | Read-only probes, 8 Dec (anonymous publishable key, GET only; script `scratchpad/live_probe_readiness.mjs`) | Whether a table, column or RPC exists **today**; public row counts. Edge functions: an OPTIONS request and an empty POST without a user token, both of which return before any database or Razorpay work |
| E4 | Deployed site (public GET of its JavaScript chunks) | Which code is live: 33 of 34 chunks are byte-length identical to a local build of this repository. The SEO chunk differs by 49 bytes, almost certainly the site-URL setting. Last modified **7 Dec 2026 18:55 GMT** |
| E5 | Local checks: `tsc`, `eslint`, `vite build` (written to a scratch folder, not `dist/`) | Code health |
| E6 | Local database test suites (PGlite, in-memory; live definitions copied from E2) | Database logic, migrations, rollbacks |
| E7 | Anonymous UI smoke test of the production build, 2 Dec (17 routes × phone/tablet/desktop; every write to Supabase blocked) | Public pages render, no overflow or console errors, no broken links |
| E8 | Earlier audits in `supabase/manual/` (`demo_vs_live_audit.md`, `fake_pandits_safety_audit.md`, RLS audit tests) | Cross-checked, not taken on trust |

### What could not be checked (stated, not assumed)
- **Signed-in flows on live** (booking as a customer, accepting as a pandit, admin actions, checkout). They write data, there are no test accounts, and writes were forbidden.
- **Live state since 2 Dec for anything anonymous probes can't see:** triggers, policies, the notification type constraint, Samagri step 2, the reviews guard, and the booking-cancel wording fix.
- **External dashboards:** Supabase Auth settings (email confirmation, SMTP, redirect URLs), Razorpay account and KYC, Vercel environment variables, edge-function secrets.

### Classification used
**Verified** = implemented and proven by E2–E7 · **Unverified** = implemented in code, but not proven to work end to end on live · **Partial** = parts missing or depending on an unapplied migration · **Not implemented** · **Blocked** = needs external credentials, an account or your authorization.

---

## A. Frontend: completion and remaining work

The live app is the routed set in `src/App.tsx`. The lowercase files `src/pages/{admin,auth,booking,catalogue,customer,pandit,pandit-map,pandits,planning}.tsx`, plus `src/store.tsx`, `src/data.ts`, `src/shell.tsx`, `src/routes.ts` and `src/ui.tsx`, are an **unused demo prototype**: not imported, and not in the bundle.

### A1. Public pages

| Feature | Route | Status | Evidence and notes |
|---|---|---|---|
| Home | `/` | **Verified (renders)**, content issues | E7. Shows **"10,000+ rituals performed"** (`HomePage.tsx:145`), an unsupported claim, and three **sample testimonials** with invented names and ratings (`HomePage.tsx:446–474`, labelled "Sample"). FAQ says payment "is not processed by this demo experience" (`:503`). |
| Explore pujas | `/explore` | **Verified (renders)** | E7. 12 active pujas on live (E3). |
| Puja detail | `/pujas/:slug` | **Partial** | Renders (E7). Significance, ritual steps, FAQs, occasions and samagri checklist links need the **Guides migration, which is not on live** (E3: `pujas.significance` is missing). The page falls back to basic content. |
| Find a pandit | `/pandits` | **Verified (renders)**, data issue | E7. 7 verified pandits are listed; **6 are seeded demo pandits** with invented ratings and no login (E3). |
| Pandit detail | `/pandits/:id` | **Verified (renders)**, data issue | Same as above. Ratings come from static columns, not from reviews. |
| City landing pages | `/pandit-in/:slug` | **Verified (renders)** | E7 (`/pandit-in/noida`). Static, pre-rendered HTML for search engines (`scripts/prerender-seo.mjs`). |
| Guides | `/guides` | **Partial** | Renders (E7). Full guide content waits for the Guides migration. The footer's "Refund Policy" link points here. |
| Samagri store, product page | `/samagri`, `/samagri/:slug` | **Verified (renders)** | E7. 12 products on live (E3). |
| Cart and checkout | `/cart` | **Unverified** | Checkout calls RPC `pujanow_create_samagri_order`, which **exists on live since after 2 Dec** (E3). Payment options: **cash or UPI on delivery only** (`CartPage.tsx:12–13`); no online payment for Samagri. No live order was placed in this audit. |
| Booking flow | `/booking` | **Unverified** | Renders (E7). Server-side quote (`pujanow_quote`), busy slots and blocked dates (all exist on live, E3); the price is set by the database insert trigger. Online payment is off (`pricing_settings.online_payments_enabled = false`, E3), so **pay later is the only option**. |
| Sign up, sign in, email confirmation | `/auth` | **Unverified** | PKCE email-link flow, roles customer or pandit (`lib/auth.tsx:195`). Supabase Auth settings unknown. |
| **Password reset** | (none) | **Not implemented** | No `resetPasswordForEmail` / `updateUser` anywhere in the live code. A user who forgets their password cannot recover the account. |
| AI assistant | `/ai-assistant` | **Not implemented** (labelled demo) | Keyword-matched, pre-written answers (`AIAssistantPage.tsx:30–60`). Clearly labelled "Demo". |
| 404 page | any other route | **Verified** | E7. |
| Footer: legal links | all pages | **Not implemented** | "Privacy Policy" and "Terms of Service" are dead links (`Footer.tsx:165–166`). "Refund Policy" opens `/guides`. All four social icons are dead links (`:102`). |
| Footer: contact details | all pages | **Broken / unverified** | `care@pujanow.in`: **the domain `pujanow.in` does not exist in DNS** (no website, mail or nameserver records; checked 8 Dec), so email cannot be delivered. The phone `+91 80456 78900` and Bengaluru address are unverified and look like placeholders. |

### A2. Customer dashboard (`/dashboard/*`, `CustomerDashboardPage.tsx`)
Tabs: overview, bookings, orders, notifications, saved, profile.

| Feature | Status | Notes |
|---|---|---|
| Bookings list, status, price breakdown, live updates | Unverified | Reads `bookings`; `bookings` is in the realtime publication on live (E2). |
| Cancel own booking, refund estimate | Unverified (logic verified locally) | The refund comes from `cancellation_rules` in the database guard (E2 function body; E6). |
| Pay online for a booking | **Blocked** | Edge functions not deployed (E3), online payments off. |
| Cancellation reason and refund status on the card | Verified in code | `CustomerDashboardPage.tsx:627–634`. |
| Samagri order history | Unverified | |
| Notifications tab, bell | Partial | Reading works; **live push does not**, because `notifications` is not in the realtime publication (E2). The list refreshes on focus. |
| Saved pandits | Partial | Stored in browser `localStorage` only (`lib/hooks.ts`); lost across devices. |
| **Leave a review** | **Not implemented** | `createReview` (`lib/data.ts:246`) is never called. Live has 0 reviews. |
| Profile, city | Unverified | |

### A3. Pandit dashboard (`/pandit-dashboard/*`)
Tabs: overview, bookings, profile, services, availability, notifications, account.

| Feature | Status | Notes |
|---|---|---|
| Profile application, photo upload, submit for review | Unverified | `pandit-photos` storage bucket and policies exist (E2). |
| Services, cities, weekly hours, blocked dates | Unverified | Tables and triggers on live (E2). |
| Accept, decline (with reason), cancel, complete | Unverified (logic verified) | Rules enforced by the live guard function (E2); covered by local tests (E6). |
| **Told about new booking requests** | **Partial / likely broken** | The deployed frontend relies on database triggers for these notifications (the only notification the browser inserts is the refund notice, `admin.ts:573`). The trigger `pn_bookings_notify_new_request` **was not on live on 2 Dec** (E2), and its status since is unknown. Unless notifications step 1 has been applied, **pandits receive no notification of a new booking**. |
| Payouts and earnings settlement | Not implemented | No payout or settlement code in the live app. |

### A4. Admin dashboard (`/admin/*`)
Tabs: overview, bookings, samagri orders, catalogue and pricing, pandit applications, users, notifications, settings. Analytics come from real booking rows.

| Feature | Status | Notes |
|---|---|---|
| Bookings: filter, assign or replace pandit, confirm on behalf, complete, cancel with reason | Unverified on live; cancel path verified in code and locally | Admin cancel or confirm **misattributes the action to the pandit** in the customer's notification. The fix `booking_cancel_wording_fix.sql` is prepared, tested 62/62, and awaiting your authorization. The default "Needs attention" filter hides pending bookings that have a pandit, including overdue ones (`BookingsManager.tsx:34–35`). |
| Refund recording | Partial | The admin records a refund done **manually in the Razorpay dashboard**; there is no refund API call. |
| Samagri orders | Unverified | Status changes; customer notifications for orders need notifications step 1. |
| Catalogue and pricing (pujas, packages, categories, cities, pricing settings, cancellation rules) | Unverified | Tables on live (E2). |
| Pandit applications (verify or reject) | Unverified | `pandit_verification_events` on live. |
| Users | Unverified | Admin creation is manual, via `supabase/manual/phase1_auth_admin_setup.sql`. |

### A5. Cross-cutting
- **Responsive layout:** **Verified for public pages on 2 Dec** (E7: 17 routes × 375, 768 and 1440 px, no horizontal overflow, no console errors, 69 links checked, 0 broken). Not re-run on the 7 Dec deployment. Signed-in screens were only checked as their sign-in guard.
- **SEO:** pre-rendered pages, sitemap and robots (`scripts/prerender-seo.mjs`); `VITE_SITE_URL` is set in `.env`.
- **Images:** loaded from `images.pexels.com` (hot-linked); credits are in `src/photo-credits.json`.
- **Legacy prototype in `src/`:** breaks `npm run typecheck` (`pandit-map.tsx` imports `leaflet`, which isn't installed) and causes most lint warnings. Not shipped.

---

## B. Backend: completion and remaining work

The backend is **Supabase**: PostgREST over tables with RLS, Postgres functions and triggers, Auth, Storage, Realtime, plus **three Deno edge functions**.

### B1. Endpoints

| Endpoint | Purpose | Status |
|---|---|---|
| PostgREST tables (21 on live, E2) | All CRUD, guarded by RLS and triggers | Verified (schema and policies, E2) |
| RPC `pujanow_quote` | Server-side price quote | Verified exists (E3) |
| RPC `pujanow_pandit_busy_slots`, `pujanow_pandit_blocked_dates` | Availability | Verified exists (E3) |
| RPC `pujanow_create_samagri_order` | Secure Samagri checkout (price, stock reservation) | Verified exists (E3, new since 2 Dec) |
| RPC `pujanow_pandits_available_on` | Date-based pandit search (Guides file) | **Missing on live** (E3) |
| RPC `pujanow_record_payment`, `pujanow_record_payment_failure` | Record Razorpay payments | Exist (E2); **not executable by anon or signed-in users** (E2 grants) ✔ |
| Edge `create-payment-order` | Razorpay order for the amount the database says is due | **Not deployed** (E3: 404) |
| Edge `verify-payment` | Server-side HMAC signature check, then `record_payment` | **Not deployed** (E3: 404) |
| Edge `razorpay-webhook` | Captured and failed payments, HMAC-verified | **Not deployed** (E3: 404) |

### B2. Operations

| Area | Status | Evidence and notes |
|---|---|---|
| Auth (sign up, sign in, PKCE email links, session) | Unverified | Code (E1); Supabase settings unknown. |
| Role model and authorization | **Verified** | Profile insert allows only `customer` or `pandit`; the column update grant excludes `role`; admin access is through `pujanow_is_admin()` (E2). Route guards in the browser are cosmetic; the database enforces access. |
| Booking creation (pricing, verified pandit, city, language, weekly hours, blocked dates, slot conflicts, date window, pay-later setting) | **Verified (logic)** | Live `pujanow_bookings_prepare_insert` body (E2); local suites (E6). Live end-to-end not exercised. |
| Status transitions: accept, decline, cancel, complete | **Verified (logic)** | Live `pujanow_bookings_guard_update` (E2); E6. Pandits can't accept past dates or unpaid online bookings; they need a reason to decline. |
| Cancellation by customer, pandit or admin; refund amount and status | **Verified (logic)** | E2 and E6; the refund status for ₹0 paid is `not_applicable`. |
| Refund execution | **Partial** | Amounts are computed; the money is refunded **manually** in Razorpay and recorded by an admin. No Razorpay refund API. |
| Notifications: status changes (accepted, declined, cancelled, completed) and admin alerts | Verified (live functions exist, E2) | Wording bug for admin actions: patch ready. |
| Notifications: new request to pandit, assignment, Samagri orders | **Not on live as of 2 Dec**; unknown since | `notifications_live_reconciliation.sql` step 1 (tested 55/55). Do **not** run the repo migration `20261202140000_notifications.sql` on live. |
| Notifications: realtime push | **Not on live as of 2 Dec** | Step 1 adds `notifications` to `supabase_realtime`. |
| Email, SMS or WhatsApp notifications | **Not implemented** | No `pg_net`, no sending edge function (E2); in-app only. Auth emails come from Supabase. |
| Razorpay payments | **Blocked** | Code is complete and well designed (E1). Not deployed, online payments off. |
| Samagri ordering | **Unverified (secure path live)** | Step 1 is on live (E3). **Step 2** (closes the old direct-insert path) status unknown. Online payment not offered. |
| Marketplace (cities, packages, pricing settings, cancellation rules, categories) | **Verified (applied)** | E2 and E3: 24 cities, 12 packages, 13 categories. |
| Guides backend | **Not applied** | E3. |
| Reviews and ratings | **Partial** | Table and RLS exist; no UI; `pandits.rating` and `total_reviews` are static columns with nothing calculating them; reviews guard not on live as of 2 Dec. |
| Pandit payouts | **Not implemented** | |
| Error handling | Implemented | Database errors are mapped to friendly messages (`marketplaceErrorMessage`); edge functions return generic messages and log details server-side. |

---

## C. Database: completion and remaining work

### C1. Migration inventory

Nothing was applied through the Supabase CLI: the migration history is empty on live (E2). Everything was applied by hand in the SQL Editor, so **status comes from the objects present, not from file names.**

| File | Purpose | Live status | Evidence |
|---|---|---|---|
| `pujanow_safe_schema.sql` | Base schema: `pn_*` policies, helpers | **Applied (equivalent)** | E2: live policy and function names match this file |
| `20261112120147_create_pujanow_schema.sql` | Original base schema | **Superseded**; its policy names are not on live | E2 |
| `20261112120303_make_pandit_profile_nullable.sql` | `pandits.profile_id` nullable | **Effect present** | Demo pandits have null `profile_id` |
| `20261112120349_seed_pujanow_catalog.sql` | Catalogue and **6 demo pandits** | **Applied** | E2 and E3 |
| `20261113120000_fix_catalog_images.sql` | Image URLs | Not checked | Not decisive for launch |
| `20261115120000_pandit_management.sql` | Availability, blocked dates, verification events, pandit guard | **Applied** | E2 |
| `20261116120000_booking_requests.sql` | Booking guard, status-change notifications | **Applied** | E2 |
| `20261118120000_marketplace_core.sql` (via `manual/ready_to_run/01_marketplace_core_reviewed.sql`) | Cities, packages, pricing, payments, quote, insert trigger | **Applied** | E2 and E3 |
| `20261120120000_guides_samagri_discovery.sql` | Old combined file, marked **DO NOT RUN** | **Not applied; must not be run** | File header |
| `20261202120000_samagri_secure_orders.sql` (step 1) | Secure checkout RPC, stock reservation | **Applied after 2 Dec** | E3: RPC and `stock_reserved` exist |
| `20261202120100_samagri_lock_direct_inserts.sql` (step 2) | Close the direct-insert path | **Unknown; now due** | Frontend using the RPC is deployed (E4) |
| `20261202130000_puja_guides.sql` | Guide fields and checklist links | **Not applied** | E3 |
| `20261202140000_notifications.sql` | Repo version | **Must not run on live**; use the reconciliation files | |
| `20261202150000_reviews_guard.sql` | Stop reviews being moved to another pandit | **Not on live as of 2 Dec**; unknown since | E2 |
| `manual/notifications_live_reconciliation.sql` (step 1) | Triggers, type, link rule, realtime, wording | **Not on live as of 2 Dec**; unknown since | Run `verify_notifications_live.sql` (read-only) to know |
| `manual/notifications_live_reconciliation_step2_insert_policy.sql` | Tighten notification insert policy | Not applied (needs step 1 and the frontend first) | |
| `manual/booking_cancel_wording_fix.sql` + `_rollback.sql` | Admin cancel and confirm wording | **Prepared, GO given, awaiting authorization** | 62/62 local tests |
| `manual/ready_to_run/01_marketplace_core_rollback_v3.sql` | Marketplace rollback | Obsolete once Guides is applied; blocks Guides until you retire it | File header of `puja_guides` |

### C2. Live schema (2 Dec snapshot, refreshed where possible)
- **21 tables, RLS enabled on all 21.**
- Triggers on `bookings`: prepare_insert, guard_update, after_status_change, notify_admins, set_updated_at. Samagri: order guard, item price and total triggers, plus a stock trigger (step 1).
- Payment-recording functions are server-only. Trigger and helper functions are executable by `anon` and `authenticated` (default grants). Trigger functions can't be called through the API, so this is low risk.
- Storage: `pandit-photos` (public bucket; uploads only into the owner's own folder).
- Data on 2 Dec:
  - catalogue: 28 pujas (12 active), 24 cities, 12 packages;
  - bookings: **4, all with demo pandits; 1 still pending and overdue (Pune, 3 Dec, a real customer)**;
  - money and activity: payments 0, notifications 9, Samagri orders 2, reviews 0.
- Today (E3): 7 verified pandits, **6 of them demo pandits without a login**; 0 reviews; online payments off.

### C3. Database issues
1. **Demo pandits** are verified and bookable with invented ratings (`supabase/manual/fake_pandits_safety_audit.md`).
2. **Ratings are static columns.** No trigger or view derives them from reviews.
3. **Notification triggers and realtime** missing as of 2 Dec. The type constraint lacks `order_update`, which the deployed frontend already reads.
4. **Guides not applied.** It is blocked by the marketplace-rollback decision.
5. **Samagri step 2 and the reviews guard** are security tightening still to do.
6. The **booking reference** is generated in the browser. It's unique-constrained, so the collision risk is low.

---

## D. Third-party integrations

| Integration | Status | What is needed |
|---|---|---|
| Supabase (database, Auth, Storage, Realtime) | **Live** | Confirm Auth settings: email confirmation on or off, **custom SMTP** (Supabase's built-in sender is rate-limited and meant for testing), redirect URLs including `https://puja-now.vercel.app/`. |
| Razorpay | **Blocked by credentials** | Live keys and account KYC (Razorpay asks for privacy, terms, refund and contact pages); `supabase secrets set RAZORPAY_KEY_ID/RAZORPAY_KEY_SECRET/RAZORPAY_WEBHOOK_SECRET`; deploy the 3 functions (the webhook with `--no-verify-jwt`); register the webhook URL; then switch on `online_payments_enabled`. |
| Vercel hosting | **Live**; matches the repository | Keep the environment variables in sync. |
| Domain `pujanow.in` | **Does not exist** | Register it, or remove it from the footer and contact email. |
| Email, SMS, WhatsApp provider | Not implemented | Needed for booking and order messages outside the app. |
| AI model provider | Not implemented | Only if the assistant is to be real. A key must live in an edge function, never the browser. |
| Error monitoring, analytics | Not implemented | None found. |
| Images (Pexels hot-links) | Live | Consider self-hosting or a CDN for reliability. |

---

## E. Security and authorization

**Strong points (verified):**
- RLS is on for every table.
- Prices, totals and refunds are set by database triggers, never by the browser.
- The booking guard limits who may change what.
- Users can't raise their own role.
- Payment recording is server-only, with HMAC verification and constant-time comparison.
- Only the publishable key is in the frontend; secrets would live in edge functions.
- PKCE auth.
- `.env*` and `.vercel` are git-ignored.

**Open issues:**

| # | Issue | Severity | Fix |
|---|---|---|---|
| S1 | Samagri direct-insert path is still open unless step 2 was applied: a customer could create an order bypassing the RPC, for example with no items or without reserving stock | Medium | Apply `20261202120100_samagri_lock_direct_inserts.sql` (the frontend is already on the RPC) |
| S2 | Notification insert policy lets a customer write into their pandit's inbox (`pujanow_shares_booking_with`) | Medium | Notifications step 1, then step 2 |
| S3 | A review author can move their review to another pandit | Medium (0 reviews today) | Apply `20261202150000_reviews_guard.sql` |
| S4 | Reviews publish without moderation (`is_published: true` on insert) | Business decision | Decide before adding the review form |
| S5 | No limit on how many booking requests a signed-in user can create | Low–medium | Rate limit or captcha later |
| S6 | No privacy policy or terms while collecting names, phones, addresses and emails (India DPDP Act) | **Compliance blocker** | Publish the policies |
| S7 | Helper functions executable by `anon` (default grants) | Low | Optional revoke |
| S8 | Edge-function CORS `*` | Low (bearer-token auth) | Optionally restrict to the site origin |
| S9 | Demo prototype code still in `src/` | Low | Move it out of `src/` |

---

## F. Testing results (run 8 Dec unless stated)

| Check | Result |
|---|---|
| `tsc --noEmit -p tsconfig.app.json` | **1 error**, only in the unused legacy `src/pages/pandit-map.tsx` (missing `leaflet`). Live code type-checks clean. |
| `eslint .` | **0 errors, 26 warnings.** All are in the legacy prototype or are the development-only `react-refresh/only-export-components` rule (`lib/auth.tsx`, `cart.tsx`, `router.tsx`, `toast.tsx`). |
| `vite build` (to a scratch folder) | **Pass.** Main chunk 403 kB (119 kB gzip); pages are lazy-loaded. |
| Deployed build vs repository | **Match** (33 of 34 chunks identical in size; SEO chunk differs by 49 bytes). |
| UI smoke, 2 Dec (anonymous; 17 routes × 3 viewports; writes blocked) | **52/52 page loads without overflow, errors or broken links**; 69 links checked. Not re-run on the 7 Dec build. |
| Local database suites (PGlite, live definitions copied in) | See table F1. |
| `tests/e2e/*` | **Not applicable.** These drive the legacy demo (`pujanow.demo.v1`), not the real app; the `npm test` scripts they mention don't exist. |
| Signed-in end-to-end on live or staging | **Not done.** There is no staging project or test accounts. |

### F1. Database test suites

These prove the **database logic** on Postgres 16.4 with the live definitions copied in. They do not prove that live behaves the same; that needs the read-only checks in section I.

| Suite | Covers | Result |
|---|---|---|
| `test.mjs` | Marketplace rules: booking insert, pricing, guard, availability | **80/80** |
| `rollback_test.mjs` (v3) | Marketplace rollback v3 | **79/80.** The 1 failure: the restored booking-guard text isn't byte-identical to the 25 Nov snapshot, because of line endings only (CRLF vs LF). Behaviour is identical, and the v3-specific checks pass 18/18. |
| `preflight_test.mjs` (v3) | `00_live_preflight_readonly.sql` | **16/16** |
| `exact_file_test.mjs` (v3) | The exact reviewed marketplace file | **29/29** |
| `plan_test.mjs` | Migration-order simulation | **21/21** |
| `samagri_test.mjs` | Samagri steps 1 and 2 | **57/57** |
| `guides_test.mjs` | `20261202130000_puja_guides.sql` | **40/40** |
| `rls_test.mjs` | RLS audit (who can read and write what) | **73/73** |
| `inspect_test.mjs` | `inspect_live_schema_v2.sql` is read-only and correct | **9/9** |
| `notif_test.mjs` | Repository notifications migration | **54/54** |
| `notif_recon_test.mjs` | Live notifications reconciliation steps 1 and 2, and the verify file | **55/55** |
| `cancel_fix_test.mjs` | Booking-cancel wording fix and its rollback | **62/62** |
| **Total** | | **575 passed, 1 failed (576)** |

(The first run, without the rollback-file argument, used the old v1 rollback file, and two suites stopped while parsing it. Rerun with v3, the current file, gives the results above.)

---

## G. Missing or broken functionality

**Broken or misleading now (on the live site):**
1. Six demo pandits are bookable; bookings to them can never be accepted. One real customer's booking (Pune, 3 Dec) is still pending and overdue.
2. Invented ratings, review counts, booking counts, the "10,000+ rituals" claim and sample testimonials.
3. Pandits are likely not notified of new booking requests (trigger missing on 2 Dec, frontend relies on it).
4. Admin cancel or confirm notifications name the pandit as the actor (fix ready).
5. Contact email domain does not exist; legal links are dead; the refund-policy link opens the guides page.
6. No live notification push (refresh on focus only).
7. The admin "Needs attention" view doesn't flag overdue pending bookings.

**Missing:**
8. Password reset.
9. Review form, and ratings calculated from reviews.
10. Online payment (Razorpay not deployed), Samagri online payment, refund API, pandit payouts.
11. Email, SMS or WhatsApp notifications.
12. Full puja guides (migration pending).
13. Server-side saved pandits.
14. A real AI assistant (currently a labelled demo).
15. Monitoring and analytics; a staging environment; end-to-end tests of the real app.

---

## H. Exact launch blockers

A public launch should not happen until each of these is resolved:

| # | Blocker | Type | Owner action |
|---|---|---|---|
| H1 | 6 demo pandits verified and bookable, with invented ratings | Live data | Approve hiding them (plan in `fake_pandits_safety_audit.md`) |
| H2 | Overdue pending booking of a real customer | Live data | Apply the wording fix, then cancel through the admin dashboard (section 11.8 of that report) |
| H3 | Invented homepage claim and sample testimonials | Frontend | Remove or replace with real data |
| H4 | No privacy policy, terms or refund policy; contact details on a non-existent domain | Legal and content | Write the pages; get real contact details or a domain |
| H5 | Pandit new-request notifications are probably not working | Database | Run `verify_notifications_live.sql` (read-only); if step 1 is missing, apply it |
| H6 | Admin action notifications misattribute the actor | Database | Authorize `booking_cancel_wording_fix.sql` (or step 1, which includes it) |
| H7 | No password reset | Frontend | Add the forgot-password and reset flow |
| H8 | Supabase Auth email delivery unverified (SMTP, redirect URLs) | Configuration | Check the dashboard; set custom SMTP |
| H9 | Real supply: only **1** real verified pandit | Business | Onboard pandits in the cities you serve |
| H10 | Samagri direct-insert path (S1) | Database security | Apply Samagri step 2 |
| H11 | No end-to-end test of signed-in flows | Process | Run a scripted pass on a staging copy, or with test accounts you approve |

**Conditional blocker:**
- **H12 (only if launch needs online payment):** Razorpay credentials and KYC, deploying the functions, the webhook, and switching on online payments. A pay-later-only launch is possible without it.

---

## I. Recommended implementation order

1. **Read-only first:** run `verify_notifications_live.sql` and a fresh `inspect_live_schema_v2.sql` snapshot. They settle every "unknown since 2 Dec" item.
2. **Customer-facing data (your approval):** apply `booking_cancel_wording_fix.sql`, then cancel the overdue Pune booking (after contacting the customer), then hide the 6 demo pandits.
3. **Database security and notifications:**
   - notifications step 1, if not applied;
   - Samagri step 2;
   - reviews guard;
   - notifications step 2.
4. **Frontend content and legal:** remove the invented claims and testimonials; add Privacy, Terms and Refund pages; fix the contact details and social links; add the forgot-password flow; show overdue pending bookings in the admin's "Needs attention".
5. **Configuration:** Supabase Auth SMTP and redirect URLs; domain decision.
6. **Supply:** onboard and verify real pandits.
7. **Testing:** a staging Supabase project; an end-to-end suite for customer, pandit and admin journeys; move the legacy prototype out of `src/`.
8. **Guides:** retire the marketplace rollback window, then apply `20261202130000_puja_guides.sql`.
9. **Reviews:** review form, moderation decision, and ratings calculated by the server.
10. **Payments (when wanted):** Razorpay KYC, secrets, deploy, webhook, switch on; then Samagri online payment and refund handling.
11. **Later:** email/SMS/WhatsApp messages, server-side saved pandits, real AI assistant, monitoring and analytics, payouts.

---

## J. Final production-readiness assessment

**Not ready for a public launch.** The core platform is substantially built and well engineered:
- the server enforces pricing, booking rules, roles and payments;
- RLS covers every table;
- the deployed frontend matches the repository and builds cleanly.

What stands in the way is mostly **not missing engineering**. It is live data (demo pandits, an overdue booking), misleading and missing content (claims, legal pages, contact details), a handful of prepared database steps that still need your authorization, configuration (Auth email, Razorpay), and the lack of real pandit supply and end-to-end testing.

### Why no single completion percentage
A percentage would imply a precision the evidence doesn't support:
- most signed-in features are implemented but **not proven on live**;
- several live database states are **unknown since 2 Dec**;
- the biggest gaps (legal, data, supply, credentials) aren't measured in code.

Instead, here is the feature tally from sections A and B, counting each table row once:

| Area (rows counted) | Verified | Unverified | Partial | Not implemented | Blocked |
|---|---|---|---|---|---|
| Frontend (36: tables A1–A4) | 7 | 16 | 7 | 5 | 1 |
| Backend (26: tables B1 and B2) | 11 | 3 | 6 | 2 | 4 |
| Database (15: migrations C1 that matter for launch, plus rating calculation) | 7 | 4 | 0 | 1 | 3 |

How to read the table:
- The rows are **not weighted.** A dead footer link counts the same as the booking engine. So the table shows *where the uncertainty is*, not how much work remains.
- **Frontend:** most features are built, and the largest group is "built but not proven while signed in". 7 of the 36 are proven: the public pages, which render cleanly.
- **Backend:** the core booking and authorization logic is proven. Payments are blocked on credentials and deployment.
- **Database:** the applied base is solid. The remaining items are unknowns since 2 Dec, or steps waiting for your authorization.

A meaningful percentage becomes possible after three things:
1. the read-only verification (section I, step 1);
2. one signed-in end-to-end pass;
3. the content and legal decisions.

---

## Prioritized remaining-work checklist

**P0: before any public launch**
- [ ] Run `verify_notifications_live.sql` and a fresh schema snapshot (read-only)
- [ ] Authorize and apply `booking_cancel_wording_fix.sql`; check `wording_fix_applied = true`
- [ ] Contact the Pune customer; cancel the overdue booking through the admin dashboard; run the read-only check
- [ ] Approve and hide the 6 demo pandits
- [ ] Apply notifications reconciliation step 1 (if missing) so pandits are told of new requests
- [ ] Apply Samagri step 2 (close the direct-insert path)
- [ ] Remove "10,000+ rituals" and the sample testimonials; fix the "demo experience" FAQ text
- [ ] Publish Privacy Policy, Terms of Service and Refund/Cancellation Policy pages; link them in the footer
- [ ] Real contact email, phone and address (register `pujanow.in` or use another domain); fix or remove social links
- [ ] Forgot-password and reset-password flow
- [ ] Supabase Auth: custom SMTP, redirect URLs, confirm the email-confirmation setting
- [ ] Onboard and verify real pandits for the launch cities
- [ ] End-to-end test of customer, pandit and admin journeys (staging or approved test accounts)

**P1: soon after, or before enabling the related feature**
- [ ] Reviews guard; then notifications step 2
- [ ] Admin "Needs attention" includes overdue pending bookings
- [ ] Review form, moderation decision, server-calculated ratings (reset the seeded values)
- [ ] Retire the marketplace rollback; apply the Guides migration
- [ ] Razorpay: KYC, secrets, deploy the 3 functions, webhook, enable online payments (if payments are in scope)
- [ ] Email or WhatsApp booking messages
- [ ] Error monitoring and basic analytics
- [ ] Move the legacy prototype out of `src/`; replace `tests/e2e` with tests of the real app

**P2: improvements**
- [ ] Samagri online payment; refund via the Razorpay API; pandit payouts
- [ ] Saved pandits on the server
- [ ] Real AI assistant (key server-side, rate-limited) or remove the page
- [ ] Booking-request rate limiting; restrict edge-function CORS; revoke unneeded function grants
- [ ] Generate the booking reference in the database; self-host images
