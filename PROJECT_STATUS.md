# PujaNow: Project Status

**As of:** 8 December 2026 · **Repository:** `main` @ `6d6e6a7` · **Live site:** https://puja-now.vercel.app · **Database:** Supabase `ezadlkpczmbtqjbrjxyc`

Related: [TRANSFER_HANDOVER.md](TRANSFER_HANDOVER.md) · [supabase/manual/DATABASE_HANDOVER.md](supabase/manual/DATABASE_HANDOVER.md) · [PRODUCTION_READINESS_AUDIT.md](PRODUCTION_READINESS_AUDIT.md) (detailed audit; parts are now outdated, see section 4)

---

## 1. How to read the matrix

| Label | Meaning |
|---|---|
| **VERIFIED** | Proven by evidence: code read, live schema snapshot (2 Dec), read-only live probe or verification output (8 Dec), or a passing test |
| **PARTIAL** | Works in part, or parts are missing, unproven, or depend on an unapplied step |
| **NOT IMPLEMENTED** | No working implementation |
| **UNKNOWN** | Not checked, or not checkable without access or credentials |

**Columns:**
- **Implementation:** the code in this repository.
- **Database status:** the live objects.
- **Tested status:** automated or manual proof.
- **Production status:** the live site with live data.

**Test sources:**
- local database suites (PGlite, 576 checks, 575 passing; they live **outside** the repository, see TRANSFER_HANDOVER §14);
- anonymous UI smoke test of public pages (2 Dec).

There is **no** automated test of the real app's signed-in flows. `tests/e2e` targets an old prototype.

## 2. Feature matrix

| Feature | Implementation | Database status | Tested status | Production status | Remaining work |
|---|---|---|---|---|---|
| Customer sign-up / login | **VERIFIED**: email and password, PKCE email confirmation, role picked at sign-up (`src/lib/auth.tsx`, `AuthPage.tsx`) | **VERIFIED**: `pn_on_auth_user_created` creates the profile; role limited to customer or pandit | **PARTIAL**: no automated test; at least one real customer account signed up and booked (Nov) | **PARTIAL**: works for existing users; Auth settings (SMTP, redirect URLs, confirmation) **UNKNOWN** | **Password reset (NOT IMPLEMENTED)**; custom SMTP; record the Auth settings |
| Pandit sign-up / login and onboarding | **VERIFIED**: profile editor, photo upload, services, cities, weekly hours, blocked dates, submit for review | **VERIFIED**: `pandits` guard, availability tables, `pandit-photos` bucket and policies | **PARTIAL**: local RLS suite; 1 real pandit verified on live | **PARTIAL**: only **1 real pandit** in production | Onboard real pandits; password reset |
| Admin dashboard | **VERIFIED**: bookings, Samagri orders, catalogue and pricing, pandit applications, users, notifications, settings, analytics | **VERIFIED**: `pujanow_is_admin()` policies | **PARTIAL**: owner uses it; cancel path checked in code and local tests | **PARTIAL**: admin created by hand (SQL); "Needs attention" doesn't flag overdue pending bookings | Overdue-pending filter; document admin accounts privately |
| Booking requests | **VERIFIED**: wizard, server quote, slots, "Match me" (no pandit chosen; admin assigns) | **VERIFIED**: `pn_bookings_prepare_insert` sets price and enforces rules | **PARTIAL**: local 80/80; real bookings exist on live | **PARTIAL**: **6 demo pandits are bookable** and can never accept | Unpublish demo pandits; end-to-end test |
| Booking acceptance / decline / cancellation / completion | **VERIFIED**: pandit, customer and admin actions; refund estimate | **VERIFIED**: `pn_bookings_guard_update`; refund rules in `cancellation_rules` | **PARTIAL**: local suites; live history has completed and cancelled bookings | **PARTIAL**: Pune booking state **UNKNOWN** (recheck) | Resolve and recheck the Pune booking |
| Notifications (in-app) and realtime | **VERIFIED**: bell, list, mark read, live subscription (`src/lib/notifications.ts`) | **VERIFIED**: step 1 (triggers, wording, realtime) per 8 Dec verify output; step 2 **owner-reported** | **PARTIAL**: local 55/55 and 62/62; live check is read-only | **PARTIAL**: in-app only | Email, SMS or WhatsApp (**NOT IMPLEMENTED**); store the verify output as evidence |
| Puja discovery (explore, detail, city pages, guides) | **VERIFIED**: pages plus SEO prerender | **PARTIAL**: Guides migration **not applied** (`pujanow_pandits_available_on` missing; detail pages fall back to basic content) | **VERIFIED**: UI smoke of public pages (2 Dec) | **PARTIAL**: 12 active pujas; basic guide content | Retire the marketplace rollback window, then apply `20261202130000_puja_guides.sql` |
| Pricing (packages, platform fee, tax, advance) | **VERIFIED**: `pujanow_quote`; the browser never sets prices | **VERIFIED**: `pricing_settings`, `puja_packages`, insert trigger | **PARTIAL**: local suites | **PARTIAL**: pay-later only (online payments off) | Owner pricing review |
| Samagri cart and orders | **VERIFIED**: cart (browser storage), checkout via `pujanow_create_samagri_order` | **VERIFIED** step 1 (RPC, stock); step 2 **owner-reported** | **PARTIAL**: local 57/57 | **PARTIAL**: cash or UPI on delivery only; no live order observed since step 1 (**UNKNOWN**) | Capture step 2 evidence; online payment (deferred) |
| Reviews and ratings | **NOT IMPLEMENTED**: no review form (`createReview` unused) | **PARTIAL**: table and RLS exist; reviews guard **UNKNOWN**; ratings are static columns | **UNKNOWN** | **NOT IMPLEMENTED**: 0 reviews; displayed ratings on demo pandits are **invented** | Form, moderation, server-computed ratings; reset seeded values |
| Saved pandits | **PARTIAL**: browser `localStorage` only (`src/lib/hooks.ts`) | **NOT IMPLEMENTED** | **UNKNOWN** | **PARTIAL**: lost across devices | Server-side table (optional) |
| AI assistant | **NOT IMPLEMENTED**: keyword-matched canned answers, labelled "Demo" (`AIAssistantPage.tsx`) | **NOT IMPLEMENTED** | **UNKNOWN** | **NOT IMPLEMENTED** (demo page is public) | Real model behind an edge function, or remove the page |
| Payments (Razorpay) | **PARTIAL**: three edge functions and the checkout client are complete | **VERIFIED**: `payments` table; recording functions are server-only | **UNKNOWN**: never run end-to-end with Razorpay | **NOT IMPLEMENTED**: functions not deployed (404), `online_payments_enabled = false`. **Deferred by the owner** | KYC, secrets, deploy, webhook, enable |
| Refunds | **PARTIAL**: amount computed by the database; admin records a refund done manually in Razorpay | **VERIFIED**: refund columns and rules | **PARTIAL**: local suites | **PARTIAL**: no payments taken, so no refunds have been due | Refund API (optional) |
| Pandit payouts | **NOT IMPLEMENTED** | **NOT IMPLEMENTED** | n/a | **NOT IMPLEMENTED** | Business decision |
| Analytics | **PARTIAL**: admin tab computes booking counts, money collected, refunds, monthly completed value, cities, popular pujas from booking rows in the browser (`components/admin/Analytics.tsx`) | **VERIFIED**: reads `bookings`, `pandits` | **UNKNOWN** | **PARTIAL**; no web or product analytics, no error monitoring | Monitoring and analytics tooling |
| Reports (exports) | **NOT IMPLEMENTED**: no export or report feature found | **NOT IMPLEMENTED** | n/a | **NOT IMPLEMENTED** | CSV exports if needed (BACKUP_RESTORE_GUIDE §3.6 has manual queries) |
| Legal and contact pages | **NOT IMPLEMENTED**: Privacy and Terms links are dead; "Refund Policy" opens `/guides` | n/a | **VERIFIED** (smoke test found them) | **NOT IMPLEMENTED**; contact email uses the non-existent domain `pujanow.in` | Write the pages; real contact details |

