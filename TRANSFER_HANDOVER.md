# PujaNow: Transfer Handover

**Prepared:** 8 December 2026 · **Repository:** https://github.com/Manya1201s/PujaNow, branch `main`, commit `6d6e6a7`
**Purpose:** let another developer understand, run, back up, restore or archive PujaNow without the original author.
**Nature:** documentation only. No code, database, deployment or account was changed to produce it.

Labels: **VERIFIED** (seen in evidence) · **UNKNOWN** (not verified; do not assume).

---

## Document index

| Document | Contents |
|---|---|
| [README.md](README.md) | Quick start |
| **TRANSFER_HANDOVER.md** (this file) | Architecture, functionality, services, risks |
| [PROJECT_STATUS.md](PROJECT_STATUS.md) | Feature matrix and known issues |
| [supabase/manual/DATABASE_HANDOVER.md](supabase/manual/DATABASE_HANDOVER.md) | Database inventory, migration status, rebuild order |
| [supabase/manual/BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md) | Backup and restore commands |
| [supabase/manual/ENVIRONMENT_SETUP.md](supabase/manual/ENVIRONMENT_SETUP.md) | Variable names, local setup, dashboard settings |
| [SHUTDOWN_CHECKLIST.md](SHUTDOWN_CHECKLIST.md) | Safe shutdown order |
| [PRODUCTION_READINESS_AUDIT.md](PRODUCTION_READINESS_AUDIT.md) | Detailed 8 Dec audit (partly superseded, see PROJECT_STATUS §4) |
| [supabase/manual/fake_pandits_safety_audit.md](supabase/manual/fake_pandits_safety_audit.md), [supabase/manual/demo_vs_live_audit.md](supabase/manual/demo_vs_live_audit.md) | Demo pandits and the Pune booking |

---

## 1. What PujaNow is

PujaNow is a marketplace where devotees book verified pandits for pujas (rituals) in Indian cities, and buy puja samagri (ritual supplies). It has three roles:
- **customers**, who book and order;
- **pandits**, who manage their profile and availability and accept bookings;
- **admins**, who verify pandits, manage the catalogue and pricing, and handle bookings and orders.

## 2. Services and accounts

| Service | Identifier | Purpose | Verified | Owner / access |
|---|---|---|---|---|
| GitHub | `Manya1201s/PujaNow` (remote `origin`), branch `main` @ `6d6e6a7`, in sync with `origin/main` on 8 Dec | Source code | VERIFIED (local git) | Owner **UNKNOWN** beyond the account name |
| GitHub (second remote) | `ESTROCtech/astropandit` (remote `estroc`); the old README pointed here | **UNKNOWN**: possibly an earlier or mirror repository | Remote configured locally | **UNKNOWN** |
| Supabase | Project ref `ezadlkpczmbtqjbrjxyc`, `https://ezadlkpczmbtqjbrjxyc.supabase.co`; CLI link name `puja-bolt`; PostgreSQL 17.11 | Database, Auth, Storage, Realtime, Edge Functions | VERIFIED (snapshot, probes) | Organization, plan, region, members: **UNKNOWN** |
| Vercel | Project serving https://puja-now.vercel.app; deployment last modified 7 Dec 2026; its JavaScript matches a build of this repository | Frontend hosting | VERIFIED (public site) | Team/account, project name, Git auto-deploy setting: **UNKNOWN** |
| Razorpay | No account details in the repository | Online payments (deferred) | Code only; functions **not deployed** | Account, KYC, keys, webhook: **UNKNOWN** |
| Domain | `pujanow.in` appears in the footer and contact email | none | **Does not exist** in DNS (8 Dec) | n/a |
| Images | `images.pexels.com` (hot-linked); credits in `src/photo-credits.json` | Catalogue images | VERIFIED | Pexels licence |
| Email (Auth) | Supabase built-in sender or custom SMTP | Sign-up confirmation emails | **UNKNOWN** | **UNKNOWN** |
| Bolt / Figma Make | `.bolt/`, `.figma/` folders, and `AGENTS.md` | Origin tooling | The project was scaffolded with Bolt (`bolt-vite-react-ts`). **`AGENTS.md` is a stale template**: it describes React 19, Tailwind 4 and Figma Make, but the app uses React 18 and Tailwind 3 | n/a |

