# PlacementGuide

PlacementGuide is a focused EdTech platform for Indian college students preparing for campus placements.

## Phase 1 status

This phase establishes the React, TypeScript, Vite, Tailwind CSS, React Router, and Lucide foundation. It includes a responsive landing page, reusable layout and form components, company and preparation-track sections, plus login and registration interface previews. Authentication, Supabase, profiles, dashboards, and learning features are intentionally deferred to later phases.

## Run locally

```bash
npm install
npm run dev
```

Run a production check with:

```bash
npm run build
npm run lint
```

## Folder structure

```text
src/
  components/
    auth/         Shared authentication-screen composition
    layout/       Shared site header and footer
    ui/           Reusable buttons and form primitives
  pages/          Route-level public pages
  assets/         Static application assets
  App.tsx         Route composition
  main.tsx        React entry point
  index.css       Tailwind theme tokens and global styles
```

## Planned architecture

- `src/features/auth`: Supabase authentication, onboarding, protected routes (Phase 2)
- `src/features/profile`: student profile views and forms (Phase 2)
- `src/features/batches`, `companies`, `assessments`, `coding`, `admin`: domain modules, added only in their respective phases
- `src/lib`: Supabase client, API adapters, validation, and shared utilities; no secret keys will be committed
- `supabase/migrations`: PostgreSQL schema, RLS policies, and database functions when Supabase is introduced

## External setup

## Supabase and Google OAuth setup

1. Create a Supabase project, then run the migrations in order in its SQL Editor: [profiles](supabase/migrations/20261115_create_profiles.sql), [student dashboard](supabase/migrations/20261115_create_student_dashboard.sql), and [batch management](supabase/migrations/20261115_create_batch_management.sql).
2. In Supabase **Authentication → Providers**, enable Google and paste a Google OAuth client ID and client secret. The client secret belongs only in the Supabase dashboard—never in this repository or browser app.
3. In Google Cloud Console, add the Supabase callback URL shown in the Google provider settings to **Authorized redirect URIs**.
4. In Supabase **Authentication → URL Configuration**, add `http://localhost:5173/dashboard` as a redirect URL for local development. Add your production `/dashboard` URL before deploying.
5. Copy `.env.example` to `.env.local`, then supply only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from Supabase's API settings. The anon key is designed for browser use; do not add a service-role key to any `VITE_` variable.

The app persists sessions through Supabase Auth's browser storage and refreshes the access token automatically. `/dashboard` and `/profile` are protected routes. A first-time Google user is sent to the dashboard, where they can complete their student profile.

## Phase 4 batch management

The batch management migration adds the normalized learning catalogue (`companies`, `company_roles`, `recruitment_stages`, `topics`, `batch_topics`, `lessons`, and `questions`) plus student-owned `lesson_progress`. It extends the existing `batches` and `enrollments` tables.

The migration includes a clearly marked sample catalogue containing the four common batches and the supported company names. It does not add student statistics, lessons, questions, hiring roles, or recruitment stages. Publish real content through a future content/admin workflow before using it in production.

Student enrollment and lesson completion are protected with RLS. Batch progress is recalculated in PostgreSQL after a lesson completion changes; the browser never writes progress percentages. Apply the migration before using `/batches` or `/companies`.
