# PujaNow: Environment and Local Setup

**Prepared:** 8 December 2026. This document lists variable **names** only. It never contains values.

Related: [../../README.md](../../README.md) · [../../TRANSFER_HANDOVER.md](../../TRANSFER_HANDOVER.md) · [BACKUP_RESTORE_GUIDE.md](BACKUP_RESTORE_GUIDE.md)

---

## 1. Local setup

| Requirement | Version | Source |
|---|---|---|
| Node.js | **22** (pinned in `.mise.toml`). Newer versions also build; this machine used 24 | `.mise.toml` |
| npm | Bundled with Node; the lock file is `package-lock.json` | |
| Git | any | |

```bash
git clone https://github.com/Manya1201s/PujaNow.git
cd PujaNow
npm ci                  # exact versions from package-lock.json
cp .env.example .env    # then fill in the values (section 2)
npm run dev             # http://localhost:8080 (port fixed in vite.config.ts; fails if it is taken)
```

| Command | What it does | Known result (8 Dec) |
|---|---|---|
| `npm run dev` | Vite dev server on port 8080 | |
| `npm run build` | `vite build`, then `node scripts/prerender-seo.mjs`: static HTML for crawlable pages, `404.html`, `robots.txt`, and `sitemap.xml` (only if `VITE_SITE_URL` is set). If Supabase is unreachable, the puja pages are skipped with a warning and the build still succeeds | Pass |
| `npm run preview` | Serve `dist/` locally | |
| `npm run lint` | ESLint | 0 errors, 26 warnings (legacy prototype, dev-only rules) |
| `npm run typecheck` | `tsc --noEmit -p tsconfig.app.json` | **1 error**, in unused legacy `src/pages/pandit-map.tsx` (missing `leaflet`). The live code is clean |

**Connecting to Supabase:**
- Local development uses the **live** Supabase project if `.env` points at it. Anything you do locally (sign-ups, bookings) writes **real data**.
- No staging project exists (**UNKNOWN** whether one is planned). For safe development, create a separate Supabase project and restore the schema into it (BACKUP_RESTORE_GUIDE §8).

## 2. Frontend variables (Vite: baked in at build time)

| Name | Purpose | Used in | Required | Secret? |
|---|---|---|---|---|
| `VITE_SUPABASE_URL` | Supabase project URL | `src/lib/supabase.ts:3`; `scripts/prerender-seo.mjs` | **Yes**. Without it the app shows a "Supabase is not configured" banner and loads no data | No |
| `VITE_SUPABASE_ANON_KEY` | Supabase **publishable** key (`sb_publishable_…`), public by design and protected by RLS | `src/lib/supabase.ts:4`; `scripts/prerender-seo.mjs` | **Yes** | No, but **never** put a `service_role` / `sb_secret_` key here |
| `VITE_SITE_URL` | Public site address, for canonical links and `sitemap.xml` (e.g. `https://puja-now.vercel.app`) | `src/lib/seo.ts:9`; `scripts/prerender-seo.mjs` | Recommended. Without it, canonical links and the sitemap are skipped | No |

