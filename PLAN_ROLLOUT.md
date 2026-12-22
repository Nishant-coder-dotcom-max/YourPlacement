# Plan-first upgrade · 20 December 2026

[Student journey, matrix, admin settings and authorization](MEMBERSHIP_ARCHITECTURE.md)

## Database handoff

The repository contains the six enterprise migrations through 20261220060000. Hosted verification had started. No hosted migration ledger export or verification result was available here. Database evidence below comes from disposable local fixtures. No hosted SQL, account changes, payments or deployment were performed.

1. Take a verified backup and test restoration on an isolated staging copy. Inspect the actual migration ledger, including any manually installed SQL. The expected pilot sequence is 20261220010000 curriculum, 20261220020000 Studio, 20261220030000 access, 20261220040000 integrations, 20261220050000 management and 20261220060000 payments. Use [pilot verification](supabase/verification/pilot_verify.sql) to check those objects. Reconcile missing or partially applied versions first. Never replay those files over an existing installation.
2. Save the output from [enrollment preflight](supabase/verification/enrollment_preflight.sql). Confirm the six versions, expected constraint names, three configured premium packages, prior mode, service RPC ownership, private schema permissions, no Starter collision, no existing enrollment RPC and no unresolved test orders. If an earlier ledger entry is missing, investigate the actual schema and prior execution evidence. A file in Git does not prove deployment.
3. With separate deployment authorization, quiesce writers and apply only [20261220070000_plan_enrollment.sql](supabase/migrations/20261220070000_plan_enrollment.sql) once after the payments version. It is transactional and reloads the API schema. Use the project's standard migration runner and record the version. The migration preserves the current platform mode and regular prices. It replaces matching pilot defaults for limited counts. Review custom settings that intentionally match an old default.
4. Run [enrollment postflight](supabase/verification/enrollment_verify.sql) before inviting users. Compare all saved account, history, progress and payment totals with the preflight. Expect the same existing RPC owners and OIDs, one more migration, four published plans on a default installation, zero launch prices, privilege flags false/false/true/false/false/false and three final counts of zero. Inspect admin role grants, RLS and PostgREST access on the actual host.
5. Release the matching client and interview relay together in staging. Confirm an unenrolled login, a second account's isolation, an admin edit, each explicit enrollment, a paused feature and expiry. Verify real email confirmation, password recovery and Google callback URLs separately. Review retention, service quotas, worker acceptance, provider approvals and rollback before requesting production deployment.
6. On failure, stop new starts and inspect transaction state and the ledger. Roll back an open failed transaction. Prefer a reviewed forward correction for a committed version. Do not delete passes, activity, attempts or package versions. Never restore the old universal-access authorization to a live system.

## Local startup

Use the existing locked dependencies and Node 26 in PowerShell. Run npm.cmd ci only for a fresh install. Keep .env.local private and use the staging project URL and browser publishable key. The app does not install migrations at startup.

~~~powershell
Set-Location D:\placementguide
npm.cmd ci
if (-not (Test-Path -LiteralPath .env.local)) { Copy-Item -LiteralPath .env.example -Destination .env.local }
npm.cmd run dev -- --host localhost --port 5173 --strictPort
~~~

Open http://localhost:5173 and /admin/membership with the appropriate account. For the optional approved pilot, configure the [interview relay](AI_INTERVIEW_SETUP.md) and use a separate terminal.

~~~powershell
Set-Location D:\placementguide
npm.cmd run interviews
~~~

The judge is optional. Follow [Linux acceptance and restricted worker provisioning](CODING_ARENA_DEPLOYMENT.md) on the execution host. The Arena test fixture changed, which changes the acceptance key. Always regenerate the receipt there and never copy it between hosts. With the reviewed image, current local receipt and a restricted TLS database connection, start the worker in the repository root.

~~~bash
export ARENA_IMAGE="$(docker image inspect --format '{{.Id}}' placement-arena:local)"
read -rs -p 'Restricted staging URL with sslmode=verify-full ' CODING_DATABASE_URL
export CODING_DATABASE_URL
node workers/coding/arena.mjs
~~~

Checkout remains disabled. No gateway or payment service startup is required.

## Reproducible checks

~~~powershell
Set-Location D:\placementguide
npm.cmd run lint
npm.cmd run typecheck
npm.cmd run build
npm.cmd test
npm.cmd run test:e2e
~~~

For the local PostgreSQL race and Linux-only suites, use the existing WSL Ubuntu installation, local Supabase PostgreSQL 15 image and approved Docker/runsc image from the deployment guide.

~~~bash
cd /mnt/d/placementguide
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
bash tests/pilot-native.sh
export ARENA_IMAGE="$(docker image inspect --format '{{.Id}}' placement-arena:local)"
export CODING_IMAGE="$(docker image inspect --format '{{index .RepoDigests 0}}' placement-arena:local)"
TEST_CODING_SANDBOX=1 node --test tests/coding-sandbox.test.mjs
TEST_ARENA=1 node --test --test-reporter=tap tests/arena.test.mjs
~~~

