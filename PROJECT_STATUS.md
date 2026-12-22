# YourPlacement project status

**Current checkpoint · 22 December** Read [engineering report](ENGINEERING_REPORT.md) and [SQL Editor runbook](docs/UPGRADE_SQL.md). Both read-only results are in. No conflicting objects, queued work or duplicate active memberships were reported. Two migrations await backup, isolated staging and owner authorization. Older rollout sequences below are historical.

Chrome inspected 16 roadmaps, 3 widths, TCS JavaScript samples and late final grade, setup handoff, template review, publication, results and archive. Verified 15 separate Arena draft imports in disposable SQL. Bundle split and startup checks passed. Windows suite now 23 passed, 3 gated. Follow the engineering report for limits and command counts.

## 22 December 2026 recovery

- Recovered the original 31-part attachment and inspected the preserved working tree. The prior engineering report link had no file. WSL startup verified the matching sandbox receipt. All five local language probes returned expected output.
- Hosted catalogue read only, 16 published companies including GreenWave (slug `n`), four published illustrative paths. The owner's inventory has no ledger table, markers through 20261220070000, no simulation objects. Enrollment and Arena fingerprints match CRLF versions. No hosted changes.
- Reproduced two Starter successes in a ten-client race. Added 20261222010000_enrollment_clock.sql and an intentionally earlier transaction to the isolated native regression. PostgreSQL 15 passed with one grant, two Studio starts and all 28 inventory markers. See [rollout](docs/UPGRADE_SQL.md) before any staging work.

| Milestone | Status |
| --- | --- |
| Baseline and audit | Recorded the initial build, lint findings, auth gaps, privilege exposure and migration conflicts. |
| Authentication | Implemented email/password, same-browser email confirmation and recovery, Google PKCE callback, student route protection and administrator login. |
| Student workflows | Preserved existing catalogue paths and practice types. Added company search, batch filters, linked mocks and profile retry handling. |
| Database and admin | Added ordered migrations, enrollment write restrictions, profile initialization, audit logging, role-checked screens and operations, question CSV workflow, account management and assessment scoring. |
| UI and performance | Added route splitting, mobile nav/accessibility fixes and paging on larger new views. |
| Verification | Executed local checks listed in [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md). Hosted checks are pending. |
| Interview readiness | Added typed interview service and conversation contracts. |

- Interview panel checks passed 10/10 with a synthetic clock and stubbed provider. Chrome exercised microphone denial, release, hold-to-talk and disconnect. Browser-to-runsc JavaScript tests passed, including a real timeout. No live model session.
- Rechecked the 16 company sources. Updated the still-unapplied simulation seed for CBIT evidence, GreenWave and publication guards. SQL exercised all 17 templates, cross-account denial, late grading and saved writing. Chrome verified admin publish, student access, results and archive.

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

## Assessment and company preparation follow-up

The configured hosted API returned PostgreSQL `42703` for `mock_assessments.archived_at` and PostgREST `PGRST202` for `admin_import_assessment_questions(rows)`. A cache reload alone cannot add the missing column. The role and round endpoints responded, but the publishable-key probe cannot verify administrator-visible records.

1. Run the read-only `supabase/verification/admin_migration_inventory.sql` and `supabase/verification/assessment_company_preflight.sql` in the intended project's SQL Editor. Compare the ledger and definitions before applying anything. If an object is present without its expected migration, reconcile the partial deployment before continuing.
2. After backup and staging verification, apply only missing migrations in order. The remaining files in the reported baseline are `20261115210000_profile_and_progress.sql`, `20261115220000_coding_worker.sql`, `20261115230000_batch_practice_reviews.sql`, `20261115240000_assessment_builder.sql`, then `20261115250000_company_preparation.sql`. Migration 24000 requires the admin question writer and mock assessment tables from 18000 and 19000. Use the corrected repository version. Keep the coding worker offline.
3. Confirm `admin_import_assessment_questions(rows jsonb)` exists with authenticated execute and anonymous denial. Confirm `archived_at` and the round column exist, then repeat the Data API checks with an authorized staging administrator and two student accounts. Test import and reuse, manual selection, draft save and publication, role and round CRUD, archive and restore, dependency-protected deletion, enrolled topic access, and scoring.
4. Review `supabase/seeds/company_preparation_review.sql` separately. It uses existing company and topic mappings, adds unpublished illustrative roles and rounds, and leaves existing rows unchanged. Publish the roles and rounds individually after reviewing them.

The hosted probes in this pass were read-only. Database writes, role and round visibility with real accounts, and browser workflows on hosted Supabase require a configured staging session.

