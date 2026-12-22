# Linux judge deployment gate

## 22 December · existing catalogue

Follow the [two-file upgrade procedure](docs/UPGRADE_SQL.md). The owner inventory confirms an older 88-case bank. Do not run the initial import over it. Generate the private file `supabase/seeds/arena-review-v2.json` using `node workers/coding/review-drafts.mjs` on a trusted checkout. The utility refuses to overwrite a file. This checkout already has the generated file, ignored by Git. Never serve the workspace, include the file in dist or distribute it to students.

On staging review all 15 suffixed titles in Admin → Arena → Bulk import. Import as new drafts only. Confirm all 3 public and 7 private cases and all 5 language references per draft on the accepted host. Review the separate problem IDs and credit implications before publication. Retain the originals for existing attempts. To adopt a new title use Admin → Simulations, create a new template version, reattach its problem, preview, review and publish after draining active work. The database migrations do not swap titles. Verify student history, row ownership and concurrent submissions afterwards.

Keep public execution off. Use a disposable dedicated Ubuntu 24.04 x86-64 VM with systemd, cgroup v2 CPU, PID, memory and swap accounting, Docker Engine and Node 24 or 26 with npm. Allow capacity for compilation, gVisor overhead and local image storage. Start with one worker. Use a private checkout and Linux filesystem. Do not share this machine with application, auth, database or interview processes. Docker control is highly privileged. Restrict the host account and socket to trusted operators. No inbound judge HTTP port is required.

## Provision the isolated test host