| Check | Evidence |
| --- | --- |
| Lint, strict TypeScript and Vite production build | Passed locally |
| Windows Node tests | 18 passed, 0 failed, 3 Linux-only tests gated |
| Chrome | Two suites passed with intercepted Auth and HTTP, disposable SQL and synthetic microphone. Layout checks at 360, 768 and 1440 pixels. Set TEST_PLAN_VIEWS=1 to capture the three enrollment screens under node_modules/.cache. |
| Native PostgreSQL 15 | Preflight, safeupdate, postflight and permission checks passed. Ten simultaneous requests issued one Starter membership. Ten starts admitted two drills. |
| Linux sandbox | Both legacy checks passed under Docker/runsc, including resource and isolation enforcement. |
| Arena acceptance | 4 of 5 tests passed. The full Linux run validated 60 seed references across C, C++, Java and Python. The Python memory probe returned time_limit_exceeded instead of memory_limit_exceeded. A separate memory probe stalled during cleanup and its test container was removed and verified absent. A separate Docker/runsc run passed all 15 JavaScript seed references. All 75 references passed across the two runs. The memory test remains unresolved and no receipt was issued. |
| Hosted services | Live suite skipped. No isolated write-enabled Supabase project, Mailpit or dedicated test logins were supplied. No external Google, SMTP, live Gemini conversation, production worker or live payment was used. |

The registration tests insert synthetic auth users and check that no membership is created. Browser fixtures exercise email forms, Google PKCE, token changes within one session, another login, dismissal, admin exclusion, an active member, the plan matrix and a protected destination. The SQL suite covers role boundaries, direct calls, four plans, curation, company and mock filtering, limits, cross-student isolation, upgrade and expiry, retained terms, settlement simulation and empty zero-cost ledgers. Browser layout checks are emulated widths. Real device, provider and staging integration remain release gates.

## Release blockers

Hold deployment until the owner has verified the ledger and backup, authorized deployment and completed isolated Auth, RLS and provider checks. The WSL host failed Arena acceptance. Keep student execution disabled until a dedicated worker host passes the entire unchanged sandbox verification process and produces its own receipt. Review cgroup memory events, OOM reporting and runsc cleanup on that host. The memory classification and cleanup failure are unresolved. Do not relax the timeouts, omit probes or reuse another machine's receipt. Keep the payment listener and live collection disabled.

## Changed files for this upgrade

The checkout already contained an uncommitted enterprise pilot. This inventory covers the changes made for plan enrollment.

| Files | Change |
| --- | --- |
| src/App.tsx, src/features/auth/destination.ts | Route aliases, protected student activities, internal returns, report routes |
| src/components/layout/Header.tsx, src/components/layout/StudentNav.tsx | Authenticated navigation and retained visitor header |
| src/pages/BatchesPage.tsx, src/pages/DashboardPage.tsx, src/pages/ProfilePage.tsx | Shared shell, learning and membership links |
| src/features/membership/Enrollment.tsx, access.ts, Plans.tsx, AccessNotice.tsx, ActivityHistory.tsx | Session invitation, entitlement reads, pricing, dashboard, quota notices and history |
| src/features/studio/Studio.tsx, workers/interviews/server.mjs | History-only mode, selected drills, remaining starts and pre-ticket plan check |
| src/features/admin/AdminApp.tsx, Records.tsx, management.ts, PlanMatrix.tsx, SamplePicker.tsx | Configuration, grants, expiry, matrix, counts and sample selection |
| supabase/migrations/20261220070000_plan_enrollment.sql | New additive migration, authorization, service admission, analytics, auditing and RLS |
| supabase/verification/enrollment_preflight.sql, enrollment_verify.sql | Read-only deployment checks |
| package.json, tests/enrollment.test.mjs, tests/database.test.mjs, tests/pilot.test.mjs, tests/pilot-native.mjs, tests/unit.test.mjs | Explicit test memberships, safety and quota cases, concurrency and routing |
| tests/arena.test.mjs, tests/arena-admin.test.mjs, tests/arena-flow.mjs | Give the isolated Arena fixtures explicit plan access. Compiler and sandbox code remain unchanged. |
| tests/browser.test.mjs, tests/pilot-browser.test.mjs, tests/supabase-live.test.mjs | Updated navigation, login, session, enrollment, mobile and staging scenarios |
| README.md, MEMBERSHIP_ARCHITECTURE.md, PLAN_ROLLOUT.md, PROJECT_STATUS.md, LAUNCH_READINESS.md, ENTERPRISE_ARCHITECTURE.md, COMMUNICATION_STUDIO_SETUP.md | Current behavior, handoff and implementation checkpoints |

