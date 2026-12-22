#!/usr/bin/env bash
# Use an existing local image and a disposable database with no network listener.
set -euo pipefail
cd "$(dirname "$0")/.."
export PILOT_FIXTURE_SOCKET
PILOT_FIXTURE_SOCKET=$(mktemp -d /tmp/yp-db.XXXXXXXX)
socket="$PILOT_FIXTURE_SOCKET/socket"
mkdir "$socket"
# The parent directory is mode 0700. Only the child is mounted inside the container.
chmod 733 "$socket"
image=supabase/postgres:15.8.1.060
cid=$(docker run --pull=never --rm -d --network none -v "$socket:/socket" --user postgres --entrypoint bash "$image" -c 'initdb -U placement_fixture -D /tmp/database --auth=trust && exec postgres -D /tmp/database -k /socket -c listen_addresses=')
cleanup() {
  docker stop "$cid" >/dev/null || true
  unlink "$PILOT_FIXTURE_SOCKET/.s.PGSQL.5432" || true
  rmdir "$socket" "$PILOT_FIXTURE_SOCKET" || true
}
trap cleanup EXIT
for n in {1..60}; do
  if [ -S "$socket/.s.PGSQL.5432" ]; then break; fi
  sleep .3
done
ln -s socket/.s.PGSQL.5432 "$PILOT_FIXTURE_SOCKET/.s.PGSQL.5432"
node tests/pilot-native.mjs
