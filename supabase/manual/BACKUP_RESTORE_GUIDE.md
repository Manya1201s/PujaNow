# PujaNow: Backup and Restore Guide

**Prepared:** 8 December 2026 · **Project ref:** `ezadlkpczmbtqjbrjxyc` · **PostgreSQL:** 17.11
**Status of this guide:** written from the repository and Supabase's documented tooling. **None of these commands have been run yet**, and no backup exists until the owner runs them. Check each command against `--help` for the tool version you install.

Related: [DATABASE_HANDOVER.md](DATABASE_HANDOVER.md) · [ENVIRONMENT_SETUP.md](ENVIRONMENT_SETUP.md) · [../../SHUTDOWN_CHECKLIST.md](../../SHUTDOWN_CHECKLIST.md)

---

## 0. Ground rules (read before running anything)

1. **Backups of live data contain personal data:** customer names, phone numbers, emails, addresses, password hashes and booking history.
   - **Never** put them in GitHub, in this repository folder, in chat, or in an unencrypted cloud folder.
   - Write them to a folder **outside** the repository, encrypt them (section 9), and delete the unencrypted copies.
2. **Never write secrets into files or commands that are saved.** That covers the database password, service-role key, access tokens and Razorpay keys. Enter the password when prompted, or set it only for the current terminal session.
3. **Every export in this guide is read-only** against the live project. The only exception is section 4, option B, which *creates* S3 access keys: revoke them afterwards.
4. **Never run `supabase db push`** or any migration command against the live project. See DATABASE_HANDOVER §1.
5. A backup is not proven until it has been **restored into a separate test project** (section 8).

## 1. What can be exported, and how

| Part | Tool | Included in a database dump? | Notes |
|---|---|---|---|
| `public` schema (tables, constraints, indexes, policies, functions, triggers, grants) | Supabase CLI `db dump`, or `pg_dump` | Yes | |
| `public` data | CLI `db dump --data-only`, or `pg_dump` | Yes | Personal data |
| Auth users and identities (`auth.users`, `auth.identities`) | CLI data dump, or `pg_dump` | **Check** (section 3.3) | Password hashes and emails: highly sensitive |
| Trigger `pn_on_auth_user_created` on `auth.users` | not reliably | **Often not** | Re-create after restore (section 8) |
| Storage **metadata** (`storage.buckets`, `storage.objects` rows) | data dump | Usually | |
| Storage **files** (the images themselves) | CLI `storage cp` or S3 sync | **No** | Section 4 |
| Storage policies (on `storage.objects`) | schema dump | **Check** | Definitions also in DATABASE_HANDOVER Appendix A7 |
| Realtime publication membership | schema dump | **Check** | Expected: `bookings`, `notifications` |
| Auth configuration (Site URL, redirect URLs, SMTP, templates, providers, rate limits) | Dashboard, or Management API | **No** | Section 5 |
| Edge Functions | Source is in `supabase/functions/` | n/a | Not deployed on 8 Dec (404) |
| Edge Function secrets | `supabase secrets list` (names and digests only) | **No** | Values can't be exported; keep them in a password manager |
| API keys, JWT secret | Dashboard | **No** | A new project gets new keys |
| Vercel settings and env vars | Vercel dashboard or CLI | **No** | Section 6 |

## 2. Tools to install (owner's Windows machine)

- **Supabase CLI** (no global install needed): `npx supabase --version`.
  - `supabase db dump` runs `pg_dump` **inside Docker**, so install and start **Docker Desktop** first.
- **PostgreSQL 17 client tools** (`pg_dump`, `psql`), for the direct method and for restores. The client's major version must be **≥ 17** to match the server.
  - On Windows, the EDB PostgreSQL 17 installer can install the "Command Line Tools" only.
- **7-Zip** (or `age` / GPG), for encryption.
- **Vercel CLI**: already installed on this machine.

