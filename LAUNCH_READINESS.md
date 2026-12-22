# Launch readiness · 22 December 2026

## Current decision · 22 December 2026

**Local checks passed. Hosted staging pending. Hold public release.** The [SQL Editor runbook](docs/UPGRADE_SQL.md) supersedes all historical migration and receipt advice below. See [engineering report](ENGINEERING_REPORT.md).

1. Test a private restored staging copy. Keep payment routes and listeners disabled. Use only the two pending patches after a fresh comparison.
2. Build with the matching publishable key, project URL and intended origin. Serve only dist over HTTPS. Rewrite SPA routes to index.html, leaving static assets, worker files and /interview-api untouched. Verify deep links, Google callback and recovery allowlists, SMTP and refresh with separate admin and two synthetic students.
3. Use an isolated Linux judge and restricted TLS runner, fresh deployment-host receipt and heartbeat. Check backlog, phase updates, quota rejections, retries and jobs returning one credit. Review content versions and references separately.
4. Use same-origin secure WebSocket forwarding and a private relay. Verify adult consent, allowed models and billing first. Check retention and cleanup failures. Monitor sanitized status counts, HTTP latency, authentication failures, database errors, quota and disconnect rates, worker heartbeat age and oldest queued job. Do not log tokens, prompts, candidate details or submissions.
5. Require owner approval before production rollout, publication or any billing change. If rehearsal fails, follow the forward correction procedure and re-test.

## Historical notes

**Local pilot candidate. Hold public release.** No hosted writes or migration rollout, billing changes, live payment setup or invitations occurred. [Architecture and file inventory](ENTERPRISE_ARCHITECTURE.md) and [checkpoints](PROJECT_STATUS.md) cover this pass. Some files needed by the existing app were already untracked. Inspect the release diff and include those dependencies before building from a separate checkout.

## Plan-first deployment checkpoint

The six-step chain below describes the prior pilot. For the current client and relay, follow [the seventh migration and read-only checks](PLAN_ROLLOUT.md) after confirming 20261220060000 on the target. Compare four plans after the enrollment upgrade. Existing pass versions stay valid. The current WSL run failed the Python memory probe. No acceptance receipt was issued. Keep student execution disabled and re-run worker acceptance locally on each intended host.

## Windows frontend

In PowerShell with Node 26 and the existing locked dependency set, from a fresh development checkout:

