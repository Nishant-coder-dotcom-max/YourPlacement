# Verification and production readiness

## Prior implementation checks

| Check | Result | Scope |
| --- | --- | --- |
| `npm ci` | Passed | Clean install from the checked-in lockfile. |
| `npm run lint` | Passed | No warnings reported. |
| `npm run typecheck` | Passed | TypeScript project build with strict application checking. |
| `npm run build` | Passed | Largest JavaScript chunk is about 490 kB minified and 143 kB gzipped, down from 541 kB and 154 kB at baseline. No chunk-size warning. |
| `npm test` | Passed, 3 tests | Two unit tests cover redirects and CSV. One integration test applies all migrations to embedded PostgreSQL and exercises role permissions, profile ownership, practice review, enrollment progress, question CRUD, CSV preview and rollback, account suspension, audit protection and assessment scoring. It checks that answers saved before expiry survive submission after expiry and that prior question edits do not change an attempt. |
| `npm run test:e2e` | Passed, 1 browser scenario | Real Chrome with mocked Supabase calls. Covers mobile, tablet and desktop widths, protected navigation, admin access, signup validation, invalid credentials, profile network errors, recovery, Google PKCE, session persistence, assessment submission and route smoke checks. |
| `npm audit --audit-level=high` | Passed | The npm registry reported zero known findings during the check. |

The test database exercises PostgreSQL without contacting a hosted Supabase project. Browser checks exercise the client with mocked network responses. No live browser verification, database mutation, deployment or push was performed.

## Staging acceptance

1. Apply the migrations to a fresh Supabase project and verify an upgrade on a representative staging copy. Compare role and policy grants as well as row counts before and after. Confirm that Auth profile creation succeeds and that the Data API sees the new tables, constraints, views and RPCs.
2. Configure allowed callback URLs, Google, SMTP and confirmation behavior. Use real emails to verify new registration, existing Google identity linking, expired and cancelled callbacks, reset, session refresh, logout and password change.
3. Provision a dedicated admin and two students. Verify role denial through both the UI and the Data API, audit visibility, student data isolation and immediate application access revocation after suspension. Check Supabase Auth login and refresh while suspended.
4. On staging, create and publish one company, job role, recruitment round, batch, topic, lesson, question of each supported type and a mock assessment. Exercise validated CSV import, duplicate handling, manual review, scoring, reopening completed results and restricted batch availability. Verify that an answer change after a student starts does not alter that attempt.
5. Confirm direct routes on the chosen host, test with production-style content at mobile and desktop widths, and review detailed database plans and error rates with realistic volumes. Confirm that backups and migration rollback procedures are available before a production rollout.

The admin console and student flows are implemented in the workspace. Production readiness is pending the staging checks and external configuration listed above. [Setup guide](SETUP_GUIDE.md) and [audit findings](AUDIT_REPORT.md).

## Stabilization results

### Hosted migration gate

The batch practice-review RPC is not available until `20261115230000_batch_practice_reviews.sql` is applied. Before production release, verify its `uuid[]` signature, `authenticated` execute grant, PostgREST visibility, own-attempt access, and cross-student denial. Apply the remaining migrations in numerical order from 21000 through 24000 on staging before the hosted project. Keep coding execution disabled until the worker sandbox acceptance tests pass.

| Check | Result |
| --- | --- |
| Lint, strict TypeScript, Vite build | Passed. Largest JavaScript chunk is 490.04 kB minified and 142.56 kB gzipped. |
| `npm test` | Five passed and one skipped. Covers clean migrations, legacy upgrade, policies, coding queue ownership and leases, request retries, retained legacy data, CSV, redirects, and the worker command policy. The skipped test requires a working Linux/gVisor runtime. |
| Native PostgreSQL 18.7 | The isolated clean and upgrade fixtures passed. Existing profiles, enrollments, lesson completions, practice responses, and assessment scores matched their pre-upgrade values. |
| `npm run test:e2e` | Passed in Chrome with mocked HTTP responses, including Google PKCE, mobile controls, and the coding editor’s queued-to-accepted flow. |
| Local GoTrue 2.199.0, PostgREST 14.18, PostgreSQL and Mailpit | Real Auth, SMTP and Data API calls reached email signup/confirmation, browser session persistence, refresh-token rotation, recovery and subsequent password sign-in, admin catalogue writes, question preview/import/archive/delete, student access denials, enrollment, lesson persistence, four automatic practice modes, descriptive review, assessment submission and score persistence, and suspension/restoration. The browser scenario stopped at its final admin navigation selector. That selector was corrected. A subsequent local run could not initialize the fixture after the host’s system drive ran out of space and WSL began reporting I/O errors. |
| `npm audit --audit-level=high` | Passed, zero vulnerabilities reported. |

### Remaining external acceptance

- The Supabase project URL already present in `.env.local` returned DNS `ENOTFOUND`. The Google provider, hosted SMTP delivery, and hosted Auth session behavior remain unverified. No staging URL or staging account credentials were available.
- The migration ledger was reconciled only inside a disposable fixture. Verify and reconcile the intended hosted staging ledger using the read-only query and the steps in [SETUP_GUIDE.md](SETUP_GUIDE.md).
- Run the full real-backend staging browser suite with its corrected admin selector and verify the final migrations there. A hosted run needs the SMTP capture mailbox and authorized fixture credentials described in the guide.
- Provision a dedicated gVisor runner and pass its isolation tests before taking student jobs. The checked-in sandbox policy, queue, and UI were verified locally. Actual container execution remains unverified.
- No production database, deployment, or Git remote was modified.