Local lint, strict TypeScript and build passed. The serial database and unit suite passed with the Linux/gVisor execution check skipped. The Chrome suite used intercepted API calls and checked the assessment builder for overflow at 360, 768 and 1440 pixels.

The hosted project has migrations `20261115180000` through `20261115200000` applied. The practice UI uses `get_practice_reviews(attempt_ids uuid[])` for batched review restoration; that RPC is supplied by pending migration `20261115230000_batch_practice_reviews.sql`. Until it is applied and PostgREST reloads its schema cache, the UI safely falls back to the ownership-checked single-attempt `get_practice_review(uuid)` RPC and does not resubmit an already persisted answer.

Required hosted migration order after backup and staging verification:

1. `20261115210000_profile_and_progress.sql`
2. `20261115220000_coding_worker.sql` — deploy only the schema; keep coding execution disabled until the isolated worker acceptance tests pass.
3. `20261115230000_batch_practice_reviews.sql`
4. `20261115240000_assessment_builder.sql`

After migration `20261115230000`, verify `to_regprocedure('public.get_practice_reviews(uuid[])')`, `has_function_privilege('authenticated', 'public.get_practice_reviews(uuid[])', 'EXECUTE')`, and a student-owned review response through the Data API. Do not start AI Mock Interview work until that validation and the assessment-builder staging acceptance are complete.


## Interview pilot · 2026-12-18
The owner reported hosted stabilization complete. Earlier rollout notes are historical. The new adult-only interview pilot is disabled by default. See [checkpoint](AI_INTERVIEW_STATUS.md), [setup](AI_INTERVIEW_SETUP.md) and [verification](AI_INTERVIEW_TEST_REPORT.md). No interview migration was run on hosted Supabase.

## Coding Arena checkpoint · 2026-12-19

- [x] Reviewed legacy JavaScript grading, migrations, admin and recruitment paths. Preserved existing queue and interview code.
- [x] Added Arena sandbox registry, isolated worker path, gated acceptance suite and Dockerfile.
- [x] Added 20261219010000_arena.sql and read-only preflight and verification. Local PGlite only.
- [x] Added /arena, /admin/arena, CodeMirror drafts, company paths, private grading, settings and import.
- [x] Added 15 original drafts with 75 references and 88 independently checked expectations.
- [x] Passed local lint, strict TypeScript, build, database, unit and browser checks. See CODING_ARENA_TEST_REPORT.md.
- [x] Ubuntu 24.04 WSL2 acceptance passed on 2026-12-19. All 75 references passed 440 graded cases. GCC/G++ 14.2.0, OpenJDK/javac 21.0.12.1, Python 3.13.5 and Node 22.22.0 were verified inside runsc.
- [x] Fixed JavaScript lower median indexing and legacy timeout startup. Verified the targeted regression, per-language verdicts, hidden-result filtering, live limits, PID denial and cleanup. Linux Arena 5/5 and legacy JavaScript 2/2 passed without skips.
- [x] Verified the machine-local receipt at `~/placement-arena-test.BwFOIV/.arena-accepted` against image, registry and test key. See CODING_ARENA_TEST_REPORT.md for logs and exact repeat commands.
- [ ] Repeat acceptance on the dedicated deployment host. Review any previously imported JavaScript median reference before publishing. No hosted data changed.
- [ ] After explicit approval, review role memberships, backup, migration order and staging verification using CODING_ARENA_SETUP.md. Test live admin and student workflows, worker restart, load, retention and incident cleanup.
- [ ] Keep public execution off pending these gates. No deployment, billing or hosted migration performed.

### Apply limits follow-up · 2026-12-19

The project owner confirmed the hosted Arena migration, restricted SSL worker connection, worker heartbeat and publication of the starter questions. In the settings action, `public.arena_api` delegates to `arena.arena_api`, which updated `arena.settings` without a predicate. The pending `20261219030000_arena_settings_where.sql` replaces that private function with the same definition plus `WHERE singleton = true`. The other Arena RPC updates and deletes already have predicates.