**Notes:**
- The frontend reads **no other** variables (the only other `import.meta.env` use is Vite's built-in `BASE_URL`, in legacy files).
- **No Razorpay key is configured in the frontend.** The checkout key ID comes from the `create-payment-order` edge function at run time.
- **Where these are set:** locally in `.env` (git-ignored; template in `.env.example`); in production in **Vercel → Project → Settings → Environment Variables**. Which Vercel environments hold them is **UNKNOWN**; check with `vercel env ls`.
- **Changing a value requires a new build and deploy**, because Vite inlines the values.

## 3. Edge Function variables (Supabase secrets)

Set these with `npx supabase secrets set NAME=…` (the value is typed by the owner, never saved in a file), or in Dashboard → Edge Functions → Secrets.

| Name | Purpose | Used in | Required |
|---|---|---|---|
| `SUPABASE_URL` | Project URL | `supabase/functions/_shared/common.ts` | Provided automatically by Supabase |
| `SUPABASE_ANON_KEY` | Verifies the signed-in caller | `_shared/common.ts` | Provided automatically |
| `SUPABASE_SERVICE_ROLE_KEY` | Server-side writes via `pujanow_record_payment` | `_shared/common.ts` | Provided automatically. **Never** expose it outside edge functions |
| `RAZORPAY_KEY_ID` | Razorpay key ID (returned to the browser for checkout) | `create-payment-order/index.ts` | Only for online payments |
| `RAZORPAY_KEY_SECRET` | Creates orders; verifies the payment signature (HMAC) | `create-payment-order`, `verify-payment` | Only for online payments |
| `RAZORPAY_WEBHOOK_SECRET` | Verifies `X-Razorpay-Signature` on webhooks | `razorpay-webhook/index.ts` | Only for online payments |

**Current state:**
- The functions were **not deployed** on 8 Dec (HTTP 404).
- Whether the Razorpay secrets are set is **UNKNOWN**: `npx supabase secrets list` shows names only.
- Online payments are switched off in the database (`pricing_settings.online_payments_enabled = false`).

**To enable online payments (deferred by the owner):**
1. Razorpay KYC and live keys.
2. Set the three secrets.
3. `npx supabase functions deploy create-payment-order verify-payment`, and `npx supabase functions deploy razorpay-webhook --no-verify-jwt`.
4. Register the webhook URL `https://<ref>.supabase.co/functions/v1/razorpay-webhook` in Razorpay.
5. Set `online_payments_enabled = true` in the admin settings.

## 4. Supabase dashboard settings the app depends on

| Setting | Required value | Why |
|---|---|---|
| Auth → URL Configuration → **Site URL** | The production origin, e.g. `https://puja-now.vercel.app` | Email links |
| Auth → **Redirect URLs** | `https://puja-now.vercel.app/` and `http://localhost:8080/` (plus any preview domains) | The app sends `emailRedirectTo = <origin>/` (`src/lib/supabase.ts:53–55`) with the PKCE flow |
| Auth → Email provider | Enabled | Email and password sign-up and sign-in |
| Auth → SMTP | Custom SMTP recommended (the built-in sender is rate-limited) | Confirmation emails |
| Storage bucket `pandit-photos` | Public | Pandit profile photos |
| Realtime | `bookings`, `notifications` in `supabase_realtime` | Live updates |

The current values of all these are **UNKNOWN** to this audit; record them (BACKUP_RESTORE_GUIDE §5).

## 5. Files that hold secrets locally (all git-ignored; never commit, never share)

| File | Contains | Created by |
|---|---|---|
| `.env` | The three `VITE_*` values above | Owner |
| `.env.local` | `VERCEL_OIDC_TOKEN`, a short-lived Vercel token. Not used by the app | Vercel CLI (`vercel link` / `vercel env pull`) |
| `.vercel/` | Vercel project link | Vercel CLI |
| `supabase/.temp/` | CLI link metadata (project ref, pooler host, versions) | Supabase CLI |

`.gitignore` covers `.env`, `.env*` (except `.env.example`), `*.local`, `.vercel` and `supabase/.temp/`. On 8 Dec, a scan of all tracked files found **no** keys, tokens or real email addresses.

## 6. Configuration checklist for a new owner

- [ ] GitHub: access to `Manya1201s/PujaNow` (the second remote `ESTROCtech/astropandit` is configured locally; its relationship to this project is **UNKNOWN**)
- [ ] Supabase: member of the organization that owns `ezadlkpczmbtqjbrjxyc` (owner **UNKNOWN**)
- [ ] Database password known (or reset) and stored in a password manager
- [ ] Vercel: member of the team or account owning the project behind `puja-now.vercel.app` (**UNKNOWN**)
- [ ] `.env` created from `.env.example`
- [ ] Auth redirect URLs include the dev origin `http://localhost:8080/`
- [ ] Razorpay: account and keys (**UNKNOWN**; only if payments are enabled)
- [ ] A staging Supabase project for development (recommended)