Folder used in the examples: `D:\PujaNow-Backup\2026-12-xx\`. Any folder **outside** the repository works.

## 3. Database backup

### 3.1 Connection details (never saved in files)

- Supabase Dashboard → project → **Connect**:
  - **Session pooler** (works on IPv4): user `postgres.ezadlkpczmbtqjbrjxyc`, host `aws-0-<REGION>.pooler.supabase.com`, port `5432`.
  - **Direct connection**: `db.ezadlkpczmbtqjbrjxyc.supabase.co:5432`, IPv6 only unless the IPv4 add-on is enabled.
- The region is **UNKNOWN** to this audit; copy it from the dashboard. A previous CLI link left the pooler address in the git-ignored `supabase/.temp/pooler-url`.
- The **database password** is in Dashboard → Project Settings → Database (it can be reset there; resetting does not affect the app, which uses API keys).

### 3.2 Method A (recommended for restoring into Supabase): Supabase CLI, three files

```powershell
cd D:\PujaNow-Backup\2026-12-xx
npx supabase login                                   # opens the browser; stores an access token locally
npx supabase link --project-ref ezadlkpczmbtqjbrjxyc # asks for the database password
npx supabase db dump --linked -f roles.sql --role-only
npx supabase db dump --linked -f schema.sql
npx supabase db dump --linked -f data.sql --use-copy --data-only
```

- **`schema.sql`** holds the schema only (no rows). After review, it is the basis of the sanitized repository copy (section 3.5).
- **`data.sql`** holds personal data. Encrypt it.
- `supabase link` writes `supabase/.temp/` in the folder you run it from. Run it in the backup folder, not the repository (that folder is git-ignored in the repository anyway).

### 3.3 Check what the data dump contains

```powershell
Select-String -Path data.sql -Pattern 'COPY "auth"."users"|COPY auth.users' | Select-Object -First 1
Select-String -Path data.sql -Pattern 'COPY "storage"."objects"|COPY storage.objects' | Select-Object -First 1
Select-String -Path data.sql -Pattern 'COPY "public"."bookings"|COPY public.bookings' | Select-Object -First 1
```

**If `auth.users` is missing**, export the auth tables separately with the direct method:

```powershell
pg_dump "postgresql://postgres.ezadlkpczmbtqjbrjxyc@aws-0-<REGION>.pooler.supabase.com:5432/postgres" `
  --data-only --table=auth.users --table=auth.identities --file=auth_users.sql
```

### 3.4 Method B (archival copy of the whole database): pg_dump custom format

```powershell
$env:PGPASSWORD = Read-Host "DB password" -AsSecureString | ConvertFrom-SecureString -AsPlainText   # PowerShell 7
pg_dump "postgresql://postgres.ezadlkpczmbtqjbrjxyc@aws-0-<REGION>.pooler.supabase.com:5432/postgres" `
  --format=custom --no-owner --file=pujanow_full.dump
Remove-Item Env:PGPASSWORD
```

- In **Windows PowerShell 5.1**, leave `PGPASSWORD` unset and type the password when `pg_dump` prompts.
- A full dump includes Supabase-managed schemas. Restoring all of it into a *new Supabase project* gives permission errors, so use Method A for that.
- Method B is the complete archive. It can be restored into any PostgreSQL 17 (for example a local Docker container) to inspect or extract data later:
  - list its contents: `pg_restore --list pujanow_full.dump`;
  - restore it locally: `pg_restore --no-owner --dbname <local db> pujanow_full.dump`.

**Take both A and B before shutdown.**

### 3.5 Sanitized schema-only copy for the repository

1. Use `schema.sql` from Method A, or generate it alone with `npx supabase db dump --linked -f live_schema_<date>.sql`.
2. Check it has no rows or secrets:
   ```powershell
   Select-String -Path live_schema_<date>.sql -Pattern '^COPY |INSERT INTO|@|password|secret|sb_secret_|eyJ' | Select-Object -First 20
   ```
   Expected: no `COPY` or `INSERT` lines. Investigate any `@`, `password` or `secret` hit before committing; function bodies may mention the word "password" harmlessly.
3. Copy it to `supabase/schema/live_schema_<date>.sql` in the repository and commit it **after review and approval**.
4. Also save the read-only outputs of `inspect_live_schema_v2.sql` and `verify_notifications_live.sql`. They contain counts and schema only.

### 3.6 Per-table CSV export (optional, for non-technical use)

Run in `psql` connected as above. Each `\copy` writes a file **on your machine**:

```sql
\copy (select * from public.pujas) to 'pujas.csv' csv header
\copy (select * from public.bookings) to 'bookings.csv' csv header   -- personal data
```

Tables: see DATABASE_HANDOVER §4.1. Treat every CSV except catalogue tables as personal data.

### 3.7 Platform backups

Supabase daily backups and point-in-time recovery depend on the **plan, which is UNKNOWN**. Check Dashboard → Database → Backups.
- If a downloadable daily backup exists, download the latest one as an extra copy.
- Platform backups **disappear when the project is deleted**.

## 4. Storage backup (`pandit-photos`, public bucket)

**Inventory (read-only; SQL Editor):**

```sql
select bucket_id, count(*) as objects,
       pg_size_pretty(sum(coalesce((metadata->>'size')::bigint, 0))) as total_size
  from storage.objects group by bucket_id;
