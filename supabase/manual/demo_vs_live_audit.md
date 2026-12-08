# PujaNow: demo store vs live Supabase — audit

Date: 7 Dec 2026. Read-only audit: no source code, SQL, schema, data, payment or deployment files were changed.

## Evidence used

| Source | What it shows |
|---|---|
| Source code (`src/`) | Imports traced from `index.html` → `src/main.tsx` → `src/App.tsx` |
| Production build (`dist/`, built 2 Dec from the current source) | Which code actually ships |
| `supabase/manual/live_schema_snapshot_2026-12-02.txt` | Live tables, row counts, RLS policies, grants, triggers, functions (2 Dec, 18:41 UTC) |
| One anonymous read-only REST GET on 7 Dec | The public pandit listing exactly as any visitor sees it |

"Live" below means the database in that snapshot. Pending migrations (notifications reconciliation, Samagri secure orders, Guides) are **not** on live.

---

## 1. Summary

1. **The legacy demo store is not used by the real app.** `src/store.tsx` and everything built on it is a separate prototype. Nothing reachable from `App.tsx` imports it, and none of it is in the production bundle (`pujanow.demo.v1`, `demoBanks`, `FAIL_CARD`, `seedBookings` are absent from `dist/`).
2. **The real app is already Supabase-backed** for bookings, booking requests, pandit management, availability, the catalogue, the Samagri catalogue, orders, admin tools, notifications and payments (Razorpay through Edge Functions).
3. **The most serious demo content is in the live database, not the code.** Six seeded demo pandits are publicly listed as verified and bookable. They have invented ratings, review counts and booking counts, and no login account, so nobody can accept their bookings.
4. **Remaining browser-only features:** saved pandits (`localStorage` only), the cart (`localStorage`, acceptable), the city choice (`localStorage`, synced to the profile for customers), and the AI assistant (pre-written answers).
5. **Hard-coded marketing content ships:** "10,000+ rituals performed" and three sample testimonials with invented names and star ratings.

---

## 2. Prioritised findings

Priority: **P0** misleads customers or breaks a live flow now · **P1** feature not connected to Supabase · **P2** acceptable, or clean-up.