Nothing transfers automatically with the GitHub repository. Supabase data, Auth users, storage files, Vercel and Supabase project ownership, and secrets all need separate, authorized transfers.

## 3. Repository map

```
src/
  main.tsx, App.tsx          entry point and route table (live)
  pages/*Page.tsx            LIVE pages (PascalCase)
  components/                LIVE shared UI; admin/ and pandit/ dashboards
  lib/                       LIVE data access, auth, router, payments, notifications
  types/index.ts             LIVE types
  content/local-cities.json  city landing-page copy
  pages/{admin,auth,booking,catalogue,customer,pandit,pandit-map,pandits,planning}.tsx,
  store.tsx, data.ts, shell.tsx, ui.tsx, routes.ts
                             LEGACY PROTOTYPE: not imported, not shipped
scripts/prerender-seo.mjs    post-build static pages, sitemap, robots
supabase/                    SQL, edge functions, handover docs (see DATABASE_HANDOVER)
tests/e2e/                   browser tests for the LEGACY prototype (their npm scripts don't exist)
public/                      static assets (19 files)
admin-check.txt, samagri-data-check.txt   old code-listing notes (no data)
```

**Edit only the live set.** The legacy files look like real pages but aren't used. They cause the only typecheck error (`pandit-map.tsx` → missing `leaflet`) and most lint warnings.

## 4. Frontend architecture

- **Stack:** React 18, TypeScript, Vite 7, Tailwind CSS 3, `lucide-react`, `@supabase/supabase-js` 2. No other runtime dependencies. There is no server of our own; the browser talks to Supabase directly.
- **Entry point:** `index.html` → `src/main.tsx` → `src/App.tsx`.
- **Providers:** Toast, Auth, Cart, Router, City.
- **Pages:** lazy-loaded except Home.
- **Router** (`src/lib/router.tsx`, custom). It is a hybrid:
  - Most screens use **hash routes** (`/#/booking`, `/#/dashboard/...`).
  - **Crawlable pages** use real paths with a trailing slash: `/pujas/:slug/`, `/pandit-in/:city/`, `/guides/`. These are pre-rendered to static HTML at build time.
  - `vercel.json` rewrites every non-asset path to `index.html`.
- **Data access:** `src/lib/*.ts`. Each file wraps Supabase queries and RPCs:
  - `data.ts`: catalogue, bookings, orders;
  - `bookingRequests.ts`: booking status changes and realtime;
  - `marketplace.ts`: quote, cities, packages;
  - `panditManagement.ts`: profile, schedule, photos;
  - `admin.ts`: admin operations;
  - `notifications.ts`;
  - `payments.ts`: Razorpay checkout;
  - `guides.ts`.
- **Client state:**
  - cart and saved pandits in `localStorage`;
  - chosen city in `localStorage`;
  - Supabase session in `localStorage`.

## 5. Routes and roles

| Route | Page | Access |
|---|---|---|
| `/` | Home | Public |
| `/explore` | Explore pujas | Public |
| `/pujas/:slug` | Puja detail and packages | Public (crawlable) |
| `/pandits`, `/pandits/:id` | Find a pandit, pandit detail | Public |
| `/pandit-in/:slug` | City landing page | Public (crawlable) |
| `/guides` | Guides | Public (crawlable) |
| `/samagri`, `/samagri/:slug` | Samagri store, product | Public |
| `/cart` | Cart and checkout | Checkout requires sign-in |
| `/booking` | Booking wizard | Submitting requires sign-in |
| `/auth` | Sign up / sign in | Public |
| `/ai-assistant` | Demo assistant | Public |
| `/dashboard[/:tab]` | Customer dashboard: overview, bookings, orders, notifications, saved, profile | `customer` |
| `/pandit-dashboard[/:tab]` | Pandit dashboard: overview, bookings, profile, services, availability, notifications, account | `pandit` |
| `/admin[/:tab]` | Admin dashboard: overview, bookings, samagri orders, catalogue and pricing, pandit applications, users, notifications, settings | `admin` |
| anything else | 404 page | Public |

