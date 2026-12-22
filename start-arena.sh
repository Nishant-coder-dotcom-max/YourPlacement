#!/usr/bin/env bash
set +x
set +a
set -euo pipefail
unset CODING_DATABASE_URL arena_password worker_url

fail() {
    printf '%s\n' "$1" >&2
    exit 1
}

case "${1:-}" in
    ''|--preflight) ;;
    *) fail 'Usage: bash start-arena.sh [--preflight]' ;;
esac
[[ "$#" -le 1 ]] || fail 'Usage: bash start-arena.sh [--preflight]'
[[ "$(uname -s)" == Linux ]] || fail 'Run this script in Ubuntu WSL.'
cd -- "$(dirname -- "${BASH_SOURCE[0]}")"

if [[ -x "$HOME/.nvm/versions/node/v22.22.0/bin/node" ]]; then
    export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
fi
command -v node >/dev/null || fail 'Install or load Linux Node.js in Ubuntu WSL.'
: "${CODING_DOCKER_BINARY:=/usr/bin/docker}"
: "${CODING_DOCKER_SOCKET:=/var/run/docker.sock}"
[[ "$CODING_DOCKER_BINARY" == /* && "$CODING_DOCKER_SOCKET" == /* ]] ||
    fail 'Use absolute Linux paths for Docker and its socket.'
docker_command=("$CODING_DOCKER_BINARY" --host "unix://$CODING_DOCKER_SOCKET")
"${docker_command[@]}" info >/dev/null 2>&1 ||
    fail 'Docker is unavailable. If it is stopped, run sudo systemctl start docker in Ubuntu.'
ARENA_IMAGE="$("${docker_command[@]}" image inspect --format '{{.Id}}' placement-arena:local)" ||
    fail 'The local placement-arena:local image is unavailable.'
[[ "$ARENA_IMAGE" =~ ^sha256:[0-9a-f]{64}$ ]] || fail 'Docker did not return a pinned Arena image ID.'
export ARENA_IMAGE CODING_DOCKER_BINARY CODING_DOCKER_SOCKET
node workers/coding/arena.mjs --preflight
[[ "${1:-}" != --preflight ]] || exit 0

command -v psql >/dev/null || fail 'Install the PostgreSQL client in Ubuntu WSL.'
command -v npm >/dev/null || fail 'Install or load Linux npm in Ubuntu WSL.'
[[ "${NODE_TLS_REJECT_UNAUTHORIZED:-}" != 0 ]] ||
    fail 'Unset NODE_TLS_REJECT_UNAUTHORIZED to use verified PostgreSQL TLS.'

if ! project_ref="$(node --input-type=module <<'NODE'
import { readFileSync } from 'node:fs'
import { parseEnv } from 'node:util'

try {
    const frontend = new URL(parseEnv(readFileSync('.env.local', 'utf8')).VITE_SUPABASE_URL)
    const project = /^([a-z0-9]+)\.supabase\.co$/.exec(frontend.hostname)
    if (frontend.protocol !== 'https:' || !project) process.exit(1)
    process.stdout.write(project[1])
} catch {
    process.exit(1)
}
NODE
)"; then
    fail 'Set VITE_SUPABASE_URL in .env.local to the approved hosted Supabase project.'
fi
arena_host="${ARENA_DB_HOST:-aws-0-ap-northeast-2.pooler.supabase.com}"
arena_ca="${ARENA_DB_CA:-$HOME/.postgresql/root.crt}"
if [[ "$arena_host" =~ ^[a-z0-9-]+\.pooler\.supabase\.com$ ]]; then
    arena_user="arena_runner.$project_ref"
elif [[ "$arena_host" == "db.$project_ref.supabase.co" ]]; then
    arena_user=arena_runner
else
    fail 'Use the approved Supabase session pooler or the direct database host for this project.'
fi
[[ "$arena_ca" == /* && -f "$arena_ca" && -r "$arena_ca" ]] ||
    fail 'Set ARENA_DB_CA to the absolute path of the trusted Supabase CA file.'

printf 'Supabase project %s via %s:5432\n' "$project_ref" "$arena_host"
if ! IFS= read -rs -p 'Existing arena_runner password (hidden): ' arena_password </dev/tty; then
    fail 'Open an interactive Ubuntu terminal to enter the password.'
fi
printf '\n'
[[ -n "$arena_password" ]] || fail 'The worker password is empty.'
trap 'unset arena_password worker_url CODING_DATABASE_URL' EXIT
unset PGHOSTADDR PGSERVICE

if ! role_check="$(
    PGHOST="$arena_host" PGPORT=5432 PGDATABASE=postgres \
        PGUSER="$arena_user" PGPASSWORD="$arena_password" \
        PGSSLMODE=verify-full PGSSLROOTCERT="$arena_ca" PGCONNECT_TIMEOUT=10 \
        psql -X -w -qAt -v ON_ERROR_STOP=1 \
            -c 'BEGIN READ ONLY' \
            -c "SELECT current_user = 'arena_runner'
                AND rolcanlogin AND rolinherit
                AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolreplication OR rolbypassrls)
                AND pg_has_role(current_user, to_regrole('placement_judge'), 'USAGE')
                AND has_function_privilege(current_user, to_regprocedure('public.arena_worker(text,jsonb)'), 'EXECUTE')
                AND NOT has_schema_privilege(current_user, to_regnamespace('arena'), 'USAGE')
                FROM pg_roles WHERE rolname = current_user" \
            -c 'ROLLBACK'
)"; then
    fail 'Could not verify the hosted PostgreSQL login over TLS. Check the host, CA and password.'
fi
[[ "$role_check" == t ]] || fail 'The hosted login did not pass the Arena role and permission checks.'

worker_url="$(
    ARENA_START_HOST="$arena_host" ARENA_START_USER="$arena_user" \
        ARENA_START_CA="$arena_ca" ARENA_START_PASSWORD="$arena_password" \
        node -e '
            const env = process.env
            const query = new URLSearchParams({
                sslmode: "verify-full",
                sslrootcert: env.ARENA_START_CA,
            })
            const user = encodeURIComponent(env.ARENA_START_USER)
            const password = encodeURIComponent(env.ARENA_START_PASSWORD)
            process.stdout.write("postgresql://" + user + ":" + password +
                "@" + env.ARENA_START_HOST + ":5432/postgres?" + query)
        '
)"
unset arena_password
printf 'Hosted TLS login and Arena role verified. Starting the worker.\n'
CODING_DATABASE_URL="$worker_url" npm_config_logs_max=0 exec npm run arena