```powershell
Set-Location D:\placementguide
npm.cmd ci
if (-not (Test-Path -LiteralPath .env.local)) { Copy-Item -LiteralPath .env.example -Destination .env.local }
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Use a staging URL and matching browser publishable key in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY. Preserve the optional VITE_SOCIAL_* settings. Only use public values in the browser. The development server does not apply SQL. Serve dist through an HTTPS host with SPA routing in staging.

## Migration sequence

1. Inventory the actual target using [preflight](supabase/verification/pilot_preflight.sql), the existing admin migration inventory and Arena verification scripts. Expect the previous chain through 20261219040000, the four base batch slugs, the expected RPCs and no pilot schema on first application. Investigate missing grants, partial installs, duplicate topic titles and topic order near the smallint ceiling. Review the original questions and company simulations before publishing the frontend. The migrations add published starter content to published batches.
2. Back up schema, data, grants, storage and the migration ledger. Test the restore in an isolated staging project. Pause writers and use a transaction per file. Apply only unapplied versions, in order. The grouping below is under supabase/migrations.

| File | Change |
| --- | --- |
| 20261220010000_curriculum.sql | Reuse batch IDs and matching topics, append taxonomy and original exercises |
| 20261220020000_studio.sql | Session snapshots, responses, questions, shared materials and presets |
| 20261220030000_access.sql | Packages, access rules, quotas, grants, coupons and practice RPCs |
| 20261220040000_integrations.sql | Arena, legacy queue and interview admission |
| 20261220050000_management.sql | Private media, Studio imports, retention and validation |
| 20261220060000_payments.sql | Disabled fixture writers, test ledger and read-only history |

3. Keep API traffic paused through all six. Do not expose the private schemas. Run [postflight](supabase/verification/pilot_verify.sql). Compare pre/post totals, existing IDs, enrollment percentages and sampled scores, Arena owners, grants and OIDs. Expect seven categories, 89 mapped topics on a clean install, 11 Studio kinds, three plans, free_launch, no payment orders, anonymous denial and no unpinned privileged pilot functions. Reload PostgREST schema if needed. Verify admin and two student sessions with the real Data API. Schedule daily Studio retention cleanup and verify deletions.
4. Release the matching frontend in private staging. Verify email login, OAuth, email confirmation, password recovery, admin denial, enrollment, sample selection, score ownership, feature pauses, expiry, admin CRUD and import. Validate every company path and real hardware on supported devices. Review capacity, logging, backup retention, accessibility, privacy, consent and incident ownership. Keep Freemium, payment collection, interview activation and public compiler enablement behind separate owner decisions.
5. If a transaction fails, roll it back, record the failure and reconcile the ledger. After a committed change, pause new starts, disable interview and grading entry points, drain running work and revert the frontend to the previous compatible build. Prefer a corrective forward migration. Restore the backup to a separate instance and reconcile post-backup history before a cutover. Never drop the new tables or replay the historical chain over existing data. Keep free access during recovery unless service integrity requires maintenance.

## Services and free capacity

The Studio has no paid dependency. It uses the browser and existing PostgreSQL storage. Allow for real traffic, base64 expansion, snapshots, backups, egress and the 60-start hourly limit. Verify current free-project resource availability in the owner console. The limits are application controls and do not guarantee provider capacity.

The optional interview pilot requires a separate trusted PowerShell terminal with server-only INTERVIEW_SERVICE_KEY, GEMINI_API_KEY, INTERVIEW_UNBILLED_CONFIRMED, INTERVIEW_ADULT_IDS and INTERVIEW_ORIGIN. Follow [the pilot restrictions](AI_INTERVIEW_SETUP.md). Leave disabled until the adult list, consent and free model availability have been verified. Use fictional, non-identifying content only. No live provider test or paid fallback occurred.

```powershell
Set-Location D:\placementguide
npm.cmd run interviews
```

The relay uses loopback 8787. Set the local origin to http://localhost:5173 and use the existing Vite proxy. The worker needs a separate Linux Docker host with verified runsc, an approved image and worker-only database credentials. Complete [build and acceptance](CODING_ARENA_DEPLOYMENT.md) on that host before startup. Never transfer a local acceptance receipt. The following assumes acceptance and a trusted CA.

```bash
export ARENA_IMAGE="$(docker image inspect --format '{{.Id}}' placement-arena:local)"
read -rs -p 'Restricted staging URL with sslmode=verify-full ' CODING_DATABASE_URL
export CODING_DATABASE_URL
node workers/coding/arena.mjs
```

Provisioned CPU, RAM and queue capacity remain independent of plans. Keep worker access private and monitor heartbeats. Existing defaults include 12 student jobs per hour, 20 waiting and one concurrent lease. There is no public execution approval here. See [membership rules](MEMBERSHIP_ARCHITECTURE.md), [Studio setup](COMMUNICATION_STUDIO_SETUP.md) and [payment activation gates](PAYMENT_SETUP.md).

## Earlier six-migration pilot evidence and limits

Counts are individual runs. Some tests overlap. Avoid summing them.

| Final check | Passed | Failed | Skipped | Scope |
| --- | ---: | ---: | ---: | --- |
| npm.cmd test | 17 | 0 | 3 | PGlite migrations and upgrade preservation, authorization, quotas, test settlement, interview adapters, unit tests. Windows skips Linux runtime tests. |
| npm.cmd run test:e2e | 2 | 0 | 0 | Chrome with intercepted Auth and HTTP, local SQL for Studio and Arena, synthetic microphone, simulated NotAllowedError and unsupported API. Layout checks at 360, 768 and 1440 px. |
| WSL tests/arena.test.mjs | 5 | 0 | 0 | Actual Docker/runsc. All 75 seed references across five languages. Acceptance-bound inputs unchanged. |
| WSL tests/coding-sandbox.test.mjs | 2 | 0 | 0 | Legacy policy and real isolation checks |
| TEST_STUDENT_BROWSER=1 Chrome | 1 | 0 | 0 | Intercepted Auth and local SQL, receipt-checked real JavaScript run, custom, rejected and accepted submissions |
| bash tests/pilot-native.sh | 1 | 0 | 0 | Disposable PostgreSQL 15, safeupdate migration checks, verification scripts, 3 admissions and 7 denials on 10 simultaneous connections |
| npm.cmd run test:live | 0 | 0 | 1 | No isolated Supabase URL/key, administrator credentials, Mailpit or staging write opt-in. See SETUP_GUIDE.md. |

The native script needs Linux Node modules and the already available supabase/postgres:15.8.1.060 image. It exposes no TCP port. The browser test requires Chrome. Lint, strict TypeScript and the production build passed. The main JS chunk is approximately 486 KB before gzip. Studio and Plans load separately at approximately 17 KB and 6 KB. No production traffic benchmark was run.

The original Windows baseline was 15 passed, 3 gated, and 1 intercepted browser suite. During implementation checks caught a changed Arena RPC identity, malformed seed symbols, a desktop navigation breakpoint, retained test permission and browser timing failures. Preserved the Arena object, restored Unicode, corrected navigation and isolated browser runs. A long host clock jump interrupted one real grading session. Its fresh rerun passed. No worker or acceptance inputs were relaxed.

### Remaining release work

- Verify hosted authentication and the real PostgREST schema, including grants, blocked accounts, staff roles and two students. Hosted data preservation is unverified. Only the synthetic upgrade fixture was compared.
- Test physical microphone and speaker paths, network interruption and actual dictation across browsers. Synthetic playback controls and track cleanup were exercised. No AI, pronunciation or hiring scores were generated. Studio reports use objective scoring and limited text heuristics. No bundled offline transcription model, detailed grammar engine or speech-quality validation.
- Complete editorial review, company validation, manual keyboard and screen-reader audit, media decoding and upload hardening. No independent security assessment or accessibility certification. Selected starter simulations are illustrative. The new Studio admin supports CSV and JSON. Other admin resources retain their existing individual forms and imports. Some setup fields still require UUIDs. Old sessions outside the 50 most recent entries require their direct link or retention cleanup.
- Validate external service and load behaviour. The Arena receipt belongs to a local test host. The live daemon, hosted connection and end-to-end Gemini conversation were not tested. Additional commercial analytics and dedicated coding-assessment workflows remain outside the implemented pilot. Payment processing is a local test architecture only. No genuine UPI QR, intent launch, refund or settlement exists.

## Company simulations · 21 December 2026

1. Keep public activation pending. Review the [research](COMPANY_RESEARCH.md), [engineering report](ENGINEERING_REPORT.md) and the scoring, quota and content choices with the owner. Back up the target and verify the ledger through 20261220070000. Verify that pilot and arena remain private schemas. Inspect published company slugs, existing roles and Arena titles. Check active attempts before changing problems.
2. On an isolated staging copy, run only the missing additive [simulation migration](supabase/migrations/20261221010000_simulations.sql). It inserts published practice paths and simulations for currently published companies, adds role evidence and activity columns, private attempt tables, a public simulation RPC and optional judge phase reporting. Run [postflight](supabase/verification/simulations_verify.sql) as operator. Expect no privilege exceptions. Compare company counts with staging. Reconcile any name conflicts or unavailable coding dependencies. The migration never imports or replaces Arena content.
3. Verify the JavaScript, C, C++, Python and Java worker image, receipt, grants and online heartbeat. Review required published titles including Lower dispatch median, Reserve battery, Distinct window and Balanced cargo. Do not edit a bound revision mid-attempt. Use a new draft title for future content. Exercise starter, limited, full, revoked and blocked users, two distinct students and an admin through staging PostgREST. Check Google sign-in, expiry recovery, disconnects and SQL traffic. Only use owner-approved synthetic interviews on a confirmed unbilled project.
4. After explicit hosted approval, deploy the database first, then the accepted worker, relay and frontend. Before commit roll back any failed transaction. After commit pause new starts, keep grading admitted work, restore the prior compatible clients and apply a corrective forward migration. Archive new templates and unpublish new practice roles only after active attempts are drained. Preserve all new attempts and old history. Do not reset or drop schemas.
