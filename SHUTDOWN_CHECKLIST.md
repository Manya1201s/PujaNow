# PujaNow: Safe Shutdown Checklist

**Prepared:** 8 December 2026. **No step has been carried out.** Each step that changes something needs the owner's explicit decision at the time.

Related: [supabase/manual/BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md) · [TRANSFER_HANDOVER.md](TRANSFER_HANDOVER.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md)

---

## Principles

1. **Back up, then verify the backup by restoring it, and only then shut anything down.**
2. **Shut down in reverse order of dependency.** Stop new customer activity first and delete data last.
3. **Pausing comes before deleting.** Deletion is irreversible, and Supabase platform backups are deleted with the project.
4. **Personal data:** keep it only as long as decided, encrypted, and with access limited to named people.

## Dependency map (what breaks when)

```
Customers ─► Vercel site (puja-now.vercel.app) ─► Supabase API (ezadlkpczmbtqjbrjxyc)
                                                   ├─ Postgres (all data, business rules)
                                                   ├─ Auth (users, emails)
                                                   ├─ Storage (pandit photos)
                                                   ├─ Realtime
                                                   └─ Edge Functions (not deployed) ─► Razorpay (deferred)
Vercel build ─► reads pujas from Supabase (optional; the build survives without it)
GitHub repo ─► Vercel (if Git auto-deploy is on: UNKNOWN)
Catalogue images ─► images.pexels.com (external)
```

- **If Supabase stops first:** the site still loads but shows no data, and sign-in fails.
- **If Vercel stops first:** the site is gone, but the data is intact.

## Phase 1: Before announcing anything (read-only)

- [ ] **1.1 Recheck the Pune booking** (Pt. Suresh Dikshit, Rudrabhishek, 3 Dec). Run the read-only query in `supabase/manual/fake_pandits_safety_audit.md` §11.8. Record only the status, not the reference.
- [ ] **1.2 List open obligations** with a read-only query in the SQL Editor:

  ```sql
  begin transaction read only;
  select 'bookings' as kind, status, count(*) from public.bookings
   where status in ('pending','confirmed') group by status
  union all
  select 'samagri_orders', status, count(*) from public.samagri_orders
   where status in ('pending','paid','shipped') group by status
  union all
  select 'refunds', refund_status, count(*) from public.bookings
   where refund_status in ('pending_review','initiated') group by refund_status;
  rollback;
  ```

- [ ] **1.3** Fresh `inspect_live_schema_v2.sql` and `verify_notifications_live.sql` outputs. Save them in `supabase/manual/` (schema only).
- [ ] **1.4** Fill in the missing account information (TRANSFER_HANDOVER §19): Supabase owner and plan, Vercel owner, Razorpay, GitHub admins.

## Phase 2: Resolve live obligations (owner decisions; each one changes data)

- [ ] **2.1** Contact every customer with a pending or confirmed future booking or an open Samagri order. Then cancel or fulfil each one through the **admin dashboard**, which records the reason and notifies the customer in-app.
- [ ] **2.2** Settle any refund in `pending_review` or `initiated`. No online payments were ever enabled, so none are expected; confirm with 1.2.
- [ ] **2.3** Decide on the six demo pandits. Leave them, or unpublish them under a separate, approved plan. **Not required for shutdown** if the site goes offline.
- [ ] **2.4** Tell the real pandit(s) and any active customers the shutdown date, using their contact details from the admin dashboard.

## Phase 3: Stop new activity

The options below change the live site or settings. **Choose one** and approve it first.

- **(a) Vercel:** replace the production deployment with a static "service closed" page.
  - Previous deployments remain in Vercel and can be promoted back.
- **(b) Supabase Auth:** turn off new sign-ups (Authentication → Sign In / Providers).
  - Existing users can still sign in and see their history.