```

**Option A: Supabase CLI.** The storage commands are marked experimental; check `npx supabase storage cp --help`.

```powershell
npx supabase storage cp -r ss:///pandit-photos .\storage\pandit-photos --experimental --linked
```

**Option B: S3-compatible access.**
1. Dashboard → Project Settings → Storage → **S3 Access Keys** → create a key. This creates a credential: **revoke it afterwards**.
2. Then, with the AWS CLI:

```powershell
aws s3 sync s3://pandit-photos .\storage\pandit-photos `
  --endpoint-url https://ezadlkpczmbtqjbrjxyc.supabase.co/storage/v1/s3 --region <REGION>
```

**Check:** the downloaded file count equals `objects` from the inventory query. Keep the folder structure (`<user id>/<file>`); restored `pandits.photo_url` values point to these paths.

**Other images:**
- Catalogue images are hot-linked from `images.pexels.com` and are **not** in storage. Their credits are in `src/photo-credits.json`.
- If they should survive Pexels changes, save copies separately.

## 5. Auth configuration backup (not in any dump)

Record these from Dashboard → **Authentication**. Put the settings in the handover notes and **secret values only in a password manager**:

| Setting | Where |
|---|---|
| Site URL; Redirect URLs (expected to include `https://puja-now.vercel.app/` and `http://localhost:8080/`) | URL Configuration |
| Email provider enabled; **Confirm email** on/off; secure email change | Sign In / Providers → Email |
| Other providers (Google etc.): which are enabled (client secrets → password manager) | Sign In / Providers |
| Custom SMTP: host, port, user, sender name/address (**password → password manager**) | Emails → SMTP Settings |
| Email templates (confirm signup, magic link, reset, change email): copy the subject and body text | Emails → Templates |
| Rate limits, session settings, CAPTCHA | Rate Limits / Sessions / Attack Protection |

**Alternative (machine-readable):** the Management API, `GET https://api.supabase.com/v1/projects/ezadlkpczmbtqjbrjxyc/config/auth`, with a personal access token. Its output **includes secrets** (SMTP password, OAuth secrets), so store it only inside the encrypted backup.

## 6. Other configuration inventory

**Supabase (Dashboard):**
- API: exposed schemas.
- Database: extensions. On 2 Dec these were `pg_stat_statements`, `pgcrypto`, `plpgsql`, `supabase_vault`, `uuid-ossp`.
- Realtime settings, storage limits (file size), network restrictions, custom domain (none known).
- Plan, region, organization and members: all **UNKNOWN**; record them.

**Edge Functions:**

```powershell
npx supabase functions list --project-ref ezadlkpczmbtqjbrjxyc   # expected: none deployed (8 Dec probe: 404)
npx supabase secrets list --project-ref ezadlkpczmbtqjbrjxyc     # names and digests only, never values
```

- If a function *is* deployed: `npx supabase functions download <name> --project-ref ezadlkpczmbtqjbrjxyc`, then compare it with `supabase/functions/<name>/index.ts`.

