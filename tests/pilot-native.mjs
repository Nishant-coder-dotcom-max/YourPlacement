// Run only in a fresh, empty, private Unix socket fixture.
import { readFile } from 'node:fs/promises'
import pg from 'pg'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { applyMigration, installAuthFixture, migrationNames } from './postgres-fixture.mjs'
const host = process.env.PILOT_FIXTURE_SOCKET
assert.match(host ?? '', /^\/tmp\/yp-db\.[a-zA-Z0-9]+$/)
const pool = new pg.Pool({ host, database: 'postgres', user: 'placement_fixture', max: 10 })
const db = { exec: (sql) => pool.query(sql) }
try {
  await installAuthFixture(db)
  const verify = async (name) =>
    pool.query(await readFile('supabase/verification/pilot_' + name + '.sql', 'utf8'))
  const inspect = async name => (await pool.query(await readFile('supabase/verification/upgrade_'+name+'.sql','utf8'))).rows[0]
  assert.equal((await inspect('inventory')).recorded_versions, null)
  await pool.query(
    'create schema supabase_migrations;create table supabase_migrations.schema_migrations(version text primary key)',
  )
  for (const f of migrationNames) {
    if (f.includes('_curriculum.sql')) {
      await verify('preflight')
      await pool.query("load 'safeupdate'")
    }
    if (f.includes('_plan_enrollment'))
      await pool.query(await readFile('supabase/verification/enrollment_preflight.sql', 'utf8'))
    if (f.includes('_simulations')) {
      await pool.query("insert into public.companies(name,slug,is_published) values('GreenWave','n',true)")
      const pre=await inspect('preflight')
      assert.equal(pre.terms_signature,'99609b245f5b43a798e5e06c798ee54c')
      assert.equal(pre.arena_signature,'334a33a201ed4a4320e9a654f39e2b3d')
      assert.equal(pre.simulation_functions,'0')
      assert.equal(pre.simulation_columns,'0')
    }
    await applyMigration(db, f)
    await pool.query('insert into supabase_migrations.schema_migrations(version) values($1)', [
      f.split('_')[0],
    ])
  }
  await pool.query(await readFile('supabase/verification/simulations_verify.sql','utf8'))
  const post=await inspect('postflight')
  assert.deepEqual(Object.values(post), ['17','16','0',post.unresolved_bindings,'0','2',true,true,true])
  assert.ok(Number(post.unresolved_bindings)>0) // Empty Arena in this isolated rollout.
  for(const doc of JSON.parse(await readFile('supabase/seeds/arena.json','utf8')))
    await pool.query("insert into arena.problems(doc,state) values($1,'published')",[doc])
  assert.equal((await inspect('postflight')).unresolved_bindings,'0')
  const inventory = await readFile('supabase/verification/upgrade_inventory.sql','utf8')
  const row = (await pool.query(inventory)).rows[0]
  assert.ok(Object.values(row.schema_markers).every(Boolean), JSON.stringify(row.schema_markers))
  assert.deepEqual(row.recorded_versions, migrationNames.map(f => f.split('_')[0]))
  const after = await pool.query(await readFile('supabase/verification/enrollment_verify.sql', 'utf8'))
  assert.deepEqual(Object.values(after.at(-4).rows[0]), [false, false, true, false, false, false])
  for (const check of after.slice(-3)) assert.equal(check.rows[0].expected_zero, '0')
  const results = await verify('verify')
  assert.equal(results.at(-1).rows.length, 0)
  assert.equal(results.at(-2).rows[0].expected_zero, '0')
  assert.deepEqual(Object.values(results.at(-3).rows[0]), [false, false, true, false])
  console.log('PASS: preflight, safeupdate migrations and postflight privileges')
  const uid = randomUUID()
  await pool.query('insert into auth.users(id) values($1)', [uid])
  await pool.query("update platform_config set mode='freemium' where id=1")
  const { id, revision } = (await pool.query("select id,revision from packages where code='starter'")).rows[0]
  const race = (enroll) =>
    Promise.all(
      Array.from({ length: 10 }, async () => {
        const client = await pool.connect()
        try {
          await client.query('begin')
          await client.query("select set_config('request.jwt.claim.sub',$1,true)", [uid])
          await client.query('set local role authenticated')
          if (enroll) await client.query('select enroll_plan($1,$2)', [id, revision])
          else await client.query("select studio('start',$1)", [{ kind: 'read', level: 'any' }])
          await client.query('commit')
          return true
        } catch (e) {
          await client.query('rollback')
          assert.match(e.message, enroll ? /already_enrolled/ : /quota_exhausted/)
          return false
        } finally {
          client.release()
        }
      }),
    )
  // Start first but request the lock last. The winning pass must still be visible.
  const earlier = await pool.connect()
  try {
    await earlier.query('begin')
    await earlier.query("select set_config('request.jwt.claim.sub',$1,true)", [uid])
    await earlier.query('set local role authenticated')
    assert.equal((await race(true)).filter(Boolean).length, 1)
    await assert.rejects(earlier.query('select enroll_plan($1,$2)', [id, revision]), /already_enrolled/)
  } finally {
    await earlier.query('rollback')
    earlier.release()
  }
  assert.equal((await pool.query('select count(*) from memberships where student_id=$1',[uid])).rows[0].count,'1')
  assert.equal((await race(false)).filter(Boolean).length, 2)
  console.log('PASS: one membership and two Studio starts across ten concurrent connections each')
} finally {
  await pool.end()
}