| # | Feature | Current implementation | Supabase table / function on live | RLS supports it | Frontend connected | What is needed | Priority |
|---|---|---|---|---|---|---|---|
| 1 | Demo pandits in the live database | Seed migration `20261112120349_seed_pujanow_catalog.sql` lines 176–232 inserted 6 pandits (`a0000001…`–`a0000006…`), `profile_id` NULL, `verification_status = 'verified'` | `pandits`: 7 rows on live, all verified. The 6 demo rows serve Varanasi, Pune, Ahmedabad, Chennai, Patna and Kolkata and offer 4–5 pujas each | Yes: `pn_pandits_select` shows verified pandits to anon; the booking insert trigger accepts any verified pandit serving the city | **Yes.** Listed on Find a Pandit, puja pages, booking flow, homepage average rating | **Business decision, then an approved data change.** Hide them (e.g. `is_available = false` or not verified) or remove them. Without a login, a booking sent to them can never be accepted, and their "new request" notification has no recipient. Until then, only an admin can act on such bookings. | **P0** |
| 2 | Pandit rating and review counts | `pandits.rating`, `total_reviews`, `total_bookings` are plain columns. Demo rows hold invented values (rating 4.6–5.0, 67–245 reviews, 145–680 bookings) | `reviews` table exists with **0 rows**. No trigger or view derives `rating` / `total_reviews` from reviews (no live function touches them except the pandit guard, which only stops pandits editing them) | `pn_reviews_select` lets anyone read published reviews | Partly. Cards and `PanditDetailPage` show the stored columns; `fetchReviewsForPandit` (`lib/data.ts:231`) lists real reviews | Server-side calculation (trigger or view) of rating and count from published reviews; reset seeded values. Without it, real reviews never change a pandit's rating. | **P0** |
| 3 | Homepage claims and testimonials | `src/pages/HomePage.tsx:145` "10,000+ rituals performed"; lines 446–474: three testimonials with invented names, cities and star ratings (labelled "Sample testimonials") | `reviews` (published reviews with comments); `bookings` for counts (not readable by anon) | Published reviews are readable by anon; booking counts would need a safe public aggregate (view or function) | No (hard-coded) | Remove the "10,000+" claim or replace it with a real figure from a public aggregate. Replace sample testimonials with real published reviews; `fetchLocalCityData` (`lib/guides.ts:104`) already queries them for city pages. | **P0** |
| 4 | Leaving a review | `createReview` exists (`lib/data.ts:246`) but **no screen calls it**. It inserts with `is_published: true` | `reviews` exists | `pn_reviews_insert`: own completed booking with that pandit only. `pn_reviews_update` lets the author change any column, including `is_published` (reviews guard migration not applied) | **No** | Add a review form for completed bookings on the customer dashboard. Decide on moderation (publish immediately or after admin review). Apply the reviews guard. | P1 |
| 5 | Saved pandits | `useSavedPandits` in `src/lib/hooks.ts:20–60`, key `pujanow_saved_pandits` in `localStorage`. Customer dashboard "Saved Pandits" tab says "saved on this device" | **None** (no saved-pandits table among the 21 live tables) | n/a | No (browser only; lost across devices and on clearing storage) | If cross-device saving is wanted: new table (customer_id, pandit_id, unique pair) with RLS limited to own rows, and a hook rewrite. Otherwise keep it and leave the "on this device" wording. | P1 |
| 6 | AI assistant | `src/pages/AIAssistantPage.tsx`: keyword-matched, pre-written answers with a simulated delay; also previewed on the homepage. Clearly labelled "Demo" | **None** (no Edge Function or table) | n/a | No | Product decision. A real assistant needs an Edge Function calling a model (key server-side only), plus rate limiting. Until then, keep the demo labels. | P1 |
| 7 | Samagri checkout | Cart page calls `createSamagriOrder` → RPC `pujanow_create_samagri_order` (`lib/data.ts:352`) | RPC **missing on live** (Samagri secure orders step 1 pending). Live still has the older path: direct inserts plus `pn_order_items_set_price`, which re-prices items and checks stock server-side but does not reserve stock | Direct-insert policies exist; RPC grants pending | Current code: **No** (fails cleanly with "Ordering is temporarily unavailable"). Older deployed build: yes, via direct inserts | Apply Samagri step 1 before deploying this frontend, then step 2 (see earlier migration plan). | P1 (deployment order) |
| 8 | Notifications, live updates | `src/lib/notifications.ts` subscribes to Realtime on `notifications` and refreshes on focus | `notifications` table and policies exist; **not** in `supabase_realtime`; triggers that create booking/Samagri notifications are missing | Read / mark-read / delete: yes | Yes for reading; live updates don't arrive until the table joins the publication | `notifications_live_reconciliation.sql` (prepared, not applied). | P1 (deployment order) |
| 9 | Cart contents | `src/lib/cart.tsx`, key `pujanow_cart`: stores whole product objects (price and stock at the time they were added) | No cart table (not needed) | n/a | Prices and stock are re-checked by the server at checkout (live trigger now; RPC later) | Keep. Minor: the client stock cap is skipped when `stock` is 0, so out-of-stock items can be added; the server refuses them at checkout. | P2 |
| 10 | City choice | `src/lib/city.tsx`, keys `pujanow.city`, `pujanow.cityPrompted` | `cities` (24), `profiles.city_id` | Customers may update `city_id` (column grant on profiles) | **Yes.** Saved to the profile for signed-in customers (`saveProfileCity`); the profile's city wins on next sign-in | None. | P2 |
| 11 | Sign-in session | `src/lib/supabase.ts:66` (`persistSession`) | Supabase Auth | n/a | Yes | None (standard Supabase behaviour). | — |
| 12 | Booking reference | `generateRef('PN')` in the browser (`lib/utils.ts:78`, used at `lib/data.ts:186`) | `bookings.booking_ref` is UNIQUE on live | Insert policy allows it | Yes | Low risk: a rare collision fails that one insert. Optional: generate the reference in the insert trigger. | P2 |
| 13 | Types ahead of live | `src/types/index.ts`: `SamagriOrder.stock_reserved?`, puja guide fields (`significance`, `ritual_steps`, `faqs`, `occasions`), `NotificationType` `'order_update'` | Not on live yet (pending migrations) | n/a | Optional fields, so the UI copes when they are absent | None until the migrations are applied. | P2 |
| 14 | Pre-marketplace fallbacks | `isMissingMigration` branches (`lib/marketplace.ts:21`, used in `BookingPage`, `guides.ts`, `CatalogueManager`) | Marketplace is applied on live | n/a | Yes | Optional clean-up once Guides is applied: keep the Guides fallbacks, the marketplace ones can go. | P2 |