**Where access is enforced:**
- The browser route guards (`RequireRole`) are only for user experience.
- **Access is enforced by RLS and triggers in the database.**
- Roles are stored in `profiles.role`:
  - sign-up can create only `customer` or `pandit`;
  - `admin` is set by hand with `supabase/manual/phase1_auth_admin_setup.sql`;
  - users cannot change their own role.

## 6. Functionality by role

**Customer:**
- browse pujas, pandits, cities and guides;
- book (choose a package, pandit or "Match me", date, slot, language, address); the price is computed by the server; pay later;
- see bookings with a live status;
- cancel, with a refund estimate;
- see the cancellation reason and refund status;
- Samagri cart and checkout (cash or UPI on delivery) and order history;
- notifications;
- saved pandits (this device only);
- profile and city.

**Pandit:**
- application profile with photo, submitted for verification;
- services and packages, service cities, weekly hours, blocked dates;
- booking requests: accept, decline (reason required), cancel, complete;
- notifications.

**Admin:**
- overview analytics;
- bookings: filter, search, assign or replace the pandit, confirm on the pandit's behalf, complete, cancel with a reason, record a manual refund;
- Samagri orders: status changes;
- catalogue: pujas, packages, categories, cities, Samagri products;
- pricing settings and cancellation rules;
- pandit applications: verify or reject;
- users;
- notifications (own inbox);
- settings, including the online-payment switch.

## 7. Booking lifecycle and business logic

```
customer submits ──► pending ──► confirmed ──► completed
                       │            │
                       ├► rejected  └► cancelled (customer / pandit / admin)
                       └► cancelled
```

**At insert** (`pn_bookings_prepare_insert`, server side):
- Validates: verified pandit (or none for "Match me"), city served, language, weekly hours, blocked dates, slot conflicts, the date window, and whether pay later is allowed.
- **Sets all money fields:** dakshina, samagri, platform fee, tax, total, advance.
- The browser's values are ignored.

**Updates** (`pn_bookings_guard_update`) control who may change what:
- **Pandits** accept or decline (with a reason), cancel, and complete. They can't accept a past date or an unpaid online booking.
- **Customers** cancel their own booking.
- **Admins** can do anything.
- **On cancellation** the guard records `cancelled_by` and `cancelled_at`, and computes the refund % and amount from `cancellation_rules` (customer cancellations only).
- **Refund status:** `not_applicable` if nothing was paid; otherwise `pending_review`.

**Notifications** are created by triggers (DATABASE_HANDOVER §4.3):
- new request → pandit; assignment → pandit;
- status changes → customer and pandit, worded by actor (customer, pandit or "PujaNow");
- admin alerts.

**"Match me"** creates the booking with no pandit. Admins see it in "Needs attention" and assign a pandit.

**Booking reference:** generated in the browser, unique in the database.

## 8. Puja catalogue and pricing

- **Catalogue tables:**
  - `categories`, `pujas` (28 rows, 12 active on 2 Dec);
  - `puja_packages` (basic, standard and premium tiers, with dakshina and samagri charge);
  - `puja_pandits` (which pandit offers which puja);
  - `cities` (24).
- **Pricing:**
  - `pricing_settings` (one row): platform fee flat and %, tax %, advance %, `online_payments_enabled`, `allow_pay_later`;
  - quote via RPC `pujanow_quote`;
  - **the final price is set by the insert trigger.**
- **Cancellation:** `cancellation_rules` (5 stages, refund % per stage).
- **Guide content** (significance, ritual steps, FAQs, samagri checklist links) needs the **unapplied** Guides migration.

## 9. Samagri marketplace and orders

