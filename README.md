# PujaNow

PujaNow is an online Pandit booking marketplace that connects customers with verified Pandits for religious ceremonies and pujas.

## Technology Stack

- React 18
- TypeScript
- Vite
- Tailwind CSS
- Supabase
- PostgreSQL
- Lucide React

## Features

- Customer, Pandit and Admin portals
- Pandit discovery and booking
- Puja packages and pricing
- City-based Pandit availability
- Booking and payment management
- Puja guides and Samagri discovery
- Supabase authentication and database integration

## Getting Started

### Prerequisites

- Node.js (LTS recommended)
- npm
- Git
- Access to the PujaNow Supabase project

### 1. Clone the repository

```bash
git clone https://github.com/ESTROCtech/astropandit.git
cd astropandit
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the project root:

```env
VITE_SUPABASE_URL=
VITE_SUPABASE_ANON_KEY=
VITE_SITE_URL=https://puja-now.vercel.app
```

Obtain the Supabase URL and public anon/publishable key from the authorized project dashboard.

Never expose service-role keys, database passwords or Razorpay secret keys.

### 4. Run locally

```bash
npm run dev
```

## Available Scripts

| Command | Description |
|---|---|
| `npm run dev` | Start development server |
| `npm run build` | Build production application and prerender SEO pages |
| `npm run preview` | Preview production build |
| `npm run lint` | Run ESLint |
| `npm run typecheck` | Run TypeScript checks |

## Supabase Backend

Supabase is used for:

- PostgreSQL database
- Authentication
- Row Level Security (RLS)
- Storage
- Backend services and Edge Functions

Database-related files and migrations are available in the `supabase/` directory.

Review every SQL migration before executing it against the live database. Do not blindly execute proposed migrations or rollback scripts.

**Note:** The schema snapshot is for reference and is not a complete production database backup.

## Backend Architecture

The frontend connects to Supabase using `@supabase/supabase-js`. There is no separate Node.js/Express server configured in the current package scripts.

Check `supabase/functions/` for Edge Functions.

## Deployment

Production website: https://puja-now.vercel.app

The frontend is hosted on Vercel.

For deployment:

1. Import this repository into Vercel.
2. Configure the required environment variables.
3. Set build command to `npm run build`.
4. Set output directory to `dist`.
5. Deploy.

## Security

- Never commit `.env` files.
- Never expose Supabase service-role keys.
- Never commit database passwords or payment gateway secrets.
- Do not upload private customer or Pandit data.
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

These require separate authorized access and transfer procedures.

## Repository

https://github.com/ESTROCtech/astropandit
