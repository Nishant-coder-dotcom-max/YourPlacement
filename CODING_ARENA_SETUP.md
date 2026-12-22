# Coding Arena setup

Execution starts disabled. No compiler API, AI keys, hosted changes or paid services are needed. Run from the repository root with Node 24 or 26 and npm. The browser tests use installed Chrome or TEST_BROWSER_EXECUTABLE.

```sh
npm ci
npm run lint
npm run typecheck
npm run build
npm test
npm run test:e2e
npm run dev
```

Use a local .env.local with only the existing browser publishable key and URL for your development Supabase project. Keep existing interview configuration separate. The tests use disposable PGlite and mocked browser network requests. Leave TEST_NATIVE_POSTGRES_URL unset. Never use a deployment database for fixtures.

## Local or staging database

Use an isolated Supabase instance with auth.users, auth.uid and standard roles. On a fresh instance apply the existing SQL migrations in filename order through 20261218010000_interview_pilot.sql. Do not replay installed migrations or run CSV files as SQL. Check PROJECT_STATUS.md for legacy upgrade caveats. Back up before changing any persistent database. With LOCAL_DB_URL pointing only to your disposable instance, run the preflight first.

```sh
psql "$LOCAL_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/verification/arena_preflight.sql
```

The dependencies should exist, the arena schema should be absent, and placement_judge must be an unprivileged NOLOGIN group with trusted members only. After review, use the following commands on the disposable instance.

```sh
psql "$LOCAL_DB_URL" -X -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261219010000_arena.sql
psql "$LOCAL_DB_URL" -X -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261219020000_arena_reference_validation.sql
psql "$LOCAL_DB_URL" -X -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261219030000_arena_settings_where.sql
psql "$LOCAL_DB_URL" -X -1 -v ON_ERROR_STOP=1 -f supabase/migrations/20261219040000_arena_workspace.sql
psql "$LOCAL_DB_URL" -X -v ON_ERROR_STOP=1 -f supabase/verification/arena_verify.sql
```

Expect no private schema access, browser RPC only for authenticated, worker RPC only for placement_judge, draft RLS on, zero duplicates and execution disabled. Review inherited role grants if results differ. No hosted migration was run. Use [Linux deployment](CODING_ARENA_DEPLOYMENT.md) for the isolated judge.

## Apply limits on an existing Supabase project

1. In the intended project's SQL Editor, confirm the reference-validation migration (`20261219020000`) is installed. All three results should be present. If the project has only the base Arena migration (`20261219010000`), apply the reference-validation migration first. Reconcile a partial installation against the migration history before continuing.

   ```sql
   select to_regprocedure('public.arena_api(text,jsonb)') as browser_rpc,
          to_regprocedure('arena.arena_api(text,jsonb)') as private_rpc,
          to_regclass('arena.validation_requests') as validation_queue;
   ```

2. Run the full [settings migration](supabase/migrations/20261219030000_arena_settings_where.sql) as the migration owner through your usual deployment process. For SQL Editor, paste the file between `begin;` and `commit;` and run it together. The replacement adds `WHERE singleton = true` to the existing settings update. Run this migration once and record version `20261219030000` in your migration workflow if SQL Editor is used.
3. Apply [the workspace migration](supabase/migrations/20261219040000_arena_workspace.sql) after the settings fix. Existing installations at version 20261219030000 need only the workspace migration. It replaces the private dispatcher in place. Preserve its grants. Do not replay the earlier settings fix afterward. Hosted changes require separate approval.
4. Run [arena_verify.sql](supabase/verification/arena_verify.sql) to check effective RPC access and the current settings. In `/admin/arena`, confirm **Worker Online**, select **Student execution** and the intended languages and limits, then click **Apply limits**. Confirm **Updated**, reload to verify the choices persisted, and run a published problem with a student account in the intended test environment.

## Authoring

Open /admin/arena with an active admin account. Bulk import accepts a JSON array or a UTF-8 CSV with a header and JSON inside links, tags, starters, references, samples and hidden. Use Download CSV for field names and quoting. Import supabase/seeds/arena.json privately for the original starter set. Keep this file and the source repository private. Never serve repository contents to students. Replace private cases if the seed has been shared.

Topic accepts a readable label. Each link has company (exact unique company name or UUID on import), optional role and round UUIDs. Use the linked dropdowns for manual mapping. Only mark previous-year after verifying provenance. Samples and hidden are ordered arrays with string input, expected and optional explanation. Use c, cpp, java, python, javascript keys for reference and starter maps. Java entry point is Main. Use UTF-8 standard input and output.

Imports accept 1–100 drafts per transaction. The preview catches basic structural errors and duplicate titles. The database rejects invalid rows atomically and reports the first offending row. Review and correct it before retrying. Save edits before validating. After runtime acceptance and worker startup, enable selected verified languages and execution in private staging. Validate at least one reference per problem and refresh until accepted. Publish only after review. Editing resets the problem to a new draft revision. Restore returns archived content to draft. Referenced problems must be archived.

Students open /arena from navigation or dashboard. Company pages offer company, role and round filters. CodeMirror supports Ctrl/Cmd-F, replace, undo, redo, folding, indentation and bracket matching. Esc then Tab exits tab indentation. The plain textarea fallback lacks these enhancements. Drafts save to the authenticated student's database record after 650 ms. Wait for the saved indicator before closing the tab.

## Workspace

Open a problem at /arena. Drag the central divider or focus it and use the arrow keys. Choose a verified runtime. Run Code checks public samples. Custom Input sends exactly the text entered to stdin. Only Submit Code can earn credit. The console follows the returned job and reopens the newest execution on refresh. Submissions lists the last 50 executions for this problem and lets you inspect the submitted source without overwriting the editor. Use Previous Problem and Next Problem to stay in the current filtered list.

Run `npm run test:e2e` for Chrome with a disposable database and simulated grading. To exercise the verified sandbox from PowerShell on this private test host, use the existing accepted Linux checkout with the same bound files and image.

```powershell
$env:TEST_ADMIN_BROWSER = '1'
$env:ARENA_WSL_DIR = '/home/nishant/placement-arena-test.BwFOIV'
npm run test:e2e
```

For student grading alone, set `TEST_STUDENT_BROWSER=1` instead of `TEST_ADMIN_BROWSER=1`. Admin jobs use simulated verdicts in student-only mode. The test harness drives claim, running and finish against a local database. It does not start a persistent worker. For private worker startup use [the deployment guide](CODING_ARENA_DEPLOYMENT.md) and an approved restricted database URL.