- **Tables:** `samagri_categories`, `samagri_products` (12), `samagri_orders`, `samagri_order_items`.
- The cart is held in the browser.
- **Checkout** calls RPC `pujanow_create_samagri_order`, which re-prices server-side and reserves stock. Step 2 closes direct inserts (owner-reported).
- **Payment:** cash or UPI on delivery only.
- **Order statuses:** pending, paid, shipped, delivered, cancelled. Admins change them; customers get notifications (step 1).

## 10. Notifications and realtime

- **Storage:** table `notifications`, written by **database triggers**. The only notification the browser inserts itself is the admin's refund notice (`src/lib/admin.ts:573`).
- **Live updates:** the frontend subscribes with Supabase Realtime (`bookings`, `notifications`), and also refreshes when the window regains focus.
- **No email, SMS or WhatsApp messages.** Only Supabase Auth emails exist.

## 11. Payments and Razorpay (deferred)

- **Flow:**
  1. The browser calls the edge function `create-payment-order`. It reads the amount due from the database, creates a Razorpay order, and returns the order and the public key ID.
  2. Razorpay Checkout runs in the browser.
  3. `verify-payment` checks the HMAC signature and calls `pujanow_record_payment` (service role).
  4. `razorpay-webhook` handles captured and failed payments independently (HMAC-verified).
- **Status:**
  - functions **not deployed** (404, 8 Dec);
  - `online_payments_enabled = false`;
  - `payments` had 0 rows on 2 Dec.
- **Refunds** are done manually in the Razorpay dashboard and recorded by an admin.
- Enabling payments: ENVIRONMENT_SETUP §3.

## 12. Edge Functions and server-side functions

| Name | Kind | Status |
|---|---|---|
| `create-payment-order`, `verify-payment`, `razorpay-webhook` (+ `_shared/common.ts`) | Deno edge functions | Source in repository; **not deployed** |
| `pujanow_quote`, `pujanow_pandit_busy_slots`, `pujanow_pandit_blocked_dates`, `pujanow_create_samagri_order` | Postgres RPCs | Live |
| `pujanow_pandits_available_on` | Postgres RPC | **Missing** (Guides); the frontend falls back |
| `pujanow_record_payment`, `pujanow_record_payment_failure` | Postgres, service role only | Live |
| Trigger functions (pricing, guards, notifications, profile creation, Samagri) | Postgres | Live; see DATABASE_HANDOVER §4.3 |

## 13. Authentication and authorization

- **Sign-up and sign-in:** Supabase Auth with email and password. Email confirmation links use the **PKCE** flow and redirect to `<origin>/` (`src/lib/supabase.ts`). Sessions are kept in `localStorage`.
- **Profile creation:** a profile row is created by trigger `pn_on_auth_user_created` on `auth.users`.
- **Authorization:**
  - RLS is enabled on all 21 tables;
  - admin checks go through `pujanow_is_admin()`;
  - the column-level update grant on `profiles` excludes `role`.
- **Not implemented:** **password reset**, social login (UNKNOWN whether enabled in the dashboard; no UI for it), CAPTCHA, rate limiting of booking requests.

## 14. Tests

| Test | Where | Status |
|---|---|---|
| `npm run typecheck` | repository | 1 error, legacy file only |
| `npm run lint` | repository | 0 errors, 26 warnings |
| `npm run build` | repository | Pass |
| `tests/e2e/*.mjs` | repository | **Not usable**: written for the legacy prototype; the `npm test` scripts they mention don't exist |
| Database suites: 12 suites, **576 checks, 575 pass**; the one failure is a line-ending-only comparison. They cover marketplace rules, rollback, preflight, Samagri, Guides, RLS, notifications, wording fix | **Outside the repository**, in a temporary working folder of the AI assistant (PGlite, in-memory Postgres 16.4) | **At risk of loss.** Recommendation: copy them into the repository (for example `tests/db/`) after approval |
| Signed-in end-to-end tests on live or staging | none | **Not done.** No staging project, no test accounts |

## 15. Build and deployment

