# YourPlacement setup guide

## Local development

Use Node.js 24 LTS or a supported newer release and run `npm ci`. Copy `.env.example` to `.env.local` and use the project URL and publishable key for a disposable Supabase project. The legacy anon key also works. Vite embeds public environment variables in the client bundle. Keep service-role keys, secret keys, Google client secrets, and SMTP credentials in the services that use them.

Run `npm run dev` and open `http://localhost:5173`. A different host or port needs its own callback entry.

## Restore hosted Auth connectivity

The current workspace points to `https://xobqesudzcaclkgpkvlm.supabase.co`. Chrome failed to resolve this hostname while submitting password login, and public DNS returned `NXDOMAIN`.

1. Open the [configured project in Supabase](https://supabase.com/dashboard/project/xobqesudzcaclkgpkvlm) and check the correct organization. If the project is paused, select **Resume project** and wait until the dashboard shows it is active. If the project reference belongs to a different project, select the active project that contains YourPlacement's users and data. If the project is absent in the correct organization, confirm what happened to it with the project owner before switching the app to a replacement database. [Supabase project pausing guide](https://supabase.com/docs/guides/platform/free-project-pausing)
2. In the intended active project's **Connect** dialog, copy its **Project URL** and **publishable key**. Put both values in `.env.local` as `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`. Restart Vite from the repository root. If the failing app is deployed, set the same variables in the host's build environment and rebuild so the deployment uses them. The frontend needs only the public key. [Supabase API keys guide](https://supabase.com/docs/guides/getting-started/api-keys)
3. Confirm the hostname resolves again and retry email/password sign-in with a confirmed test account. For local confirmation and recovery, add `http://localhost:5173/auth/callback` under **Authentication → URL Configuration → Redirect URLs**. For a hosted frontend, use its actual HTTPS origin followed by `/auth/callback`. Follow the email setup below and verify login, dashboard access, refresh, and logout before moving on to Google.

For the Google setup after password sign-in is verified, copy the **Supabase callback URL** from the active project's Google provider settings into Google's **Authorized redirect URIs**. If this same project is restored and uses the standard Supabase domain, that URL is `https://xobqesudzcaclkgpkvlm.supabase.co/auth/v1/callback`. For a replacement project or Auth custom domain, use the callback Supabase displays for that project. Keep the Google client secret in the Supabase Dashboard. [Supabase Google sign-in guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)

## Database setup

1. Use a fresh staging project or local Supabase stack for integration verification. The SQL in `supabase/migrations` is ordered by its unique version prefix. Run every SQL migration in that order. For a fresh dashboard-managed project, execute each whole file in the SQL Editor in order. For a CLI-managed database, review the target and the CLI migration list before applying the files.
2. For an existing database, compare schema and migration history before applying anything. The first four version prefixes were all `20261115` in the old checkout. Their SQL is byte-for-byte unchanged. Map each old SQL file to its new prefix, then check the tables, functions, policies and seed catalog in staging. If existing migration history is tracked by the CLI, an operator can mark only the verified equivalent versions applied with `supabase migration repair <version> --status applied`. Reconcile an obsolete `20261115` ledger entry only after checking that it belongs to these files. Projects that ran SQL manually may have no corresponding ledger entries. [Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations) and [CLI migration repair](https://supabase.com/docs/reference/cli/supabase-migration-repair).
3. Apply the remaining files in order after verifying the prerequisites. Use a staging copy to check the upgrade path. This change adds tables, views, policies, functions and indexes and preserves existing student rows. No production database was accessed during implementation.

| Prior SQL file | New version |
| --- | --- |
| `20261115_create_profiles.sql` | `20261115110000` |
| `20261115_create_student_dashboard.sql` | `20261115120000` |
| `20261115_create_batch_management.sql` | `20261115130000` |
| `20261115_create_secure_question_practice.sql` | `20261115140000` |

The seed data creates a starting catalog. Publish the actual lessons, hiring content, and questions through the admin console. Test with two different student accounts and a dedicated administrator.

### Upgrade the admin panel on an existing Supabase project

1. Open **SQL Editor** in the project configured by `VITE_SUPABASE_URL` and run [admin_migration_inventory.sql](supabase/verification/admin_migration_inventory.sql) as `postgres`. Compare the ledger and the schema checks. An absent version can mean an earlier SQL Editor run was never recorded. Treat a mixture of present and absent checks within a migration, or a ledger entry with missing schema, as a discrepancy to reconcile against the actual SQL before running that file. For `160000` and `170000`, compare the function definitions if the ledger is inconclusive. `200000` replaces both definitions.
2. Confirm a current backup and use a staging restore to rehearse the pending files in the order below. Compare counts and representative records for Auth accounts, questions, assessment attempts, profiles, enrollments, lesson progress, and practice attempts before and after. The admin migrations add schema, grants, policies, and functions. They have no top-level statements that delete or replace those records. [Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations)

| Order | File | When to apply |
| --- | --- | --- |
| 1 | `20261115110000_create_profiles.sql` through `20261115140000_create_secure_question_practice.sql` | Verify the four legacy prerequisites. On an existing project with these objects already present, skip the equivalent files. The old batch file contains seed inserts and a slug backfill. |
| 2 | `20261115160000_restore_practice_attempts.sql` | Run if the function is missing and has not already been superseded. |
| 3 | `20261115170000_restore_non_coding_practice_attempts.sql` | Run if the function is missing and has not already been superseded. |
| 4 | [20261115180000_admin_and_data_integrity.sql](supabase/migrations/20261115180000_admin_and_data_integrity.sql) | Required for admin question management, student management, and the audit log. |
| 5 | [20261115190000_mock_assessments.sql](supabase/migrations/20261115190000_mock_assessments.sql) | Required for `admin_overview()` and assessment management. Depends on step 4. |
| 6 | [20261115200000_practice_active_account.sql](supabase/migrations/20261115200000_practice_active_account.sql) | Required so an admin suspension also blocks existing sessions from using the practice RPCs. Depends on `active_student()` from step 4. |

The inventory also covers `20261115210000_profile_and_progress.sql` (profile creation trigger, enrollment progress and review auditing), `20261115220000_coding_worker.sql` (coding worker), and `20261115230000_batch_practice_reviews.sql` (student review batching). They are outside this admin-only rollout. The existing review RPC in secure practice remains available to administrators.

3. In the live SQL Editor, use a separate run per verified pending file. Paste `begin;` and `set local lock_timeout = '5s';` first, paste the **entire file** after those statements, then append `commit;` and run the full selection together. Confirm success before proceeding to the next file. On an error, stop and check the reported statement against the live catalog before retrying. Record the filenames that committed. SQL Editor runs do not record CLI migration versions automatically. If the project uses the CLI ledger, reconcile verified applied versions before a future CLI deployment. [Supabase migration history](https://supabase.com/docs/guides/deployment/database-migrations)
4. Re-run the inventory and run [admin_permissions.sql](supabase/verification/admin_permissions.sql) as `postgres`. It uses an existing active admin and student to check the effective database roles, required grants, RLS, dashboard metrics, student directory, audit log, assessment results, and question columns. If the database checks pass but the API still reports stale schema, run `notify pgrst, 'reload schema';` in SQL Editor. [Supabase schema cache refresh](https://supabase.com/kb/troubleshooting/refresh-postgrest-schema)
5. Sign in at `/admin/login` and confirm the dashboard metrics, Questions, Users, Assessments, and Settings load. Exercise question creation, editing, CSV import and archival with a staging draft. In a separate student session, confirm that student sign-in still works and `/admin/questions` shows **Administrator access required**.

## Email authentication and recovery

1. In Supabase **Authentication → Sign In / Providers**, enable Email and **Confirm email**. Set the password minimum to at least eight characters. Configure the production SMTP provider and verify sending-domain DNS, delivery, token expiry, and rate limits.
2. In **Authentication → URL Configuration**, set **Site URL** to the production HTTPS origin. Add `http://localhost:5173/auth/callback` and `https://your-domain.example/auth/callback` as exact redirect URLs. Add staging origins separately.
3. In **Authentication → Email Templates**, retain the Supabase confirmation and recovery links that use `{{ .ConfirmationURL }}`, or configure equivalent provider links that return a PKCE code to the configured callback. Open the email in the same browser profile and application origin used to request it so the browser can retrieve the verifier. Try a real registration, confirmation, sign-in, reset, and sign-out on staging. [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords), [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls), and [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow).

## Google OAuth

1. In Google Cloud Console, configure the OAuth consent screen under **Google Auth Platform**. Add test users if the app is in testing. Create a **Web application** OAuth client under **Clients**.
2. In Supabase **Authentication → Sign In / Providers → Google**, copy the provider callback URL. For a hosted project this is usually `https://<project-ref>.supabase.co/auth/v1/callback`. Add this exact value to the Google client’s **Authorized redirect URIs**. The application callback in the previous section belongs in Supabase’s redirect list.
3. Paste the Google web client ID and secret into the Supabase Google provider and enable it. Use the hosted Auth callback shown by Supabase if a custom domain is configured. Test initial and returning sign-in, cancellation, and return to a protected student route using a staging account. [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Provision an administrator

1. In the Supabase SQL Editor for the project the app uses, check for existing administrators. This query returns no rows if no account has been assigned the role.

```sql
select r.user_id, u.email, u.email_confirmed_at, u.banned_until, r.assigned_at
from public.user_roles as r
join auth.users as u on u.id = r.user_id
where r.role = 'admin'
order by r.assigned_at;
```

2. Check the target schema and migration history before deploying the admin panel. `20261115180000_admin_and_data_integrity.sql` supplies question management and the audit log. `20261115190000_mock_assessments.sql` supplies `admin_overview()`, which the dashboard calls. Follow the existing-database procedure above to test and apply pending migrations in order.
3. If the admin query returns no rows, create a dedicated email/password account in **Authentication → Users → Add user**. Use a staff-controlled mailbox and a unique password stored in a password manager. Verify ownership and confirm the email before assigning access, then copy the user's UUID from the dashboard. [Supabase Auth users](https://supabase.com/docs/guides/auth/users)
4. As a trusted database operator, replace the UUID placeholder below and run the statement in the SQL Editor. It returns one row when it assigns a new role. Zero rows means the UUID did not match an eligible account or the account already had a role. Run the first query again to confirm the assignment.

```sql
insert into public.user_roles (user_id, role)
select id, 'admin'
from auth.users
where id = '<confirmed-admin-user-uuid>'::uuid
  and email_confirmed_at is not null
  and is_anonymous is not true
  and (banned_until is null or banned_until <= now())
on conflict (user_id) do nothing
returning user_id, role;
```

5. In a separate browser profile, sign in at `http://localhost:5173/admin/login` or at `/admin/login` on the deployed app. Confirm that the browser opens `/admin/dashboard` and loads the metrics and audit log. In staging, open **Questions**, create an unpublished draft, find it, edit it, and archive it.
6. In a student session, open `/admin/questions` directly and confirm that the app shows **Administrator access required**. In the staging Data API, use the student's access token to confirm that `has_content_role('admin')` returns false and that `admin_save_question` denies the operation.

## Hosting and verification

Build with `npm run build` and serve `dist/` over HTTPS. Configure the host to serve `index.html` for application routes such as `/auth/callback`, `/admin/questions`, and `/assessments/:id`. Serve static assets directly. Set a content security policy that allows the staging or production Supabase origin in `connect-src` for API requests, and check it against the built site. Test direct page loads and email callbacks on the actual host.

```sh
npm run lint
npm run typecheck
npm run build
npm test
npm run test:e2e
```

The browser test uses an installed Google Chrome. Set `TEST_BROWSER_EXECUTABLE` to another Chromium executable if needed. The test intercepts Supabase calls and does not need a Supabase project or credentials. Run both suites before staging and repeat the checklist in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) against staging.

## Stabilization verification

### Pending hosted migrations and practice-review repair

Back up the hosted project and restore that backup to staging before applying pending migrations. Apply them in this order: `20261115210000_profile_and_progress.sql`, `20261115220000_coding_worker.sql`, `20261115230000_batch_practice_reviews.sql`, then `20261115240000_assessment_builder.sql`. Migration 23000 defines the `public.get_practice_reviews(attempt_ids uuid[])` RPC used by the practice page; it grants only `authenticated` execution and explicitly requests a PostgREST schema-cache reload.

After migration 23000, run the read-only inventory and verify the function signature and permission:

```sql
select to_regprocedure('public.get_practice_reviews(uuid[])') as function_signature,
  has_function_privilege('authenticated', 'public.get_practice_reviews(uuid[])', 'EXECUTE') as authenticated_can_execute;
```

Then test as student A with only student A's attempt IDs and confirm that student B's IDs produce no rows. The client preserves a successful submission before loading review details and falls back to the existing ownership-checked single-review RPC only when the batch RPC is absent from the PostgREST cache.

### Reconcile a staging upgrade

Restore a backup into a separate staging database. Run [the read-only fingerprint query](supabase/verification/legacy_migrations.sql). A true row means the named schema objects exist. Compare their definitions, constraints, grants, policies, and legacy seed data to the unchanged SQL before recording the version as applied. Review migration ledger entries separately with the CLI or in the SQL Editor. Where a version is established, mark that version applied individually. If the old shared `20261115` ledger entry represents these same scripts, mark it reverted using migration repair after the four new version entries are established. Migration repair edits the ledger. The legacy SQL need not be reapplied. Run the later migrations on the restored staging database and compare representative profile, lesson, enrollment, practice, and mock results before and after. [Supabase migration guide](https://supabase.com/docs/guides/deployment/database-migrations) and [CLI migration repair](https://supabase.com/docs/reference/cli/supabase-migration-repair).

The repository has an isolated upgrade fixture test. Run `npm test` for embedded PostgreSQL. To use native PostgreSQL, initialize a disposable loopback server with a `placement_fixture` login that can create databases and roles. Set `TEST_NATIVE_POSTGRES_URL` to that server's `postgres` maintenance database at `127.0.0.1` and run `npm test`. The suite manages only the randomly named test databases it creates.

### Run staging browser and email acceptance

1. Apply migrations to a disposable Supabase project. In **Authentication → URL Configuration**, add `http://127.0.0.1:5179/auth/callback` and allowed staging callback URLs. Set the **Site URL** to the staging frontend. For Google, use the Google Console redirect URI shown by that specific Supabase project's provider settings and enable the provider in Supabase. From the staging frontend test initial Google consent, returning login, cancellation, and return to a protected route. [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).
2. Enable **Confirm email** in the staged Email provider. In **Authentication → SMTP Settings**, set the staging SMTP host, port, username, password, and sender address. For the automated suite, use a disposable Mailpit instance reachable by the staging Auth server over SMTP and by the tester over its authenticated/private HTTP access. Keep the verification/recovery email templates using `{{ .ConfirmationURL }}`. For provider deliverability, separately use a real mailbox and the staged sender domain. [Supabase SMTP](https://supabase.com/docs/guides/auth/auth-smtp).
3. Provision the dedicated staging admin as described above. Set these environment variables in the invoking shell and run `npm run test:live`. The suite generates its own accounts and catalog fixtures. It writes test data, so point it to the disposable project.

| Variable | Value |
| --- | --- |
| `TEST_LIVE_ALLOW_WRITES` | `isolated-test-project` |
| `TEST_LIVE_SUPABASE_URL` | Staging Supabase URL |
| `TEST_LIVE_SUPABASE_ANON_KEY` | Staging publishable or legacy anon key |
| `TEST_LIVE_ADMIN_EMAIL`, `TEST_LIVE_ADMIN_PASSWORD` | Dedicated staging administrator credentials |
| `TEST_LIVE_MAILPIT_URL` | Mailpit HTTP origin |
| `TEST_LIVE_APP_PORT` | Optional local frontend port, defaults to `5179` |

### Provision the coding worker

Use a dedicated Linux host or VM for one worker and its Docker daemon. Install Docker Engine, cgroup memory/PID/CPU quota support, and gVisor as Docker runtime `runsc`. Pull and verify an official Node.js 24 Debian Bookworm Slim image on that host. Set `CODING_IMAGE` to its digest-qualified repository reference (for example `node@sha256:<verified-digest>`). The image needs GNU `/usr/bin/timeout` and `/usr/local/bin/node`. The worker requires a pre-pulled image and runs it with networking disabled. [gVisor installation](https://gvisor.dev/docs/user_guide/install/), [gVisor Docker quick start](https://gvisor.dev/docs/user_guide/quick_start/docker/), and [Docker resource constraints](https://docs.docker.com/engine/containers/resource_constraints/).

After applying the database migration, use a trusted PostgreSQL session to create a limited login and set its password interactively. The migration creates the `placement_judge` group with access to the two worker functions.

```sql
create role placement_judge_login login inherit;
grant placement_judge to placement_judge_login;
```

In `psql`, run `\password placement_judge_login`. Store the resulting connection URL with the worker deployment, using the staged direct PostgreSQL endpoint and `sslmode=verify-full`. Supply the CA via the PostgreSQL connection configuration if required by the provider. Set the URL in `CODING_DATABASE_URL` and keep it out of browser configuration. If using a dedicated non-default Docker daemon socket or binary, set the absolute Linux paths in `CODING_DOCKER_SOCKET` and `CODING_DOCKER_BINARY`.

Install dependencies with `npm ci` on the worker host. Run the following preflight and isolation tests before enabling the worker. The second command runs fixed, trusted test programs inside the configured sandbox and verifies isolation, limits, and classification.

```sh
npm run coding:worker -- --preflight
TEST_CODING_SANDBOX=1 npm run test:sandbox
npm run coding:worker
```

For continuous operation, run the worker under a supervisor with restart delays and cleanup after termination. On a dedicated default Docker daemon, a systemd `ExecStopPost` can remove only labeled worker containers using `/usr/bin/docker container ls -aq --filter label=com.yourplacement.coding-sandbox=true | /usr/bin/xargs -r /usr/bin/docker container rm --force`. Run the pipeline through a shell and point both Docker calls to the worker's configured socket if it differs from the default. Keep one worker per daemon for this cleanup scope. The interface reports the runner offline unless it receives a recent worker heartbeat. To verify a full staging run, publish a coding question with sample and hidden cases, submit a JavaScript solution, verify the verdict, and confirm the accepted problem appears once on the dashboard.
