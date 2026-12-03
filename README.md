# 24 Little Moments – Baby's First Christmas

A private, luxury-minimalist digital Advent Calendar dedicated to a baby's first Christmas. Every day in December, family members can unwrap a numbered calendar door to discover a baby photograph in an heirloom Polaroid presentation alongside a personalized note.

## Features

- **Public Advent Calendar**: 24 responsive doors with subtle seasonal motifs, gentle golden illumination on today's door, door-opening animation, Polaroid presentation, fullscreen lightbox, live countdown to December 25, optional snowfall, and a Web Audio music-box lullaby.
- **Our Little Memories Gallery**: Chronological memory wall displaying only unlocked and published photographs.
- **Private Parent Studio (`/admin`)**:
  - Dashboard overview with completion progress and day counts.
  - 24-day management grid with status filters (`Empty`, `Draft`, `Scheduled`, `Published`).
  - Single & Bulk multi-photo uploader with client preview, day mapping (`Photo 1 -> Day 1`), duplicate detection, server-side optimization & thumbnail generation (`sharp`), and upload progress tracking.
  - Daily content editor and dedicated message manager.
  - Settings & privacy controls with live preview before saving.
- **Security & Date Enforcement**:
  - Server-side date unlocking in the configured timezone (default `Europe/Bucharest`). Future photographs and messages are never exposed via API responses or database queries.
  - Private media delivery via short-lived signed URLs.
  - Optional Family Access modes: `Public`, `Family Passphrase`, or revocable `Private Invitation Links`.
  - Search engine indexing disabled (`noindex, nofollow`).

---

## Tech Stack

- **Frontend**: React 19, TypeScript, Tailwind CSS v4, Motion, Lucide Icons
- **Backend**: Node.js, Express, Multer, Sharp
- **Database & Storage**: Supabase (PostgreSQL, Auth, Private Storage, RLS) with an automatic built-in Local Persistent Vault (`.data/`) fallback when Supabase environment variables are not yet configured.

---

## 1. Local Installation

```bash
npm install
cp .env.example .env
npm run dev
```

The application starts on `http://localhost:3000`.

---

## 2. Environment Variables

Configure these variables in `.env` (or in your hosting provider's Secrets panel):

| Variable | Scope | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_ADVENT_SUPABASE_URL` | Client & Server | Your Supabase Project URL |
| `NEXT_PUBLIC_ADVENT_SUPABASE_ANON_KEY` | Client | Your Supabase `anon` public key |
| `ADVENT_SUPABASE_PUBLISHABLE_KEY` | Client | Optional Supabase publishable key |
| `ADVENT_SUPABASE_SERVICE_ROLE_KEY` | Server Only | Supabase `service_role` key (never expose in frontend) |
| `ADVENT_SUPABASE_SECRET_KEY` | Server Only | Optional Supabase secret key (server-side fallback) |
| `ADVENT_SUPABASE_JWT_SECRET` | Server Only | JWT signing secret used for session & signed media tokens |
| `ADVENT_POSTGRES_URL` | Server Only | Pooled PostgreSQL connection URL |
| `ADVENT_POSTGRES_URL_NON_POOLING` | Server Only | Direct PostgreSQL connection URL for migrations |
| `SUPABASE_STORAGE_BUCKET` | Server Only | Private storage bucket name (default: `advent-photos`) |
| `ADMIN_EMAIL` | Server Only | Optional pre-configured admin login email |
| `ADMIN_PASSWORD` | Server Only | Optional pre-configured admin login password |
| `SESSION_SECRET` | Server Only | Optional override secret for signing session & media tokens |

> **First-Run Setup**: If `SUPABASE_URL` and `ADMIN_EMAIL` are left blank, visiting `/admin` presents a one-time **Create Admin Account** screen so you can securely claim your calendar immediately.

---

## 3. Supabase Setup & Database Migrations

1. Create a new project at [supabase.com](https://supabase.com).
2. Open the **SQL Editor** in your Supabase Dashboard and run `supabase/migrations/004_complete_schema_and_sync.sql` (or run `001` through `004` in order):
   - `001_initial_schema.sql` — Creates `profiles`, `calendars`, `calendar_days`, `settings`, `invitation_links`, indexes, and `updated_at` triggers.
   - `002_rls_policies.sql` — Enables Row Level Security and ensures public visitors can only query unlocked rows whose `scheduled_date <= current date in timezone`.
   - `003_storage_buckets.sql` — Creates the private `advent-photos` storage bucket (`public = false`) and admin-only storage policies.
   - `004_complete_schema_and_sync.sql` — Idempotent full-schema sync adding `sync_calendar_days`, `handle_new_user` auth trigger, `promote_admin_by_email`, column-level protection on `family_password_hash`, `public_calendar_view`, and initial 24-day seed.

### Storage Bucket Verification
Verify in **Storage -> Buckets** that `advent-photos` exists and is marked **Private** (not public). All photographs are served exclusively via short-lived signed URLs.

---

## 4. Creating the Initial Admin Account in Supabase

Public sign-ups should remain disabled for this private family application:

1. In Supabase Dashboard, go to **Authentication -> Providers -> Email** and disable public sign-ups (or manage users strictly from the dashboard).
2. Go to **Authentication -> Users -> Add User** and create your parent administrator email and password.
3. Promote the user to administrator in the SQL Editor:

```sql
SELECT public.promote_admin_by_email('parent@example.com');
```

---

## 5. Production Build & Deployment

```bash
npm run build
npm start
```

The Express server listens on port `3000` (`0.0.0.0`) and serves both the `/api/*` backend and the compiled production `dist/` bundle.