On a disposable PostgreSQL instance with `safeupdate` enabled, the pre-upgrade admin call raised `UPDATE requires a WHERE clause`. After the upgrade, the same call persisted valid settings, rejected invalid limits and preserved the existing RPC owners, grants, and security attributes. The WSL unit and database suite passed 15 tests with three previously verified sandbox tests skipped. The Chromium regression passed, including Apply limits, reload persistence, all five language choices, student job queueing and quota enforcement. Lint, type checking and the production build passed. See [Apply limits on an existing Supabase project](CODING_ARENA_SETUP.md#apply-limits-on-an-existing-supabase-project) for the pending hosted step.

## Coding Arena workspace · 2026-12-19

Implemented resizable practice panels, the execution console, source review, scoped navigation, round filtering and quota feedback. The private dispatcher now excludes validation jobs from student history, active-job checks and hourly usage. Deployment requires 20261219040000_arena_workspace.sql after the settings fix. No hosted changes were made. The worker and acceptance inputs are unchanged. See [setup](CODING_ARENA_SETUP.md) and [verification](CODING_ARENA_TEST_REPORT.md).

## Enterprise pilot · 2026-12-20

1. Audited local architecture and migration chain. See ENTERPRISE_ARCHITECTURE.md. Baseline lint, typecheck and build passed, local suite 15 passed / 3 gated, intercepted Chrome 1 passed. No live changes.
2. Added curriculum migration and admin taxonomy. Clean and legacy tests passed, plus the new 89-topic, diagram and role test. Corrected two extraneous seed strings during inspection and moved JSX outside the parse guard. Recheck Chrome with the next run.
3. Added Studio sessions, questions, company simulations and reports. Local pilot checks exercised 11 sections and intercepted Chrome with local SQL verified countdown, refresh and automatic submission at three widths.
4. Added local recording, waveform, consent-gated dictation and text feedback. Corrected TS word types. Local tests 17 passed, 3 gated. Chrome microphone test passed with synthetic input and simulated denial after resetting retained permissions. Legacy Chrome passed on retry.
5. Versioned packages, grants, samples, communication limits and locked RPCs passed 17 local tests and 2 Chrome suites. Three Windows skips. Native concurrency test still to run.
6. Found and corrected Arena RPC identity change. Integration rerun passed 17 local tests and two Chrome tests. Native PostgreSQL 15 isolated socket test passed with 3/10 concurrent starts admitted. Sandbox inputs unchanged.
7. Plans, membership, admin management and private media added. Fixed desktop nav breakpoint. Lint, strict typecheck, build, 17 local tests and both Chrome suites passed. Linux WSL 5 Arena and 2 legacy tests passed including 75 references, no skipped Linux tests.
8. Payment provider and SQL lifecycle passed local tests including rejection, capture, credit, duplicate delivery and refund. Both Chrome suites passed serially. Real student Chrome flow against the accepted Linux grader passed after a host time jump interrupted the first run. No payment listener or live connection.
9. Serial Chrome 2/2 and Windows 17 passed with 3 Windows-only skips. Added 89-topic coverage, permission teardown assertions, group tasks, expiry tests, hourly start receipts independent of deletion and local-only dictation detection. Disposable PostgreSQL 15 preflight, safeupdate, postflight and quota race passed. Added medium and hard tasks and verified the full section matrix locally. No real auth or provider test.
10. Final lint, typecheck and production build passed. Windows suite 17 passed, 0 failed, 3 skipped. Serial Chrome suites 2 passed, 0 failed. Native safeupdate rollout, postflight and 10-connection race passed on the final migrations. Live authentication suite 1 skipped. See LAUNCH_READINESS.md for release gates, ENTERPRISE_ARCHITECTURE.md for the changed files, and PAYMENT_SETUP.md for test-only restrictions. Next step is a reviewed backup and isolated staging rollout. No deployment or owner billing action performed.

## Plan-first enrollment · 2026-12-20

1. Audited the existing pilot. Removed the Free Launch, question sample and trial-counter bypasses in the additive 20261220070000 migration. No historical SQL was rewritten. Registration is independent of Starter enrollment.
2. Unified Batches and Plans. Added the session invitation, contextual return, plan-level dashboard, independent history, feature matrix, published sample search, renewal and complimentary pass controls. The interview relay checks the plan before issuing a ticket and at reservation.
3. Windows lint, strict TypeScript, production build, 18 local tests and both Chrome suites passed. The three gated Windows cases belong to Linux. Local PostgreSQL 15 with safeupdate passed preflight, postflight, privilege checks and the ten-connection races. One membership and two Studio starts were admitted in their respective races.
4. Both legacy sandbox checks passed. All 75 seed references passed across the main run and a separate JavaScript run. Full Arena acceptance failed at the Python memory verdict. The isolated probe also stalled during cleanup. The test container was removed. No acceptance receipt was issued. Keep the worker disabled pending host diagnosis and full acceptance. Real Auth, Mailpit, provider validation, hosted schema reconciliation and deployment remain pending. No real billing or hosted SQL was enabled.
5. See [the rollout and complete file list](PLAN_ROLLOUT.md) and [the student and administrator guide](MEMBERSHIP_ARCHITECTURE.md).

## Local company and interview upgrade · 21 December 2026

See [engineering report](ENGINEERING_REPORT.md), [requirement checklist](IMPLEMENTATION_CHECKLIST.md), [company research](COMPANY_RESEARCH.md) and [benchmarks](ARENA_BENCHMARK.md). The new migration follows plan enrollment. The repository fixture creates 16 simulations for 15 companies. The local Linux acceptance suite issued a fresh receipt. Production and hosted database changes have not been performed. The existing service commands remain unchanged.

### Module checkpoints · local worktree

|Module|Implemented and checked|Remaining evidence or follow-up|
|---|---|---|
|A · navigation|Shared Back and breadcrumbs, URL filters and tabs, history and exit protection. Chrome exercised parent navigation, refresh, direct links and narrow layouts.|Scroll restoration is per running app. Check physical mobile browsers and assistive technology.|
|B · company simulations|One additive migration, authoring and results, 16 practice versions over 15 fixture companies. Local SQL verified scoring, rapid expiry, ownership, recovery and late verdicts. Chrome completed a TCS attempt with a real sandbox and tested authoring.|Reconcile actual catalogue and Arena revisions in authorized staging. Review repeated content, single-attempt policy, limited admin preview and Studio transcript feedback.|
|C · interview|Reproduced stray PDF.js startup message, implemented a typed result and recovered valid/invalid files in Chrome. Eight relay tests passed including synthetic five-minute expiry, mixed coverage and reconnect.|Real audio, model adherence, provider latency and browser interruption need an authorized unbilled pilot. Code discussion has public samples only.|
|D · roadmaps|Role and stage administration, evidence, study links, priority, mock progress and unsupported states. Recorded sources and scope per employer. Tested local catalogue and representative UI.|Check live role variants and each campus invitation. Complete click-through and admin review per role. No universal 2027 claim.|
|E · Arena|Expanded 15 local problems to 150 cases and validated all 75 references. Linux acceptance 5/5 with a fresh receipt, legacy sandbox 2/2 and admin references 1/1. WSL preflight passed. This resolves the local acceptance failure in the 20 December entry.|No published library overwritten. Measure real queue and transport on staging, check deployment-host receipt and review new problem drafts.|
|F · security and migration|Preserved enrollment and prices. Private attempt tables, RPC checks, membership and isolation tests. Disposable native PostgreSQL 15 passed safeupdate, verification and concurrency tests.|Reconcile target ledger, backup, grants, active attempts and quotas before any authorized rollout.|
|G · QA|Lint, type checks, production build and both worker syntax checks passed. Windows 21 passed, 0 failed, 3 gated and covered on Linux. Final split Chrome runs 3 passed, 0 failed. Live Auth 1 skipped. See report for earlier failures and fixes.|No hosted login, payments, provider calls or live traffic. Bundle warning remains.|
|H · continuity|Research, benchmark, requirement ledger, guides and screenshots saved. [Engineering report](ENGINEERING_REPORT.md) consolidates scope, limits and commands.|Keep this table and the checklist in sync with subsequent work.|

### Resume here

1. Read this section, [the checklist](IMPLEMENTATION_CHECKLIST.md) and [the report](ENGINEERING_REPORT.md) in `D:\placementguide`. Run `git status --short` to identify any work since this checkpoint. The worktree already contained changes. Preserve them. Local verification above is complete for this snapshot.
2. Review the partially checked items first. For data rollout follow [the staging sequence](LAUNCH_READINESS.md#company-simulations--21-december-2026). Check the target migration ledger through `20261220070000`, compare published companies and judge titles, back up, then use `supabase/migrations/20261221010000_simulations.sql` and `supabase/verification/simulations_verify.sql` only on an authorized isolated copy. Do not reset, re-import over existing content or run against hosted production without approval.
3. In staging, exercise two students, admin, all plans and revoked access. Test Google sign-in, reconnect, live queue intervals and permitted synthetic speech. Record the results by module here. Re-run only suites affected by changes plus integrated regression before release. Regenerate the receipt on the intended Linux host or after any acceptance input changes. The local receipt is machine-specific.
4. The three startup commands remain `npm run dev`, `npm run interviews` and, in Ubuntu WSL, `bash start-arena.sh`. See [the run guide](RUN_YOURPLACEMENT.md) before connecting services to a database.