The following commands are for a fresh dedicated VM. Docker restart interrupts workloads. The release repository follows the [gVisor installation guide](https://gvisor.dev/docs/user_guide/install/). Verify packages and record the installed versions. Use an approved Node installation already on the host.

```bash
set -euo pipefail
sudo apt-get update
sudo apt-get install -y docker.io curl ca-certificates gnupg
curl -fsSL https://gvisor.dev/archive.key | sudo gpg --dearmor -o /usr/share/keyrings/arena-gvisor.gpg
echo 'deb [arch=amd64 signed-by=/usr/share/keyrings/arena-gvisor.gpg] https://storage.googleapis.com/gvisor/releases release main' | sudo tee /etc/apt/sources.list.d/gvisor.list
sudo apt-get update
sudo apt-get install -y runsc
sudo runsc install
sudo systemctl enable --now docker
sudo systemctl restart docker
runsc --version
sudo docker info
node --version
npm --version
```

Use an operator already authorized for the dedicated Docker socket. Do not make the socket world writable. Confirm runsc points to the genuine installed executable. Reject hosts lacking any required control. Never change to runc to make tests pass.

## Build and accept

From the checkout root, without database secrets, run the following commands. The build uses Debian 13.1 with the signed trixie 20261101 snapshot and Node 22.22.0. Target compiler families are GCC/G++ 14, OpenJDK 21 and CPython 3.13. Verify the actual versions for each image. Check image availability and package security before deployment. Resolve patched base digests under your own release process. The worker pins the resulting local image ID. Changing the image requires fresh acceptance.

```bash
set -euo pipefail
umask 077
npm ci
docker build --pull -t placement-arena:local -f workers/coding/Dockerfile workers/coding
export ARENA_IMAGE="$(docker image inspect --format '{{.Id}}' placement-arena:local)"
docker info --format '{{json .Runtimes}}'
# The legacy worker requires a digest-pinned repository reference.
export CODING_IMAGE="$(docker image inspect --format '{{index .RepoDigests 0}}' placement-arena:local)"
TEST_CODING_SANDBOX=1 node --test tests/coding-sandbox.test.mjs
TEST_ARENA=1 node --test --test-reporter=tap tests/arena.test.mjs
node -e "console.log(JSON.parse(require('fs').readFileSync('.arena-accepted')).versions)"
docker ps -a --filter label=com.yourplacement.coding-sandbox=true
```

Expect two legacy passes and five Arena passes, no skips, all version lines and no new leftover containers. The PID probe reads the specific container’s pids.max and pids.events in the standard systemd or Docker cgroup v2 hierarchy. It fails closed if these files cannot be read. The suite launches hundreds of containers, so budget time and CPU. Investigate any failed version, runtime, resource, PID or cleanup check. Never hand-create the receipt. Protect .arena-accepted and the checkout against writes from untrusted users. The local receipt binds the image, sandbox, registry, tests and starter data. It is an operational gate on a trusted machine. Rerun acceptance after host or runsc changes. Do not deploy untested modifications.

## Connect only after acceptance

Use a separately approved staging database, a trusted server certificate, direct PostgreSQL and a restricted login. After reviewing group membership, a DBA can use these interactive psql commands on that staging instance.

```sql
create role arena_runner login inherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
grant placement_judge to arena_runner;
\password arena_runner
```

Review inherited PUBLIC privileges and revoke unintended grants. Keep database statement parameter logging and client request tracing off for sensitive data. Use a URL-encoded password, sslmode=verify-full and a trusted CA. Only the worker receives this URL. In the same Linux shell with ARENA_IMAGE still exported, run the following.

```bash
read -rs -p 'Staging PostgreSQL URL with sslmode=verify-full: ' CODING_DATABASE_URL
export CODING_DATABASE_URL
node workers/coding/arena.mjs
```

The worker probes the sandbox before heartbeats. Inspect /admin/arena and the read-only verification SQL. Enable only in private staging. Validate references, publish a test problem, then exercise run, custom, submit and hidden failure with two student accounts. Simulate worker loss and confirm stale leases cannot complete. Verify quotas and resource containment under realistic load. Do not expose publicly before independent review. There is no paid compiler dependency. Free infrastructure is conditional and may lack Docker, necessary kernel controls, sufficient memory or sustained CPU.

### Restore the existing arena_runner credential

Look up the original URL in your operator secret store first. If it is unavailable, rotate only the existing `arena_runner` password after the database owner approves the specific staging project and a brief worker interruption. Stop any worker using that role. Keep the old login name, endpoint, grants and certificate configuration. The worker credential is a PostgreSQL login.

In Ubuntu, use the staging project's authorized DBA username and approved connection endpoint. Set `sslrootcert` to the trusted CA for that endpoint. Setting `-W` lets `psql` prompt for the DBA password. [Supabase psql setup](https://supabase.com/docs/guides/database/psql) · [PostgreSQL TLS verification](https://www.postgresql.org/docs/current/libpq-ssl.html)

```bash
psql -X -W 'host=STAGING_DB_HOST port=5432 dbname=postgres user=STAGING_DBA sslmode=verify-full sslrootcert=/absolute/path/to/staging-ca.crt'
```

In that session, verify the connection and inspect role attributes, membership, and RPC access. The role should be able to log in and inherit `placement_judge`, with elevated privilege flags false. Expect worker RPC execution and no direct access to the private Arena schema. If either role or the RPC is missing, or the grants differ, resolve that with the DBA before rotating.

```sql
\conninfo
select rolname, rolcanlogin, rolinherit, rolsuper, rolcreatedb,
       rolcreaterole, rolreplication, rolbypassrls
from pg_roles
where rolname in ('arena_runner', 'placement_judge');

select granted.rolname as granted_role
from pg_auth_members as memberships
join pg_roles as granted on granted.oid = memberships.roleid
where memberships.member = to_regrole('arena_runner');

select pg_has_role(to_regrole('arena_runner'), to_regrole('placement_judge'), 'USAGE') as inherits_judge,
       has_function_privilege(to_regrole('arena_runner'), to_regprocedure('public.arena_worker(text,jsonb)'), 'EXECUTE') as can_execute_worker,
       has_schema_privilege(to_regrole('arena_runner'), to_regnamespace('arena'), 'USAGE') as can_access_private_schema;
```

After approval and successful checks, run this command inside the same `psql` session. Enter a new password at its hidden prompts and save it to the operator secret store. This changes only the password on `arena_runner`. [PostgreSQL psql password prompt](https://www.postgresql.org/docs/current/app-psql.html#APP-PSQL-META-COMMAND-PASSWORD)

```text
\password arena_runner
\q
```

Update the worker URL with the new URL-encoded password. Keep the approved endpoint's hostname, port and username format. The worker URL has this form when you specify the CA file explicitly.

```text
postgresql://WORKER_USERNAME:ENCODED_PASSWORD@STAGING_DB_HOST:5432/postgres?sslmode=verify-full&sslrootcert=ENCODED_CA_PATH
```

To check login before starting the worker, use the same `psql -X -W` command with the worker username and enter the new worker password. Run `select current_user;` and `\conninfo`, then quit. Enter the complete worker URL at the hidden [README startup prompt](README.md#powershell-terminal-3--coding-arena-judge-in-ubuntu-wsl). Check the initial heartbeat and refresh `/admin/arena`.

## Operations

Use a service supervisor with a protected environment, fixed working directory, graceful SIGTERM and enough time to drain an active lease. Restrict network access to the database and administrative needs. Monitor disk, queue age, heartbeats and OOM events. On emergency disable execution in the admin panel and stop the workers. Running jobs can finish. After a hard kill, inspect labeled containers and protected temporary directories for orphans. Remove only confirmed abandoned jobs on a drained host. Restart only after isolation is confirmed. For image rotation drain all jobs, disable execution, stop old workers, back up the database and repeat acceptance. The image lock requires an authorized DBA to reset arena.settings.image, seen and registry before a new image can heartbeat. Revalidate before reopening. Preserve grading history when rolling back the frontend.

## Expanded starter suite · 21 December 2026

The starter set now has 150 cases across 15 problems. Compiler tuning, timing observation, updated seed and acceptance assertions change the receipt key. Use the same full acceptance command above on each intended host. Expect 750 reference case runs plus isolation, boundary and error probes. The local WSL run took about 18 minutes. The server continues to create one isolated container per case.

After the simulation migration, placement_judge can call public.arena_phase with a current lease. Workers tolerate missing phase reporting during a rolling upgrade. Never grant the student role access to this function. Faster polling increases request frequency. Monitor database demand and host capacity. See [benchmark, coverage and versioning procedure](ARENA_BENCHMARK.md). Existing published problems keep their original cases until a reviewed update is explicitly published.