## 3. Known issues (carried into the handover)

1. **Six demo pandits are public and bookable** (seed rows, no login, invented ratings):
   - Pt. Ramesh Shastri (Varanasi) `a0000001-…-000000000001`
   - Pt. Suresh Dikshit (Pune) `a0000002-…-000000000002`
   - Pt. Anand Joshi (Ahmedabad) `a0000003-…-000000000003`
   - Pt. Krishna Iyer (Chennai) `a0000004-…-000000000004`
   - Pt. Arjun Pandey (Patna) `a0000005-…-000000000005`
   - Pt. Devraj Acharya (Kolkata) `a0000006-…-000000000006`

   They have **not** been unpublished. Analysis: `supabase/manual/fake_pandits_safety_audit.md`, `supabase/manual/demo_vs_live_audit.md`.
2. **Pune booking for Pt. Suresh Dikshit** (Rudrabhishek, 3 Dec 2026, ₹0 paid):
   - last **verified as `pending`** in the database;
   - the owner reports it was subsequently actioned in the admin UI;
   - **its current database state is UNKNOWN and must be rechecked** with the read-only query in `fake_pandits_safety_audit.md` §11.8.
   - Unpublishing the demo pandits waits on this recheck.
3. **Samagri secure orders:** owner reports both steps applied and verified. Step 1 is independently confirmed (8 Dec probe). Step 2 evidence is not stored; see DATABASE_HANDOVER §3 B*.
4. **Notifications reconciliation:** owner reports steps 1 and 2 verified. Step 1 is independently confirmed (8 Dec verify output, exact function fingerprint). Step 2 evidence (`insert_policy_state`) is not stored.
5. **Razorpay is intentionally deferred.**
6. **Unsupported marketing content:** "10,000+ rituals performed" and sample testimonials on the home page; FAQ text calls the site a "demo experience".
7. **Password reset is missing.**
8. **The contact domain `pujanow.in` does not exist** (DNS check, 8 Dec); the phone number and address look like placeholders.
9. **`npm run typecheck` fails** on the unused legacy file `src/pages/pandit-map.tsx`.

## 4. What changed since `PRODUCTION_READINESS_AUDIT.md` (8 Dec)

- **Blockers H5 and H6 are resolved:**
  - H5: pandits not told of new requests;
  - H6: admin actions misattributed.
  - Cause: notifications step 1 is verified on live.
- `booking_cancel_wording_fix.sql` is **superseded**; it is not needed.
- Samagri step 2 and notifications step 2: **owner-reported** as applied (the audit listed them as unknown).
- The audit's other blockers (H1–H4, H7–H11) are unchanged.

## 5. Single most useful next actions

1. **Read-only recheck:** run the Pune booking query (§11.8), plus fresh `inspect_live_schema_v2.sql` and `verify_notifications_live.sql`. Store the two schema outputs in `supabase/manual/`.
2. **Back up** before any shutdown ([SHUTDOWN_CHECKLIST.md](SHUTDOWN_CHECKLIST.md)).
3. If the project continues: unpublish the demo pandits (needs a separate, approved plan); legal pages; password reset.
