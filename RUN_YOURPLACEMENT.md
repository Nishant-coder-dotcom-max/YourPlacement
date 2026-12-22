# YourPlacement - Daily Startup Guide

The three commands below are unchanged. Use [the SQL Editor runbook](docs/UPGRADE_SQL.md) before running the upgraded client against a hosted target. For a configuration check use `npm run interviews -- --preflight` in PowerShell and `bash start-arena.sh --preflight` in Ubuntu. Normal relay startup performs retention maintenance. Only point it at an approved project. Keep server credentials out of VITE_ variables and tracked files.

## Terminal 1 - Frontend (PowerShell)

```powershell
cd D:\placementguide
npm run dev
```

## Terminal 2 - AI Interview Backend (PowerShell)

```powershell
cd D:\placementguide
npm run interviews
```

## Terminal 3 - Code Arena Backend

Open Ubuntu WSL:

```powershell
wsl -d Ubuntu-24.04
```

Run inside Ubuntu:

```bash
cd /mnt/d/placementguide
bash start-arena.sh
```

Enter the existing arena_runner password when prompted.

If Docker is not running, execute:

```bash
sudo service docker start
```

Then retry the startup script.

## Open Website

- Website: http://localhost:5173
- Arena Admin: http://localhost:5173/admin/arena

## Important

- Keep all three terminals running.
- Keep Supabase active.
- Never share or store passwords in this README.
- Press Ctrl+C to stop a running service.

## Company simulations and interviews

Keep the same three terminals. The company upgrade requires the [reviewed migration and verification procedure](LAUNCH_READINESS.md#company-simulations--21-december-2026) before using these pages. No new service is needed. Open /companies, /assessments or /admin/simulations. The interview recommendation opens setup without starting the clock. Use fictional examples only.

If the Arena receipt is missing or rejected, run the full Linux acceptance sequence in README.md with the worker stopped. The receipt must match this checkout and image. Do not copy a receipt or start a second judge for testing against hosted data.
