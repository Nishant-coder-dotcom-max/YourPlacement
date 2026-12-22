# YourPlacement

Read the [22 December engineering report](ENGINEERING_REPORT.md) and [target-specific SQL Editor guide](docs/UPGRADE_SQL.md) first. The hosted catalogue is on the plan-enrollment schema without a migration ledger. Only the simulation and enrollment-clock changes are pending on that snapshot. Keep production on hold until the restored staging copy, Auth, judge and interview pilot have been verified.

See [Plan enrollment and My Learning](MEMBERSHIP_ARCHITECTURE.md) and [the upgrade and validation guide](PLAN_ROLLOUT.md) for the current pilot. Enrollment is explicit, including Free Starter. Payment collection stays disabled.

YourPlacement is a placement preparation platform for Indian college students. It pairs a React and Vite client with Supabase Auth and PostgreSQL.

## Run the frontend and backends

### One-time Windows setup

Use Node.js 26. In PowerShell, run this from the project folder on a fresh checkout. Run `npm.cmd ci` again when the lockfile changes.

```powershell
Set-Location 'D:\placementguide'
npm.cmd ci
if (-not (Test-Path -LiteralPath '.env.local')) {
    Copy-Item -LiteralPath '.env.example' -Destination '.env.local'
}
```

Set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` in `.env.local` to your development or staging Supabase project URL and browser publishable key. Hosted Supabase runs Auth, PostgreSQL and the database APIs. Set up the project and apply any missing migrations before testing the app. See [Supabase setup](SETUP_GUIDE.md) and [plan enrollment migrations](PLAN_ROLLOUT.md).

### PowerShell terminal 1 — Frontend

```powershell
Set-Location 'D:\placementguide'
npm.cmd run dev -- --host localhost --port 5173 --strictPort
```

Open [http://localhost:5173](http://localhost:5173).

### PowerShell terminal 2 — AI interview relay

After completing the [AI interview setup](AI_INTERVIEW_SETUP.md), run this block in a separate PowerShell terminal. At the masked prompts, paste the raw keys without quotes, labels or a `Bearer` prefix. Use the Supabase secret key or legacy `service_role` key from the same project as `VITE_SUPABASE_URL`. Keep server credentials in this terminal's environment and out of `.env.local`.

```powershell
Set-Location 'D:\placementguide'
$env:INTERVIEW_SERVICE_KEY = [pscredential]::new('supabase', (Read-Host 'Supabase backend key' -AsSecureString)).GetNetworkCredential().Password.Trim()
$env:GEMINI_API_KEY = [pscredential]::new('gemini', (Read-Host 'Gemini API key' -AsSecureString)).GetNetworkCredential().Password.Trim()
$env:INTERVIEW_ADULT_IDS = Read-Host 'Approved Supabase user UUIDs, comma-separated'
$env:INTERVIEW_UNBILLED_CONFIRMED = Read-Host 'Type yes if you verified the Gemini project has no billing'
$env:INTERVIEW_ORIGIN = 'http://localhost:5173'
npm.cmd run interviews
```

Vite forwards `/interview-api` to the relay on port 8787.

### PowerShell terminal 3 — Coding Arena judge in Ubuntu WSL

Open the installed Ubuntu distribution for private development and run Arena from the current checkout. Use a dedicated Linux judge with a protected checkout for deployment. Keep this local checkout writable only by trusted accounts, since it contains the code that reads the worker credential.

```powershell
wsl.exe -d Ubuntu-24.04
```

Run this in the Ubuntu terminal. Enter the existing `arena_runner` password at the hidden prompt.

```bash
cd /mnt/d/placementguide && bash start-arena.sh
```

The script uses the Supabase project in `.env.local` and the existing session pooler on port 5432. Set `ARENA_DB_HOST` if your approved project uses a different session pooler or a direct database endpoint. The trusted CA defaults to `~/.postgresql/root.crt`. Set `ARENA_DB_CA` to an absolute path if you use a different CA file. The worker URL is passed through the process environment, with `sslmode=verify-full`. See the [credential recovery and rotation procedure](CODING_ARENA_DEPLOYMENT.md#restore-the-existing-arena_runner-credential) if you no longer have the password.

Use `bash start-arena.sh --preflight` to check Docker, the receipt and sandbox without a password or database connection. If Docker is stopped after a reboot, run `sudo systemctl start docker` in Ubuntu and retry. Keep the worker terminal open and refresh `/admin/arena` after the initial heartbeat succeeds.

Regenerate the receipt in this checkout if you change the image, sandbox, language registry, acceptance tests or seed data. Run acceptance with the worker stopped. The suite requires the installed Docker image, Linux Node.js and the project's dependencies. It uses a disposable SQL fixture.

```bash
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
if cd /mnt/d/placementguide &&
   ARENA_IMAGE="$(docker image inspect placement-arena:local --format '{{.Id}}')"; then
  env -u TEST_NATIVE_POSTGRES_URL -u CODING_DATABASE_URL \
    ARENA_IMAGE="$ARENA_IMAGE" TEST_ARENA=1 node --test tests/arena.test.mjs
fi
```

After all five tests pass, the suite writes `.arena-accepted` in the current checkout. The worker checks it against the selected image and the checkout before connecting to PostgreSQL.

### Legacy JavaScript grading worker

If you use legacy JavaScript grading, open a separate PowerShell terminal and SSH to the dedicated Linux host provisioned for the legacy worker. Follow [legacy worker setup](SETUP_GUIDE.md#provision-the-coding-worker) for its `CODING_IMAGE` and `CODING_DATABASE_URL`. Then run these commands in that Linux checkout.

```bash
cd /path/to/placementguide
npm run coding:worker -- --preflight && npm run coding:worker
```

Press **Ctrl+C** in each service terminal to stop it. Communication Studio uses the Supabase backend. Payment collection is disabled and has no server to start.

- [Audit and feature inventory](AUDIT_REPORT.md)
- [Project status](PROJECT_STATUS.md)
- [Architecture](ARCHITECTURE.md)
- [Checks and production readiness](PRODUCTION_READINESS.md)

## Company preparation upgrade

The [daily startup guide](RUN_YOURPLACEMENT.md) still uses three terminals. Review [deployment steps](LAUNCH_READINESS.md#company-simulations--21-december-2026) before enabling the new simulation catalog. Use **Companies** to choose a study plan, **Assessments** for the timed journey and **Admin → simulations** to author and review new versions. A mock report links to interview setup without spending a start.

See the [engineering report](ENGINEERING_REPORT.md), [implementation checklist](IMPLEMENTATION_CHECKLIST.md), [recruitment evidence](COMPANY_RESEARCH.md) and [Arena measurements](ARENA_BENCHMARK.md).
