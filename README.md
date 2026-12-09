# PujaNow

PujaNow is an online Pandit booking marketplace that connects customers with verified Pandits for religious ceremonies and pujas, and sells puja samagri (ritual supplies).

- **Live site:** https://puja-now.vercel.app
- **Backend:** Supabase project `ezadlkpczmbtqjbrjxyc`

> **Handover / archival:** start with **[TRANSFER_HANDOVER.md](TRANSFER_HANDOVER.md)**. Current feature status is in [PROJECT_STATUS.md](PROJECT_STATUS.md). Before shutting anything down, follow [SHUTDOWN_CHECKLIST.md](SHUTDOWN_CHECKLIST.md).

## Technology Stack

- React 18, TypeScript, Vite 7
- Tailwind CSS 3, Lucide React
- Supabase: PostgreSQL, Auth, Row Level Security, Storage, Realtime, Edge Functions (Deno)
- Razorpay (online payments): code present, **not deployed** (deferred)

## Features

- Customer, Pandit and Admin portals
- Pandit discovery and booking (server-side pricing, availability, "Match me")
- Puja packages and pricing
- City-based Pandit availability and city landing pages
- Booking request, acceptance, cancellation and refund rules
- In-app notifications with realtime updates
- Samagri store, cart and orders (cash or UPI on delivery)
- Supabase authentication and database integration

Not every feature is complete. See [PROJECT_STATUS.md](PROJECT_STATUS.md).

## Getting Started

### Prerequisites

- Node.js 22 (pinned in `.mise.toml`) and npm
- Git
- Access to the PujaNow Supabase project, or your own copy of it (see [supabase/manual/BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md))

### 1. Clone the repository

```bash
git clone https://github.com/Manya1201s/PujaNow.git
cd PujaNow
```

### 2. Install dependencies

```bash
npm ci
```

### 3. Configure environment variables

Copy `.env.example` to `.env` in the project root and fill in:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_SITE_URL=https://puja-now.vercel.app
```

- Get the Supabase URL and the **publishable** (anon) key from the authorized project dashboard.
- Never put a service-role key, database password or Razorpay secret in `.env`.
- Every variable is described in [supabase/manual/ENVIRONMENT_SETUP.md](supabase/manual/ENVIRONMENT_SETUP.md).

> If `.env` points at the live project, local sign-ups and bookings create **real** data.

### 4. Run locally

```bash
npm run dev
```

The app runs on http://localhost:8080. The port is fixed in `vite.config.ts`.

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start the development server (port 8080) |
| `npm run build` | Build the production app into `dist/` and prerender SEO pages, sitemap and robots |
| `npm run preview` | Preview the production build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript checks. One known error, in the unused legacy file `src/pages/pandit-map.tsx` |

## Project Layout

- **Live app:**
  - `src/App.tsx` (routes)
  - `src/pages/*Page.tsx`
  - `src/components/`
  - `src/lib/`
  - `src/types/`
- **Legacy prototype, not used or shipped:**
  - lowercase files in `src/pages/` (`admin.tsx`, `pandit.tsx`, …)
  - `src/store.tsx`, `src/data.ts`, `src/shell.tsx`, `src/ui.tsx`, `src/routes.ts`
  - `tests/e2e/`
- **Routing:** hash routes (`/#/booking`), plus crawlable real paths (`/pujas/:slug/`, `/pandit-in/:city/`, `/guides/`) that are pre-rendered at build time.

Details: [TRANSFER_HANDOVER.md](TRANSFER_HANDOVER.md) §3–5.

## Supabase Backend

Supabase is used for:

- PostgreSQL database (business rules are enforced by triggers and RLS)
- Authentication
- Row Level Security (RLS)
- Storage (`pandit-photos` bucket)
- Realtime
- Edge Functions (`supabase/functions/`: Razorpay, not deployed)

Database files are in `supabase/`.

- **The live database was built by hand in the SQL Editor.** Its migration history is empty, so the files in `supabase/migrations/` do **not** tell you what is applied.
- **Never run `supabase db push` against the live project.**
- The real migration status, schema inventory and rebuild order are in [supabase/manual/DATABASE_HANDOVER.md](supabase/manual/DATABASE_HANDOVER.md).

Review every SQL file before executing it against the live database. Do not blindly execute proposed migrations or rollback scripts.

**Note:** the schema snapshots in `supabase/manual/` are for reference and are not a database backup. Backups: [supabase/manual/BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md).

## Backend Architecture

The frontend connects to Supabase using `@supabase/supabase-js`. There is no separate Node.js/Express server. Server-side logic lives in Postgres functions and triggers, plus the Edge Functions in `supabase/functions/`.

## Deployment

The production website, https://puja-now.vercel.app, is hosted on Vercel.

To deploy:

1. Import this repository into Vercel.
2. Configure the environment variables (`VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, `VITE_SITE_URL`).
3. Set the build command to `npm run build`.
4. Set the output directory to `dist`.
5. Deploy. `vercel.json` provides the SPA rewrite and trailing-slash settings.

Notes:
- Environment variables are baked in at build time; redeploy after changing them.
- Database changes are never deployed automatically.

## Security

- Never commit `.env` files (`.env`, `.env.local`), `.vercel/` or `supabase/.temp/`. These are git-ignored.
- Never expose Supabase service-role keys.
- Never commit database passwords, access tokens or payment gateway secrets.
- Do not upload private customer or Pandit data, or database dumps, to GitHub.
- Maintain appropriate RLS policies.
- Share access through authorized GitHub, Supabase and Vercel invitations.

## Important Handover Note

GitHub source code does not automatically transfer:

- Live Supabase database records
- Authentication users
- Storage objects
- Supabase project ownership
- Vercel project ownership
- Environment secrets

These require separate authorized access and transfer procedures; see [TRANSFER_HANDOVER.md](TRANSFER_HANDOVER.md) §2 and [supabase/manual/BACKUP_RESTORE_GUIDE.md](supabase/manual/BACKUP_RESTORE_GUIDE.md).

## Repository

https://github.com/Manya1201s/PujaNow

(An earlier README pointed to `https://github.com/ESTROCtech/astropandit`, which is still configured locally as the `estroc` remote. Its relationship to this repository is not documented.)