**Vercel (project serving https://puja-now.vercel.app):**

```powershell
vercel login
vercel link          # in a scratch copy of the repo; creates .vercel/ (git-ignored)
vercel env ls        # variable NAMES per environment; values are not shown
vercel project ls
```

- **Record by hand:** framework preset (Vite), build command (`npm run build`), output directory (`dist`), Node.js version, Git connection (which repository and branch auto-deploy), domains, deployment protection.
- **`vercel env pull`** writes **values** to a file. Only do this into the encrypted backup folder, never the repository.

**Razorpay:** whether an account, keys or a webhook exist is **UNKNOWN**. No payment has been recorded (`payments` = 0 rows on 2 Dec), and the payment functions are not deployed. If an account exists, record its ID and webhook settings in the password manager.

## 7. Backup checklist (fill in when done)

| # | Item | File or location | Size / count | Done |
|---|---|---|---|---|
| 1 | `roles.sql`, `schema.sql`, `data.sql` (Method A) | | | ☐ |
| 2 | `pujanow_full.dump` (Method B) | | | ☐ |
| 3 | `auth.users` present in a dump (3.3) | | users: | ☐ |
| 4 | Storage files, `pandit-photos` | | objects: | ☐ |
| 5 | Auth configuration record (section 5) | | | ☐ |
| 6 | Secrets inventory, names only (section 6) | | | ☐ |
| 7 | Vercel settings and env var names | | | ☐ |
| 8 | Fresh `inspect_live_schema_v2.sql` and `verify_notifications_live.sql` outputs | `supabase/manual/` | | ☐ |
| 9 | Sanitized `schema.sql` reviewed for the repository | | | ☐ |
| 10 | Encrypted archive created; unencrypted copies deleted | | | ☐ |
| 11 | Test restore passed (section 8) | | | ☐ |

## 8. Restore into a fresh Supabase project

**Use a new, separate project.** Never restore over the live one.

1. **Create the project:** same region if possible, PostgreSQL 17. Note its new ref, URL, publishable key and database password.
2. **Restore the database** (Method A files):

   ```powershell
   psql --single-transaction --variable ON_ERROR_STOP=1 `
     --file roles.sql --file schema.sql `
     --command "SET session_replication_role = replica" `
     --file data.sql `
     --dbname "postgresql://postgres.<NEW_REF>@aws-0-<REGION>.pooler.supabase.com:5432/postgres"
   ```

   `session_replication_role = replica` stops triggers firing during the data load. That matters here: otherwise pricing, guard and notification triggers would rewrite or duplicate rows.
3. **Check what Supabase-managed objects came across** (run in the new project's SQL Editor):
   - **Profile trigger:**
     ```sql
     select tgname from pg_trigger where tgrelid = 'auth.users'::regclass and not tgisinternal;
     ```
     Expect `pn_on_auth_user_created`. If it is missing, re-run lines 405–430 of `supabase/pujanow_safe_schema.sql` (the function and trigger only).
   - **Realtime:**
     ```sql
     select tablename from pg_publication_tables where pubname = 'supabase_realtime';
     ```
     Expect `bookings` and `notifications`. If one is missing: `alter publication supabase_realtime add table public.<name>;`
   - **Storage:**
     ```sql
     select id, public from storage.buckets;
     select policyname from pg_policies where schemaname = 'storage';
     ```
     Expect bucket `pandit-photos` (public) and the four `pn_pandit_photos_*` policies. Re-create from DATABASE_HANDOVER Appendix A7 if missing.
4. **Upload storage files:** upload the `pandit-photos` folder to the same paths, using `npx supabase storage cp -r .\storage\pandit-photos ss:///pandit-photos --experimental` against the new project, or S3 sync in reverse.
5. **Auth configuration:** re-enter section 5 in the new project. Set the Site URL and redirect URLs to the site that will use it.
6. **Users:**
   - Passwords keep working, because the hashes are restored.
   - The new project has a different JWT secret, so everyone must sign in again.
   - Email-confirmation state is preserved.
7. **Edge Functions (only if payments are needed):**
   - `npx supabase functions deploy create-payment-order verify-payment --project-ref <NEW_REF>`
   - `npx supabase functions deploy razorpay-webhook --no-verify-jwt --project-ref <NEW_REF>`
   - Set the secrets (ENVIRONMENT_SETUP §3).
8. **Frontend:**
   - In Vercel, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` to the new project, then **redeploy**. Vite bakes them in at build time.
   - Locally, update `.env`.
9. **Verify:**
   - Run `inspect_live_schema_v2.sql` and `verify_notifications_live.sql` on the new project. Compare table and row counts and function md5s with the outputs saved in section 7 (item 8).
   - Sign in as an admin and check that bookings, pandits and catalogue load.

**Test-restore procedure before shutdown:**
- Do steps 1–4 and 9 in a temporary project. Don't connect Vercel to it.
- Record the result in the checklist, then delete the temporary project. It holds personal data.

## 9. Storing the backup safely

**Encrypt everything:**

```powershell
7z a -t7z -mhe=on -p PujaNow-backup-2026-12-xx.7z D:\PujaNow-Backup\2026-12-xx\*
```

- `-p` with no value prompts for a passphrase; `-mhe=on` also hides file names.
- Use a long passphrase, stored in a password manager, separately from the archive.

**Keep two copies** in access-controlled places, for example an encrypted external drive and a private cloud folder that only the owner can open. **Do not use** GitHub, shared drives, email or chat.

**After verifying the archive opens:** delete the unencrypted folder and empty the Recycle Bin.

**Retention:** decide how long customer data is kept, and record that decision. India's DPDP Act expects personal data not to be kept longer than needed. At the end of the retention period, delete the archive.

**The sanitized `schema.sql` is the only database export that may go into the repository.**
