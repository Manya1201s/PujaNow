# PujaNow: seeded demo pandits — safety audit

Date: 7 Dec 2026. **Read-only investigation. Nothing was changed** in the database, source code, migrations, payments or deployment. The SQL in sections 7–9 is a proposal for approval; none of it has been run.

## Evidence used

| Source | Used for |
|---|---|
| Anonymous REST GETs on 7 Dec (public publishable key, read-only, the same data any visitor's browser loads) | Current public listing, cities, pujas, packages, weekly hours of the six pandits |
| `supabase/manual/live_schema_snapshot_2026-12-02.txt` (read-only `inspect_live_schema_v2.sql`, 2 Dec 18:41 UTC) | Live function, trigger, RLS and constraint definitions; row totals |
| Repository code and migrations | Where the records come from and how the app uses them |

Not verifiable with read-only public access (marked **UNVERIFIED** below): which existing bookings point to these pandits (`bookings` is not publicly readable), and the contents of `auth.users`.

---

## 1. The six pandits

| ID | Name | City (service city) | Status | Available | Rating | Reviews | Bookings | Login account (`profile_id`) |
|---|---|---|---|---|---|---|---|---|
| `a0000001-0000-0000-0000-000000000001` | Pt. Ramesh Shastri | Varanasi | verified | yes | 4.9 | 187 | 412 | **none** |
| `a0000002-0000-0000-0000-000000000002` | Pt. Suresh Dikshit | Pune | verified | yes | 4.8 | 142 | 310 | **none** |
| `a0000003-0000-0000-0000-000000000003` | Pt. Anand Joshi | Ahmedabad | verified | yes | 4.7 | 98 | 220 | **none** |
| `a0000004-0000-0000-0000-000000000004` | Pt. Krishna Iyer | Chennai | verified | yes | 5.0 | 210 | 530 | **none** |
| `a0000005-0000-0000-0000-000000000005` | Pt. Arjun Pandey | Patna | verified | yes | 4.6 | 67 | 145 | **none** |
| `a0000006-0000-0000-0000-000000000006` | Pt. Devraj Acharya | Kolkata | verified | yes | 4.9 | 245 | 680 | **none** |

- All six: `reviewed_at` NULL, `submitted_at` NULL, `created_at` 2026-11-13 13:18:22 UTC. They never went through the admin review flow.
- **Origin:** `supabase/migrations/20261112120349_seed_pujanow_catalog.sql`.
  - Lines 176–232: the `INSERT INTO public.pandits` rows, under the heading "PANDITS (demo entries, profile_id = NULL)".
  - Lines 239+: their `puja_pandits` links.
  - The marketplace migration (`20261118120000_marketplace_core.sql`) then gave each a service city from its `location` text.
- **Live totals:** `pandits` has 7 rows. The seventh is the only real pandit: it has a login account, serves Noida only, and has 0 reviews. **`reviews` has 0 rows.**
- **Publicly visible:** yes. The anonymous listing returns all six today.

**Tables and columns involved:**
- `pandits`: `id`, `profile_id`, `display_name`, `verification_status`, `is_available`, `rating`, `total_reviews`, `total_bookings`, `rejection_reason`, `reviewed_at`.
- Related tables: `puja_pandits`, `pandit_service_cities`, `pandit_weekly_availability`, `pandit_blocked_dates`, `bookings.pandit_id` / `bookings.pandit_name`, `reviews`, `pandit_verification_events`.

## 2. How the app shows them

| Where | Code | Filter |
|---|---|---|
| Find a Pandit, homepage, puja pages | `fetchPandits` (`src/lib/data.ts:64`) | `verification_status = 'verified'` only (not `is_available`) |
| Pandit profile page | `fetchPanditById` (`src/lib/data.ts:102`) via `src/pages/PanditDetailPage.tsx` | RLS only |
| Booking flow, puja detail | `fetchPanditsForPuja` (`src/lib/data.ts:112`), `src/pages/BookingPage.tsx`, `src/pages/PujaDetailPage.tsx` | RLS, plus city and availability checks in `src/lib/marketplace.ts:186` (`verified && is_available`) |
| City availability, city landing pages | `src/lib/city.tsx`, `fetchLocalCityData` (`src/lib/guides.ts:93`) | `pandit_service_cities` plus verified |
| Cards | `src/components/cards.tsx:130–149` | Shows rating and count when `total_reviews > 0`, and Available / Unavailable |
| Database visibility | RLS policy `pn_pandits_select`: `verification_status = 'verified' OR profile_id = auth.uid() OR pujanow_is_admin()` | Anyone, including anonymous visitors, sees verified pandits |

The SEO prerender (`scripts/prerender-seo.mjs`) only fetches pujas, so no pandit data is baked into static pages.

## 3. Booking impact

**Can customers book them? Yes.** The live insert trigger `pujanow_bookings_prepare_insert` accepts a chosen pandit when all of these hold:
- verified;
- `is_available`;
- offers the puja;
- serves the city;
- speaks the chosen language;
- not blocked that day;
- inside their weekly hours, if any are published.

All six pass. Each has a complete public booking path:

| Pandit | City | Bookable pujas (active, with an active package) | Weekly hours published |
|---|---|---|---|
| a0000001 | Varanasi | lakshmi-puja, ganesh-puja, satyanarayan-katha, griha-pravesh-puja, diwali-lakshmi-puja | none, so **any time** is accepted |
| a0000002 | Pune | rudrabhishek, navagraha-shanti-puja, sundarkand-path, maha-mrityunjaya-jaap | none |
| a0000003 | Ahmedabad | lakshmi-puja, navagraha-shanti-puja, griha-pravesh-puja, vastu-shanti-puja | none |
| a0000004 | Chennai | rudrabhishek, sundarkand-path, maha-mrityunjaya-jaap, durga-puja, saraswati-puja | none |
| a0000005 | Patna | lakshmi-puja, ganesh-puja, satyanarayan-katha, diwali-lakshmi-puja | none |
| a0000006 | Kolkata | vastu-shanti-puja, durga-puja, saraswati-puja, diwali-lakshmi-puja | none |

**Booking requests are created successfully.** The insert has nothing to fail on. In these six cities they are the **only** pandits, so even a "match me" booking (no pandit chosen) passes the trigger's "a suitable verified pandit serves this city" check because of them. When the admin then looks for a pandit to assign, the only candidates (`fetchReplacementCandidates`, `src/lib/admin.ts:410`) are the same demo pandits.

**Nobody can accept or decline.** Every pandit action is gated by `pujanow_is_pandit_owner(pandit_id)`, which is `profile_id = auth.uid()`. With `profile_id` NULL this is false for every user, so:
- the Pandit dashboard finds no profile (`fetchPanditForProfile` matches on `profile_id`);
- the booking guard refuses any pandit-side status change.

Only an admin can confirm or cancel such a booking, and confirming on the pandit's behalf would promise a ceremony that nobody will perform.

**Supabase Auth account: none linked.** These rows have no `profile_id`, and that is the only link between a pandit and a login. Whether some unrelated Auth user exists with a similar name is **UNVERIFIED** (`auth.users` isn't readable read-only), but it wouldn't matter: without `profile_id` it can't act as these pandits.

**Notifications reach nobody, and nothing alerts an admin.**

| Event | What happens today |
|---|---|
| Customer books a demo pandit directly | No pandit notification is possible: `notifications.user_id` must reference a profile, and these pandits have none. The pending notification trigger also skips a NULL profile. **No admin notification:** `pn_bookings_notify_admins` only covers "no pandit chosen", "pandit declined" and "pandit cancelled". |
| Admin dashboard | The Bookings tab badge counts only pending bookings *without* a pandit, declined bookings and refund reviews (`src/pages/AdminDashboardPage.tsx:137–142`). A pending booking with a demo pandit is **not** flagged. |
| Customer | Sees "Waiting for Pt. … to accept. You'll be notified here." (`CustomerDashboardPage.tsx:662–664`), indefinitely. |
| Status changes by an admin | Only the customer is notified (`pujanow_bookings_after_status_change` skips the pandit when no profile). |

Notifications can't be stored for these pandits at all: `notifications.user_id` references `profiles(id)`.

**Existing bookings linked to them (step 1 result, run by the owner on 7 Dec):** four bookings, which match the 2 Dec snapshot totals exactly. **Every booking on live belongs to a demo pandit.**

| Pandit | Status | Date reported |
|---|---|---|
| Pt. Arjun Pandey (`a0000005…`) | cancelled | 23 Nov 2026 |
| Pt. Devraj Acharya (`a0000006…`) | completed | 22 Nov 2026 |
| Pt. Ramesh Shastri (`a0000001…`) | cancelled | 22 Nov 2026 |
| Pt. Suresh Dikshit (`a0000002…`) | **pending, scheduled 3 Dec 2026: overdue** | 3 Dec 2026 |

See section 11 for the pending one.

## 4. Ratings, reviews and homepage content

| Item | Source | Real or invented |
|---|---|---|
| `rating`, `total_reviews`, `total_bookings` for the six | Literal values in the seed migration (`20261112120349_seed_pujanow_catalog.sql:185–230`) | **Invented.** `reviews` has 0 rows, and they have no bookings to count. |
| How these columns change | Nothing derives them from `reviews` or `bookings`. No live function updates them; the pandit guard only stops pandits editing them, and sets them to 0 for self-registered pandits. | Static numbers. |
| Homepage "Average rating of pandits listed on PujaNow" | `src/pages/HomePage.tsx:43–44, 318–323`: average of verified pandits with `total_reviews > 0`, i.e. only the six (≈ 4.8 / 5) | **Derived entirely from invented values.** |
| Homepage hero card "Verified & reviewed" with 4 pandit photos | `HomePage.tsx:125–136` (first 4 verified pandits, ordered by rating) | Shows the demo pandits; the "reviewed" claim is not backed by any review. |
| Homepage strip "10,000+ rituals performed" | `HomePage.tsx:145` (hard-coded) | **Invented** (live has 4 bookings). |
| Homepage testimonials (Ananya Sharma, Rohit Verma, Priya Iyer, with star ratings) | `HomePage.tsx:446–474` (hard-coded; labelled "Sample testimonials", "Sample content shown for demonstration") | **Invented.** Labelled, but still presented as quotes with ratings. |
| Pandit profile page rating and review count | `PanditDetailPage.tsx:55, 119, 139, 286–288` (stored columns); review list from `fetchReviewsForPandit` | Rating and count invented; the review list is real (empty). |

---

## 5. Options compared

| | A. Hide (set `verification_status` to `rejected` with a reason) | B. Mark unavailable (`is_available = false`) | C. Delete the rows |
|---|---|---|---|
| Removed from public search, profiles, puja pages, city pages | **Yes.** RLS `pn_pandits_select` stops returning them to customers and visitors; their `puja_pandits` / `pandit_service_cities` rows are hidden too (those policies require a verified pandit) | **No.** `fetchPandits` filters only on verified, so they stay listed with an "Unavailable" label and their invented ratings | Yes |
| New bookings blocked | **Yes.** The trigger requires verified; "match me" in those cities is also refused ("No verified pandit offers … in … yet") | **Yes.** The trigger refuses unavailable pandits, and "match me" requires `is_available` | Yes |
| Homepage average rating | Disappears (no verified pandit has reviews, so the card hides itself) | **Stays at ≈ 4.8** | Disappears |
| Records and booking history | **Kept.** Bookings keep `pandit_id` and `pandit_name`; admins still see the pandits under Pandit Applications → Rejected | Kept | **Lost.** Deleting cascades to `puja_pandits`, `pandit_service_cities`, `pandit_weekly_availability`, `pandit_blocked_dates`, `pandit_verification_events`, `reviews`, and sets `bookings.pandit_id` to NULL |
| Side effects | `pn_pandits_guard` sets `reviewed_at = now()` and requires a reason. `pn_pandits_after_status_change` adds one `pandit_verification_events` row per pandit (audit trail, `actor_id` NULL) and sends no notification (no profile) | `updated_at` changes | Irreversible without a backup |
| Reversible | Yes (section 9) | Yes | No |

**Recommendation: A + B together, in one transaction.**
- **A** removes them from every public surface and from booking.
- **B** is a second lock: if someone later re-verifies a row by mistake, it still can't be booked until it is explicitly made available again.

Nothing is deleted, and booking history and all links are kept.

**Why `rejected` rather than `pending`:** `pending` would put all six into the admin review queue as "awaiting review", where they could be approved by mistake. `rejected`, with a clear reason, records why they are hidden.

**Not recommended now:** changing their `rating` / `total_reviews` / `total_bookings`. Once hidden, those values aren't shown anywhere public, and leaving them untouched preserves the records exactly. Fix the rating source separately (section 8).

---

## 6. What A + B changes, and what it doesn't

**Changes:**
- **On the six `pandits` rows:** `verification_status` → `rejected`, `rejection_reason` → the note below, `is_available` → false. The triggers also set `reviewed_at` and `updated_at`.
- **Audit trail:** six new `pandit_verification_events` rows.

**Unchanged:**
- all other columns of these rows, including the invented rating values;
- `puja_pandits`, `pandit_service_cities`, bookings, notifications, reviews, payments;
- the real pandit.

**Visible effect:**
- Varanasi, Pune, Ahmedabad, Chennai, Patna and Kolkata will show "No verified pandits in … yet".
- Find a Pandit will list only the real pandit.
- The homepage average-rating card will disappear.

## 7. Implementation plan (for approval; nothing run yet)

Run each step in the Supabase SQL Editor as **postgres**, only after you approve.

**Step 1: read-only check of existing bookings.** Send me the result.

```sql
begin transaction read only;
select b.booking_ref, b.status, b.scheduled_date, b.city, b.pandit_name, b.payment_status,
       coalesce(b.amount_paid, 0) as amount_paid, b.created_at
  from public.bookings b
 where b.pandit_id in ('a0000001-0000-0000-0000-000000000001','a0000002-0000-0000-0000-000000000002',
                       'a0000003-0000-0000-0000-000000000003','a0000004-0000-0000-0000-000000000004',
                       'a0000005-0000-0000-0000-000000000005','a0000006-0000-0000-0000-000000000006')
 order by b.created_at;
rollback;
```

This returns booking reference, status, date, city and amounts only (no names, phones or addresses beyond the stored pandit name).

**Step 2: hide the six (A + B).** One transaction, guarded, nothing deleted.

```sql
begin;

do $$
begin
  -- Exactly the six seed rows, still verified and without a login account; otherwise stop.
  if (select count(*) from public.pandits
       where id in ('a0000001-0000-0000-0000-000000000001','a0000002-0000-0000-0000-000000000002',
                    'a0000003-0000-0000-0000-000000000003','a0000004-0000-0000-0000-000000000004',
                    'a0000005-0000-0000-0000-000000000005','a0000006-0000-0000-0000-000000000006')
         and profile_id is null and verification_status = 'verified') <> 6 then
    raise exception 'The six demo pandits are not in the expected state (verified, no login). Nothing was changed.';
  end if;
end $$;

update public.pandits
   set verification_status = 'rejected',
       rejection_reason    = 'Demo listing from seed data (not a real pandit; no login account). Hidden from customers on 2026-12-xx. Record kept for booking history.',
       is_available        = false
 where id in ('a0000001-0000-0000-0000-000000000001','a0000002-0000-0000-0000-000000000002',
              'a0000003-0000-0000-0000-000000000003','a0000004-0000-0000-0000-000000000004',
              'a0000005-0000-0000-0000-000000000005','a0000006-0000-0000-0000-000000000006')
   and profile_id is null
   and verification_status = 'verified';

commit;
```

Expected result: "UPDATE 6". (Put the real date in the reason.)

**Step 3: verify (read-only).**

```sql
begin transaction read only;
select id, display_name, verification_status, is_available, reviewed_at, left(rejection_reason, 40) as reason
  from public.pandits where profile_id is null order by id;                       -- expect 6 rows: rejected / false
select count(*) as publicly_verified from public.pandits where verification_status = 'verified';  -- expect 1
select count(*) as audit_rows from public.pandit_verification_events
 where pandit_id::text like 'a000000%' and to_status = 'rejected';                -- expect 6
rollback;
```

Then check the site as a logged-out visitor: Find a Pandit lists one pandit; `/#/pandits/a0000004-0000-0000-0000-000000000004` shows "not found"; the homepage average-rating card is gone.

**Step 4: resolve existing bookings from step 1,** in the admin dashboard, not SQL.
- **Pending or confirmed bookings on a demo pandit:** there is no real pandit in those cities, so use **Cancel booking** with a reason (e.g. "We could not confirm a pandit in your city"). The customer is notified by the existing trigger.
- **Any refund:** follows the existing refund workflow. Online payments are off on live, so none is expected.
- **Completed and cancelled bookings:** leave as they are (history).

## 8. Correcting misleading public information (separate, frontend-only changes; need approval)

1. **`src/pages/HomePage.tsx:145`:** remove "10,000+ rituals performed", or replace it with a true statement that isn't a number (e.g. "Pay after the puja").
2. **`HomePage.tsx:446–474`:** remove the sample testimonials, or show real published reviews (the same query `fetchLocalCityData` uses), and hide the section when there are none.
3. **`HomePage.tsx:134`:** change "Verified & reviewed" to "Verified" until real reviews exist.
4. **Ratings, later (database work):** derive `rating` and `total_reviews` from published `reviews` (trigger or view) rather than stored numbers, so the six invented values can't reappear on any re-verified profile. This is a migration and needs its own review.

The homepage average-rating card needs no code change; after step 2 it hides itself.

## 9. Rollback plan

Restores the six rows to their previous public state. Run as **postgres**, only if needed.

```sql
begin;

update public.pandits
   set verification_status = 'verified', is_available = true   -- guard clears rejection_reason, sets reviewed_at = now()
 where id in ('a0000001-0000-0000-0000-000000000001','a0000002-0000-0000-0000-000000000002',
              'a0000003-0000-0000-0000-000000000003','a0000004-0000-0000-0000-000000000004',
              'a0000005-0000-0000-0000-000000000005','a0000006-0000-0000-0000-000000000006')
   and profile_id is null and verification_status = 'rejected';

update public.pandits set reviewed_at = null                   -- original value was NULL
 where id in ('a0000001-0000-0000-0000-000000000001','a0000002-0000-0000-0000-000000000002',
              'a0000003-0000-0000-0000-000000000003','a0000004-0000-0000-0000-000000000004',
              'a0000005-0000-0000-0000-000000000005','a0000006-0000-0000-0000-000000000006');

commit;
```

**After rollback:**
- `verification_status`, `is_available`, `rejection_reason` (NULL) and `reviewed_at` (NULL) are back to their original values; the rating columns were never touched.
- `updated_at` is not restored: the `pn_set_updated_at` trigger sets it on every update.
- The audit rows in `pandit_verification_events` are kept (six from the change, six from the rollback); they record what happened and are not removed.
- Bookings cancelled in step 4 are not "un-cancelled" by this rollback.

---

## 10. Summary

- **Who:** six seeded demo pandits (`a0000001…`–`a0000006…`) from `20261112120349_seed_pujanow_catalog.sql`.
- **Exposure:** publicly listed as verified and available today, with invented ratings, review counts and booking counts. They are the only pandits in six cities.
- **Booking:** customers can book them, including through "match me", and the bookings are created. No one can accept or decline them (no login account), no pandit notification is possible, no admin notification fires, and the admin badge doesn't flag them.
- **Existing bookings linked to them:** four (all bookings on live). One is still pending and overdue, with Pt. Suresh Dikshit, scheduled 3 Dec (section 11).
- **Homepage:** an average rating built only from their invented values, a hard-coded "10,000+ rituals performed", and three sample testimonials.
- **Recommended:** hide (`rejected` with a reason) plus `is_available = false`, in one guarded transaction. Nothing deleted, fully reversible. Then resolve any open bookings in the admin dashboard, and correct the homepage text in a separate frontend change.
- **Awaiting your approval.** Nothing has been changed.

---

## 11. Pending booking resolution

The one open booking: **Pt. Suresh Dikshit** (`a0000002-0000-0000-0000-000000000002`, Pune), status `pending`, scheduled **3 Dec 2026**, now overdue (today is 7 Dec). Read-only investigation; nothing has been changed and no one has been contacted.

### 11.1 Booking reference and ID: not yet known

The step 1 summary did not include the `booking_ref` or `id`, and `bookings` is not readable with public access. I have **not** guessed them. Run this read-only query (role `postgres`) and share the output.

**11.1a. The booking.** No customer name, phone, email or address is returned.

```sql
begin transaction read only;
select b.id, b.booking_ref, b.status, b.puja_name, b.city, b.scheduled_date, b.scheduled_time,
       b.payment_plan, b.payment_method, b.payment_status, b.amount, b.amount_paid, b.refund_status,
       b.created_at, b.updated_at, b.responded_at, b.cancelled_at,
       b.customer_id,
       (select p.role from public.profiles p where p.id = b.customer_id)                 as customer_role,
       exists (select 1 from auth.users u where u.id = b.customer_id)                     as customer_has_login,
       (select p.role = 'admin' from public.profiles p where p.id = b.customer_id)        as booked_by_an_admin_account
  from public.bookings b
 where b.pandit_id = 'a0000002-0000-0000-0000-000000000002'
   and b.status = 'pending';
rollback;
```

**11.1b. Notifications that mention this booking.** Run as a separate query: the SQL Editor shows only the last result. It returns recipient role, type, title and time, not the message body.

```sql
begin transaction read only;
select pr.role as recipient_role, (n.user_id = b.customer_id) as to_customer,
       n.type, n.title, n.is_read, n.created_at
  from public.bookings b
  join public.notifications n
    on n.body like '%' || b.booking_ref || '%' or n.link like '%' || b.id::text || '%'
  left join public.profiles pr on pr.id = n.user_id
 where b.pandit_id = 'a0000002-0000-0000-0000-000000000002'
   and b.status = 'pending'
 order by n.created_at;
rollback;
```

Both queries are SELECT-only inside a read-only transaction that is rolled back.

### 11.2 Record structure and the customer relationship

- `bookings.customer_id` → `profiles.id` (FK, `ON DELETE CASCADE`), and `profiles.id` → `auth.users.id` (FK). **So the customer necessarily has a real login account**; 11.1a confirms it with `customer_has_login`.
- The booking also stores the contact details given at booking time: `customer_name`, `customer_phone`, `customer_email`, `address`, `city`, `pincode`.
- Pandit link: `pandit_id` = `a0000002…` (FK `ON DELETE SET NULL`) and `pandit_name` (a stored copy of the name).
- Money and status columns used below: `payment_plan`, `payment_status`, `amount`, `amount_paid`, `refund_status`, `refund_amount`, `cancellation_reason`, `cancelled_by`, `cancelled_at`.
- `payments` has **0 rows** on live (2 Dec snapshot), and online payments are switched off in `pricing_settings`. So **`amount_paid` should be 0** and no refund should be due. 11.1a confirms it.
- **Visibility:**
  - The customer sees the booking in their dashboard (RLS `pn_bookings_select`: own bookings), with the message "Waiting for Pt. Suresh Dikshit to accept. You'll be notified here." (`CustomerDashboardPage.tsx:662–664`).
  - Admins see it in Admin → Bookings.
  - No pandit can see it, because no login is linked to `a0000002…`.

### 11.3 Was anyone notified when it was created?

| Recipient | At creation | Evidence |
|---|---|---|
| Customer | **No notification exists for booking creation** on live: no insert trigger notifies the customer. The booking simply appears in their dashboard. | Live triggers on `bookings` (2 Dec snapshot): `pn_bookings_after_status_change` fires only on UPDATE; `pn_bookings_notify_admins` notifies admins only. |
| Pandit | **Impossible:** no profile to address; `notifications.user_id` must reference a profile. | Section 3 |
| Admin | **None:** `pn_bookings_notify_admins` fires on insert only when no pandit was chosen. | Live function body |
| Later, while overdue | Nothing. The admin dashboard does not flag it: `needsAttention` in `BookingsManager.tsx:34–35` covers only pending-without-pandit, declined and refund review, and nothing checks for past dates. | Code |

The frontend that was deployed when this booking was made may have inserted notifications from the browser. That code is not in the repository, so it is **UNVERIFIED**; 11.1b shows whatever exists.

### 11.4 Can an admin safely contact the customer and resolve it in the dashboard?

**Yes.** Admin → Bookings → status filter **Pending**, city **Pune** → open the booking.

The booking window (`AdminBookingModal`, `BookingsManager.tsx:109–235`) shows:
- **Devotee:** name, phone and email;
- **Payment:** plan, and amount paid of the total;
- **Created:** the creation date.

Contacting the customer happens outside the app, by phone or email. There is no in-app message feature. The only in-app messages are the automatic ones sent on status changes.

Actions offered for a pending booking with a pandit:

| Action | Viable here? | Why |
|---|---|---|
| **Find Suitable Pandits / Replace pandit** | **No** | Candidates must be verified, available, offer the puja and serve Pune (`fetchReplacementCandidates`, `admin.ts:410`). The only Pune pandit is `a0000002` itself, which is excluded, so the list is empty ("No suitable pandit was found…"). The date has also passed. |
| **Confirm on Pandit's Behalf** | **No** | It would promise a ceremony that no real pandit will perform, on a date that has passed. |
| Mark as Completed | Not offered for `pending`; and **not without proof** | Only if you have independent confirmation that the puja actually took place. Nothing in the data suggests it did. |
| **Cancel with reason** (≥ 5 characters) | **Yes, recommended** | See 11.5. |

### 11.5 Status transitions, cancellation and refund rules that apply

**Admin cancel** (`adminSetBookingStatus(b, 'cancelled', reason)`, `admin.ts:509`) updates `status` and `cancellation_reason`, guarded on the current status (`.eq('status', 'pending')`). The live guard `pujanow_bookings_guard_update` then, for an admin:
- allows any status change;
- sets `cancelled_at = now()` and `cancelled_by = <admin's user id>`;
- sets `refund_status = 'not_applicable'` when `amount_paid` = 0, or `'pending_review'` when it is above 0.

**Refund:** the cancellation rules (`cancellation_rules`, 5 rows) apply only when the **customer** cancels. An admin cancel takes no percentage. If anything was paid, the Refund panel appears on the cancelled booking (record a Razorpay refund there). With `amount_paid` = 0, nothing is due.

**Notifications on admin cancel** (live `pujanow_bookings_after_status_change`):
- **Customer:** one "Booking cancelled" notification. **Its wording on live today is misleading:** "Your booking for … was cancelled by **Pt. Suresh Dikshit**." The live function attributes any non-customer cancellation to the pandit. The prepared notifications reconciliation (step 1, not yet applied) changes this to "…was cancelled by PujaNow. Reason: …".
- **Pandit:** none (no profile).
- **Admins:** none (`pn_bookings_notify_admins` only reacts to cancellations of *confirmed* bookings by the pandit).

The customer's dashboard card also shows the admin's reason ("Reason: …") under the cancelled booking, whatever the notification says.

**Customer cancel** (alternative): a customer may cancel their own `pending` booking at any time, even after the date. The wording is then correct ("You cancelled your booking…"), and the refund is computed from the `before_assignment` rule (0 when nothing was paid). This needs the customer to act.

### 11.6 Does hiding the pandit (`rejected` + `is_available = false`) affect this booking or its history?

**No change to the booking itself:**
- `bookings.pandit_id` and `pandit_name` stay as they are. The FK acts only on delete, and nothing updates bookings when a pandit's status changes.
- No trigger on `pandits` touches `bookings`. `pn_pandits_after_status_change` writes only `pandit_verification_events` and skips notifications, since there is no profile.

**What can still be done afterwards:**
- The customer still sees the booking (RLS is by `customer_id`), and the admin still sees and can cancel it.
- The booking guard does not check the pandit's status on an update; only the insert trigger does.

**What changes visually:**
- `/pandits/a0000002…` stops loading for the customer. The customer dashboard does not link there; it shows only the stored name.
- "Find Suitable Pandits" stays empty either way.

**Order is therefore flexible.** Resolve the booking first anyway: it is the step that affects a real person.

### 11.7 Recommendation

1. **Check the facts first** with 11.1a and 11.1b, both read-only. You need the `booking_ref`, `amount_paid` (expected 0), whether the customer account is a real customer or a test/admin account, and what they were told.
2. **If it is a test booking** (e.g. made from your own or an admin account), cancel it with a plain reason ("Test booking") and skip step 3.
3. **If it is a real customer, contact them personally** using the phone or email shown in the admin booking window:
   - apologise;
   - explain that no pandit was available in Pune and the request was not confirmed;
   - say that nothing was charged (if `amount_paid` = 0);
   - ask whether they would like help with another date or city.
4. **Then cancel it in the admin dashboard** (UI steps below) with a clear reason. The personal contact makes up for today's misleading auto-notification wording. If you plan to apply the notifications reconciliation step 1 within a day or two, cancel after it instead, and the automatic message will correctly say "cancelled by PujaNow" with your reason.
5. **Do not** confirm, reassign or mark it completed.
6. Hide the six pandits afterwards (section 7, step 2), with separate approval.

### 11.8 Exact steps (not executed)

**Verified 11.1 results (from the user, 7 Dec 2026):**
- Rudrabhishek, Pt. Suresh Dikshit, Pune, scheduled 3 Dec 2026, `pending`.
- Amount ₹5,100; **`amount_paid` ₹0**.
- Customer role `customer`, has a login, not booked by an admin → **a real customer account**.
- **11.1b: no notification rows** mention this booking, so the customer has received no message about it so far.

`booking_ref` and `id` are deliberately not copied into this report. Take them from your own 11.1a output.

**How the cancel path behaves.** Verified against repository code and the live function bodies in the 2 Dec snapshot. The deployed frontend build itself cannot be inspected from here.

| Question | Verified behaviour | Source |
|---|---|---|
| Who is recorded as the actor | The UI sends only `status` and `cancellation_reason`, with the admin's own session. The live guard's admin branch (`auth.uid() is null or pujanow_is_admin()`) sets `cancelled_by = coalesce(new.cancelled_by, auth.uid())`, which is **the signed-in admin's user id**, and `cancelled_at = now()`. | `admin.ts:509–536`; live `pujanow_bookings_guard_update` |
| RLS allows it | `pn_bookings_update` USING/WITH CHECK includes `pujanow_is_admin()`. | live policies |
| Reason field | "Cancel with reason" input, max 500 characters; the button stays disabled until the trimmed text has at least 5 characters. Stored trimmed in `cancellation_reason` (DB check: ≤ 500). | `BookingsManager.tsx:200–203`; `admin.ts:517` |
| Where the customer sees the reason | **Only on the booking card** in their dashboard ("Reason: …" under the cancelled booking). The admin window also shows it afterwards as "Cancellation reason". | `CustomerDashboardPage.tsx:627–629`; `BookingsManager.tsx:149` |
| Customer notification today (live) | Exactly one in-app row: type `booking_cancelled`, title **"Booking cancelled"**, body **"Your booking for Rudrabhishek on 3 Dec 2026 at &lt;time&gt; (&lt;booking_ref&gt;) was cancelled by Pt. Suresh Dikshit."**, link `/dashboard/bookings`. **The reason is not included, and the cancellation is wrongly attributed to the pandit.** | live `pujanow_bookings_after_status_change` (`v_by_customer` is false for an admin) |
| Customer notification after reconciliation step 1 | "Your booking for … was cancelled by PujaNow. Reason: &lt;your reason&gt;" | `notifications_live_reconciliation.sql:268–271` (not applied) |
| Other notifications | Pandit: none (no `profile_id`). Admins: none (`pn_bookings_notify_admins` only covers new unassigned bookings, declines, and pandit cancellations of *confirmed* bookings). | live function bodies |
| Email / SMS | **None.** There are no triggers on `notifications`, `pg_net` is not installed, and no edge function sends messages. The notification is in-app only. | snapshot triggers/extensions; `supabase/functions` |
| `refund_status` with ₹0 paid | Set to **`not_applicable`**, but only when `refund_status` is still NULL (it is set to NULL at booking creation). No refund percentage or amount is set, and the Refund panel is hidden because it requires `amount_paid > 0`. Check that `refund_status` was NULL in your 11.1a output. | live guard; `BookingsManager.tsx:208` |
| Pandit record unchanged | **Yes.** The update touches only `bookings`. `after_status_change` only *reads* `pandits.profile_id`, and no trigger writes to `pandits` (`total_bookings` and `rating` are untouched). The pandit stays verified and visible until hidden separately. | live trigger list and bodies |
| Concurrency safety | The update is filtered by `.eq('status', 'pending')`. If anything changed in the meantime it fails with "This booking changed in the meantime. Refresh and try again." and writes nothing. | `admin.ts:524–533` |

**Admin UI steps (recommended).** Sign in with an admin account.

1. Go to **`#/admin/bookings`** (Admin dashboard → **Bookings** tab).
2. The list opens on **"Needs attention"**, which **does not include this booking** (it has a pandit, is not declined, and has no refund under review). Click the **Pending** chip.
3. Find it by the **booking reference from your 11.1a output**. Paste it into the search box ("ID, devotee, puja, pandit"), which matches `booking_ref`.
   - **Alternative:** open `#/admin/bookings?booking=<id from 11.1a>`, which opens the booking window directly.
   - You can also narrow by city **Pune**.
4. The window title reads **"Booking &lt;booking_ref&gt;"**. Before acting, check it shows:
   - Rudrabhishek, status **Pending**;
   - Pandit **Pt. Suresh Dikshit**;
   - Date **2026-12-03**;
   - Payment "… · paid ₹0 of ₹5,100".

   The window also shows the devotee's contact details; that is where you contact the customer from.
5. Contact the customer first (11.7, step 3). Because the auto-message currently names the pandit as the canceller and omits the reason, the personal contact is what tells them the truth.
6. In **Cancel with reason**, enter:
   > We're sorry. We could not confirm a pandit for this date in Pune, so this request has been cancelled. You have not been charged.

   (`amount_paid` = 0 is confirmed, so "You have not been charged" is accurate. 128 characters.)
7. Click **Cancel Booking**. Expected:
   - toast "Booking cancelled";
   - badge **Cancelled**;
   - "Cancellation reason" row shown;
   - no Refund panel.
   - Do **not** use "Find Suitable Pandits" (the list will be empty) or "Confirm on Pandit's Behalf".

**Timing choice (decide before step 7):**
- **(a) Cancel now.** The customer gets the "cancelled by Pt. Suresh Dikshit" notification; your phone/email contact and the reason on the booking card correct it.
- **(b) Apply notifications reconciliation step 1 first**, then cancel. The automatic message is then correct: "cancelled by PujaNow. Reason: …".

Either way the booking data ends up identical.

**Optional read-only check afterwards:**

```sql
begin transaction read only;
select b.booking_ref, b.status, b.cancellation_reason, b.cancelled_at, b.refund_status, b.amount_paid,
       (select p.role from public.profiles p where p.id = b.cancelled_by) as cancelled_by_role,
       (select count(*) from public.notifications n where n.user_id = b.customer_id
          and n.body like '%' || b.booking_ref || '%') as customer_notifications
  from public.bookings b
 where b.pandit_id = 'a0000002-0000-0000-0000-000000000002'
   and b.scheduled_date = '2026-12-03';
rollback;
```

Expected: `cancelled`, your reason, a timestamp, `not_applicable`, `0`, `admin`, `1`.

The UI records **you** as `cancelled_by`, which is why it is preferred over SQL.

**SQL alternative (fallback only).** As `postgres`, after you have the exact `booking_ref` from 11.1a. Not recommended: `cancelled_by` stays NULL because the SQL Editor has no signed-in user.

```sql
begin;
update public.bookings
   set status = 'cancelled',
       cancellation_reason = 'We''re sorry. We could not confirm a pandit for this date in Pune, so this request has been cancelled. You have not been charged.'
 where booking_ref = '<exact booking_ref from 11.1a>'
   and pandit_id = 'a0000002-0000-0000-0000-000000000002'
   and status = 'pending';
-- expect: UPDATE 1. Anything else: run ROLLBACK instead of COMMIT.
commit;
```

**Rollback of the cancellation, if ever needed.** The guard allows an admin to set the status back. Note that this does not "unsend" the customer notification.

```sql
begin;
update public.bookings
   set status = 'pending', cancellation_reason = null, cancelled_by = null, cancelled_at = null, refund_status = null
 where booking_ref = '<exact booking_ref>' and status = 'cancelled';
commit;
```

**Awaiting your approval.** Nothing has been run, changed or sent.
