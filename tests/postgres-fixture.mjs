import { randomUUID } from 'node:crypto'
import { readFile, readdir } from 'node:fs/promises'
import { PGlite } from '@electric-sql/pglite'
import pg from 'pg'

const migrations = new URL('../supabase/migrations/', import.meta.url)
export const migrationNames = (await readdir(migrations)).filter((name) => name.endsWith('.sql')).sort()

export async function applyMigration(db, file) {
  try { await db.exec(await readFile(new URL(file, migrations), 'utf8')) }
  catch (error) { throw new Error(file + ': ' + error.message, { cause: error }) }
}

export async function openDatabaseFixture() {
  if (!process.env.TEST_NATIVE_POSTGRES_URL) return new PGlite()
  const target = new URL(process.env.TEST_NATIVE_POSTGRES_URL)
  if (target.hostname !== '127.0.0.1' || target.pathname !== '/postgres' || target.username !== 'placement_fixture') {
    throw Error('Native tests require a disposable loopback PostgreSQL server with the placement_fixture login.')
  }
  const name = 'placement_test_' + randomUUID().replaceAll('-', '')
  const maintenance = new pg.Client({ connectionString: target.href, connectionTimeoutMillis: 5000 })
  await maintenance.connect()
  let client
  try {
    // Supabase-like roles are cluster-scoped. Serialize native fixtures that share a cluster.
    await maintenance.query("select pg_advisory_lock(hashtext('yourplacement_test_fixture'))")
    await maintenance.query('create database ' + name)
    target.pathname = '/' + name
    client = new pg.Client({ connectionString: target.href, connectionTimeoutMillis: 5000 })
    await client.connect()
  } catch (error) {
    await client?.end()
    await maintenance.end()
    throw error
  }
  return {
    query: (sql, args) => client.query(sql, args),
    exec: (sql) => client.query(sql),
    async close() {
      try {
        await client.end()
        await maintenance.query('drop database ' + name)
      } finally {
        await maintenance.end()
      }
    },
  }
}

export function installAuthFixture(db) {
  return db.exec(`
    do $$
    begin
      if not exists (select 1 from pg_roles where rolname='anon') then create role anon; end if;
      if not exists (select 1 from pg_roles where rolname='authenticated') then create role authenticated; end if;
      if not exists (select 1 from pg_roles where rolname='service_role') then create role service_role; end if;
    end;
    $$;
    create schema auth;
    create table auth.users (
      id uuid primary key,
      created_at timestamptz default now(),
      is_anonymous boolean default false,
      email text,
      raw_user_meta_data jsonb,
      banned_until timestamptz
    );
    create function auth.uid() returns uuid language sql stable as
    'select nullif(current_setting(''request.jwt.claim.sub'', true), '''')::uuid';
    grant usage on schema auth, public to anon, authenticated;
    alter default privileges in schema public grant all on tables to anon, authenticated;
    alter default privileges in schema public grant all on sequences to anon, authenticated;
  `)
}