- **(c) Database:** set `pricing_settings.allow_pay_later = false`.
  - With online payments already off, this blocks new bookings at the database. The insert trigger refuses pay-later bookings when `allow_pay_later` is false, and full or advance bookings when online payments are off (2 Dec definition, lines 112–116).
  - Reversible from the admin settings.
  - **It does not stop Samagri orders.** Combine it with (a) or (b).

- [ ] **3.1** Option chosen and applied: ____
- [ ] **3.2** Confirm with a read-only count that no new bookings or orders arrive after the cut-off.

## Phase 4: Final backup (after writes have stopped)

Follow [BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md) and complete its checklist in §7:

- [ ] **4.1** Database:
  - Method A (`roles.sql`, `schema.sql`, `data.sql`);
  - Method B (`pujanow_full.dump`);
  - `auth.users` confirmed present.
- [ ] **4.2** Storage files (`pandit-photos`): count matches the inventory.
- [ ] **4.3** Auth configuration recorded; secrets go in a password manager.
- [ ] **4.4** Edge function list and secret **names**.
- [ ] **4.5** Vercel settings and environment-variable **names**; optionally values, in the encrypted archive only.
- [ ] **4.6** Encrypted archive, two locations; unencrypted copies deleted.

## Phase 5: Prove the backup

- [ ] **5.1** Restore into a **temporary** Supabase project (BACKUP_RESTORE_GUIDE §8). Compare table counts and function fingerprints with the Phase 1 outputs. Sign in with one known account.
- [ ] **5.2** Record the result, then **delete the temporary project** (it holds personal data).

**Do not continue past this point until 5.1 passes.**

## Phase 6: Repository archive

- [ ] **6.1** Review, then commit the handover documents and the sanitized schema (`supabase/schema/live_schema_<date>.sql`). Recommended: also add the database test suites to `tests/db/`.
- [ ] **6.2** Confirm that no secret or data file is tracked:
  ```bash
  git ls-files | grep -Ei '\.env|dump|backup|\.csv'
  ```
  The only expected result is `.env.example`.
- [ ] **6.3** Push to `origin` (`Manya1201s/PujaNow`). Decide what happens to the `estroc` remote's repository (UNKNOWN relationship).
- [ ] **6.4** Optional: tag the final state (for example `archive-2026-12`); GitHub → Settings → **Archive this repository** (read-only and reversible).

## Phase 7: Shut down services (in this order)

| Step | Action | Reversible? | Preserve before doing it |
|---|---|---|---|
| 7.1 | **Razorpay:** nothing deployed. If an account exists, disable webhooks and deactivate API keys | Yes | Account ID, settlement records |
| 7.2 | **Vercel:** remove the production domain or delete the project | Deleting is **no** | Settings and env names (Phase 4.5) |
| 7.3 | **Supabase:** **pause** the project (Dashboard → Project Settings → General). Check Supabase's current rules for how long a paused project can be restored | Yes (within Supabase's limits) | Phase 4 and Phase 5 done |
| 7.4 | **Supabase:** **delete** the project, only after the chosen waiting period | **No**. Platform backups are deleted too | Verified restore (5.1) |
| 7.5 | **Domain:** none exists (`pujanow.in` was never registered) | n/a | n/a |
| 7.6 | **Accounts:** remove collaborators who no longer need access (GitHub, Supabase, Vercel); revoke personal access tokens and any S3 keys created for backups | Yes | List of who had access |

## Phase 8: Data protection close-out

- [ ] **8.1** Decide and record the retention period for the encrypted backup, and who may open it.
- [ ] **8.2** Note any customer requests to delete their data, and honour them in the archive where required.
- [ ] **8.3** At the end of retention, delete the archive and record the date.

## Do not do these

- Delete Supabase **Auth users** to "clean up". It cascades to profiles and bookings.
- Run any migration, rollback or `supabase db push` as part of shutdown.
- Put a data dump, a `.env` file or a CSV with customer data in GitHub, email or chat.
- Delete the Supabase project before a backup restore has been proven.