- **Build:** `npm run build` runs Vite into `dist/`, then `scripts/prerender-seo.mjs`. The prerender step reads the active pujas from Supabase with the publishable key; if that fails it skips them with a warning.
- **Hosting:** Vercel, configured by `vercel.json`: no clean URLs, trailing slash, SPA rewrite. Build settings in Vercel (command, output, Node version) are **UNKNOWN**; the README instructs `npm run build` and `dist`.
- **Environment:** three `VITE_*` variables (ENVIRONMENT_SETUP §2). They are baked in at build time.
- **Deploy trigger:** **UNKNOWN**. Either Git auto-deploy from `main`, or manual `vercel` CLI deploys (`.env.local` shows the Vercel CLI was used on this machine).
- **Database changes are never part of deployment.** They are applied by hand in the Supabase SQL Editor.

## 16. Demo, mock, hardcoded and disconnected features

| Item | Where | Effect |
|---|---|---|
| 6 seeded demo pandits with invented ratings and booking counts, no login | Live DB (seed migration) | Bookable; can never accept |
| "10,000+ rituals performed" | `src/pages/HomePage.tsx` (~line 145) | Unsupported claim |
| Sample testimonials (labelled "Sample") | `HomePage.tsx` (~446–474) | Invented people |
| FAQ: payment "not processed by this demo experience" | `HomePage.tsx` (~503) | Outdated text |
| AI assistant | `AIAssistantPage.tsx` | Canned answers, labelled "Demo" |
| Footer contact: `care@pujanow.in`, phone, Bengaluru address | `src/components/Footer.tsx` | Domain doesn't exist; details unverified |
| Privacy and Terms links; social icons | `Footer.tsx` | Dead links |
| "Refund Policy" link | `Footer.tsx` | Opens `/guides` |
| Saved pandits | `src/lib/hooks.ts` | Browser only |
| `createReview` | `src/lib/data.ts` | Never called (no review UI) |
| `pujanow_pandits_available_on` call | frontend | RPC missing on live; fallback used |
| Legacy prototype and its e2e tests | `src/pages/<lowercase>.tsx`, `src/store.tsx`, `src/data.ts`, `tests/e2e` | Not shipped; misleading |
| `example.com` addresses | legacy `src/data.ts`, `src/store.tsx`, tests | Fake sample data only |

## 17. Known issues and risks

**The full list is in [PROJECT_STATUS.md](PROJECT_STATUS.md) §3.** The most important:
1. Demo pandits are still public and bookable.
2. The Pune booking's current state is UNKNOWN (recheck).
3. Samagri step 2 and notifications step 2 are owner-reported only.
4. Razorpay is deferred.
5. No legal pages.
6. No password reset.
7. The database tests live outside the repository.

## 18. Dangerous operations: do not do these

- **`supabase db push` / `supabase migration up` against the live project.** The migration history is empty, so every file would run, including superseded and DO NOT RUN files.
- **Running `supabase/migrations/20261118120000_marketplace_core.sql`, `20261120120000_guides_samagri_discovery.sql` or `20261202140000_notifications.sql` on live.**
- **Running `pujanow_complete_schema.sql` on any project with data.** It is destructive.
- **Deleting a user in Supabase Auth without a backup.** It cascades to their profile and **all their bookings**.
- **Deleting the Supabase project** before the backup is restored successfully into a test project ([SHUTDOWN_CHECKLIST.md](SHUTDOWN_CHECKLIST.md)).
- **Committing** `.env`, `.env.local`, `.vercel/`, `supabase/.temp/`, or any data dump.

## 19. Information still missing (to collect from the owner)

- Supabase: organization and owner, plan, region, platform backups, Auth settings, SMTP, storage object count.
- Vercel: account or team, project name, Git integration, environment-variable scopes, domains.
- Razorpay: whether an account exists; KYC; keys; webhook.
- GitHub: who administers `Manya1201s/PujaNow`; the role of `ESTROCtech/astropandit`.
- The current state of the Pune booking; the evidence outputs for Samagri step 2 and notifications step 2.
- Data-retention decision for customer personal data.