---

## 3. Legacy demo prototype (not shipped)

| File | What it simulates |
|---|---|
| `src/store.tsx` | Whole app state (accounts, bookings, messages, payouts, settings) seeded from `seed()` and saved to `localStorage` key `pujanow.demo.v1`; "Reset demo data" |
| `src/data.ts` (root, not `src/lib/data.ts`) | Seed pujas, pandits, bookings, demo banks, failure card/UPI/bank, demo map positions, placeholder policy text |
| `src/shell.tsx`, `src/routes.ts`, `src/ui.tsx` (root) | The demo's layout, routing and UI kit, including a "view as pandit" switcher |
| `src/pages/admin.tsx`, `auth.tsx`, `booking.tsx`, `catalogue.tsx`, `customer.tsx`, `pandit.tsx`, `pandit-map.tsx`, `pandits.tsx`, `planning.tsx` | Demo screens: demo sign-in, demo checkout and payments, demo refunds and payouts, demo map |

**Reachability:** these files import only each other; nothing reachable from `App.tsx` imports any of them, and none of their markers is in `dist/`.

**Side effects that still matter:**
- `npm run typecheck` fails only because `src/pages/pandit-map.tsx` imports `leaflet`, which is not installed. The live app is unaffected.
- `tests/e2e/*` drives the **demo**, not the real app (`helpers.mjs`: `KEY = "pujanow.demo.v1"`, base URL `localhost:8444`). Its README mentions `npm test` / `npm run test:audit`, which are not in `package.json`. These tests give no assurance about the live app.

**What to do (separate, approved change):** move the prototype out of `src/` (or delete it), so `tsc` and lint check only live code. Then replace the e2e suites with tests against the real app, using a test Supabase project, never production.

---

## 4. Live screens that are already fully Supabase-backed

| Area | Files | Backed by |
|---|---|---|
| Customer dashboard | `pages/CustomerDashboardPage.tsx` | `bookings` (+ Realtime), `samagri_orders` / `samagri_order_items`, `profiles`, `cancellation_rules`, notifications. Only "Saved Pandits" is browser-only (#5) |
| Pandit dashboard | `pages/PanditDashboardPage.tsx`, `components/pandit/*` | `pandits`, `puja_pandits`, `pandit_service_cities`, `pandit_weekly_availability`, `pandit_blocked_dates`, `bookings` (+ Realtime), storage bucket `pandit-photos` |
| Admin dashboard | `pages/AdminDashboardPage.tsx`, `components/admin/*`, `lib/admin.ts` | `profiles`, `pandits` + `pandit_verification_events`, `bookings`, `samagri_orders`, catalogue tables (`pujas`, `puja_packages`, `categories`, `cities`, `pricing_settings`, `cancellation_rules`). Analytics are computed from real booking rows |
| Booking requests | `lib/bookingRequests.ts` | `bookings` updates guarded by `pn_bookings_guard_update`; `bookings` is in `supabase_realtime` |
| Booking and pricing | `pages/BookingPage.tsx`, `lib/marketplace.ts` | `pujanow_quote`, `pujanow_pandit_busy_slots`, `pujanow_pandit_blocked_dates`, insert trigger `pn_bookings_prepare_insert` (server-set prices) |
| Payments | `lib/payments.ts`, `supabase/functions/*` | Razorpay via Edge Functions; `payments` table (0 rows). Online payments are switched off in `pricing_settings`. Not reviewed further (out of scope) |

---

## 5. Recommended order

1. **Decide what to do with the 6 demo pandits** (#1). This is the only item that affects real customers today. Any change to live data needs your explicit approval, and none was made here.
2. **Remove or replace the invented homepage claims and testimonials** (#3). Frontend only.
3. **Make ratings real** (#2), then **add the review form** with a moderation decision and the reviews guard (#4).
4. **Finish the pending database work in the agreed order**: notifications reconciliation step 1, then Samagri step 1, then deploy, then notifications step 2 and Samagri step 2 (#7, #8).
5. **Saved pandits on the server** (#5) and the **AI assistant** (#6), if the product needs them.
6. **Archive the demo prototype** and rebuild the e2e tests against the real app (section 3).
