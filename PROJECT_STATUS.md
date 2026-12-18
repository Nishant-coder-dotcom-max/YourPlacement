# YourPlacement project status

| Milestone | Status |
| --- | --- |
| Baseline and audit | Recorded the initial build, lint findings, auth gaps, privilege exposure and migration conflicts. |
| Authentication | Implemented email/password, same-browser email confirmation and recovery, Google PKCE callback, student route protection and administrator login. |
| Student workflows | Preserved existing catalogue paths and practice types. Added company search, batch filters, linked mocks and profile retry handling. |
| Database and admin | Added ordered migrations, enrollment write restrictions, profile initialization, audit logging, role-checked screens and operations, question CSV workflow, account management and assessment scoring. |
| UI and performance | Added route splitting, mobile nav/accessibility fixes and paging on larger new views. |
| Verification | Executed local checks listed in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Hosted checks are pending. |
| Interview readiness | Added typed interview service and conversation contracts. |

## Resume from here

1. Follow the database workflow in [SETUP_GUIDE.md](SETUP_GUIDE.md) with an isolated staging Supabase project. Establish which legacy migrations are already present before testing the upgrade path.
2. Configure Google and SMTP, provision separate admin and student accounts, and run the hosted verification checklist. No production changes or deploy approval has been given.
3. Use [AUDIT_REPORT.md](AUDIT_REPORT.md) for remaining feature and scale work. Priority after staging is publishing representative content, verifying every practice type through the Data API, and confirming real delivery, session refresh and account suspension.

## Stabilization follow-up

- The raw UUID/JSON mock-assessment form has been replaced in the admin route with the database-backed assessment builder. It requires migration `20261115240000_assessment_builder.sql` before publishing an assessment.
- The pending 24000 migration had an ambiguous PL/pgSQL variable in `validate_mock_responses`; it is corrected locally and must be staged before hosted application.
- The PGlite fixture allocation failure remains unresolved; do not treat the full automated database suite as passing until it is rerun against healthy native PostgreSQL or a repaired PGlite environment.

- Native PostgreSQL 18.7 verified the legacy upgrade in a separate fixture database, including existing profile, enrollment, lesson, practice, and assessment rows.
- A local GoTrue/PostgREST/Mailpit run verified the functional browser and API flows listed in the readiness report. A hosted staging rerun remains necessary.
- The JavaScript worker and queue are implemented. Run the dedicated Linux/gVisor preflight and resource-limit tests before enabling the worker.
- The configured hosted Supabase hostname could not be resolved from this workspace. An operator still needs to supply the isolated staging configuration and reconcile that staging copy's migration ledger. See the stabilization sections in [SETUP_GUIDE.md](SETUP_GUIDE.md).

## Live authentication incident

- Reproduced the password login failure in Chrome against the actual Vite application with its configured Supabase endpoint. A signed-out visit to `/dashboard` redirected to `/login`. The password form issued `POST /auth/v1/token?grant_type=password` to `xobqesudzcaclkgpkvlm.supabase.co`. Chrome reported `net::ERR_NAME_NOT_RESOLVED` and the UI displayed `Failed to fetch`. No HTTP response was received.
- The local resolver and the direct Auth settings request returned `ENOTFOUND`. Google's public DNS returned `NXDOMAIN` for the same hostname. The effective key uses the publishable format. The unreachable project prevents verifying that the key belongs to it or checking Auth settings, credentials, or database permissions. The project's paused, deleted, or active status requires Dashboard access to confirm.
- Application code and project settings were left in place. Restore the intended project or replace the workspace environment values with the Project URL and matching publishable key copied from the intended active project. See [the recovery steps](SETUP_GUIDE.md#restore-hosted-auth-connectivity).
- Stopped at the password-authentication gate. Live registration, email confirmation, recovery, login, refresh, dashboard access, and logout are pending. Google OAuth and admin verification have not started. The final lint, type check, build, and regression sequence was not run for this documentation-only incident.
# Hosted stabilization status

The hosted project has migrations `20261115180000` through `20261115200000` applied. The practice UI uses `get_practice_reviews(attempt_ids uuid[])` for batched review restoration; that RPC is supplied by pending migration `20261115230000_batch_practice_reviews.sql`. Until it is applied and PostgREST reloads its schema cache, the UI safely falls back to the ownership-checked single-attempt `get_practice_review(uuid)` RPC and does not resubmit an already persisted answer.

Required hosted migration order after backup and staging verification:

1. `20261115210000_profile_and_progress.sql`
2. `20261115220000_coding_worker.sql` — deploy only the schema; keep coding execution disabled until the isolated worker acceptance tests pass.
3. `20261115230000_batch_practice_reviews.sql`
4. `20261115240000_assessment_builder.sql`

After migration `20261115230000`, verify `to_regprocedure('public.get_practice_reviews(uuid[])')`, `has_function_privilege('authenticated', 'public.get_practice_reviews(uuid[])', 'EXECUTE')`, and a student-owned review response through the Data API. Do not start AI Mock Interview work until that validation and the assessment-builder staging acceptance are complete.

