import assert from 'node:assert/strict'
import { localProvider, reconcile } from '../workers/payments/provider.mjs'
import { randomBytes, randomUUID } from 'node:crypto'
import { test } from 'node:test'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'

test('pilot access and ownership', async (t) => {
  const db = await openDatabaseFixture()
  t.after(() => db.close())
  await installAuthFixture(db)
  for (const file of migrationNames) await applyMigration(db, file)
  const [user, other, admin] = [randomUUID(), randomUUID(), randomUUID()]
  const query = async (sql, ...args) => (await db.query(sql, args)).rows
  const one = async (...args) => (await query(...args))[0]
  const as = async (id) => {
    await db.exec('reset role')
    await query("select set_config('request.jwt.claim.sub',$1,false)", id)
    await db.exec('set role authenticated')
  }
  await query('insert into auth.users(id) values ($1),($2),($3)', user, other, admin)
  await query("insert into public.user_roles(user_id,role) values($1,'admin')", admin)
  assert.equal(
    (
      await one(
        "select count(distinct topic_id)::int n from questions where source='Original pilot exercises'",
      )
    ).n,
    89,
  )
  await as(user)
  const enroll = (code) =>
    query(
      "select enroll_plan((p->>'id')::uuid,(p->>'revision')::uuid) from jsonb_array_elements(my_membership()->'plans') p where p->>'code'=$1",
      code,
    )
  await enroll('elite')
  assert.equal((await query('select * from batch_topics where category_id is not null')).length, 89)
  const { batch, topic } = await one(
    "select batch_id batch,topic_id topic from batch_topics join topics t on topic_id=t.id where title='Figure series'",
  )
  await query('insert into enrollments(student_id,batch_id) values ($1,$2)', user, batch)
  const items = await query('select * from get_practice_questions($1,$2)', batch, topic)
  assert.equal(items.length, 1)
  assert.ok(items[0].instructions.includes('■'))
  assert.equal(JSON.parse(items[0].instructions.slice(7)).figures.length, 6)
  await assert.rejects(query("insert into curriculum_categories(title) values ('bad')"))
  const studio = async (action, payload = {}) => (await one('select studio($1,$2) v', action, payload)).v
  const home = await studio('home')
  assert.ok(home.presets.length >= 10)
  await assert.rejects(query('select * from pilot.sessions'))
  assert.equal((await query('select * from studio_questions')).length, 0)
  await db.exec('reset role; update studio_questions set prep=0 where is_published')
  await as(user)
  for (const level of ['medium', 'hard']) {
    for (const kind of home.presets.find((p) => p.title === 'Campus sampler').sections) {
      const practice = await studio('start', { kind, level })
      assert.equal(practice.task.difficulty, level)
      await studio('delete', { id: practice.id })
    }
  }
  let state = await studio('start', { preset: home.presets.find((p) => p.title === 'Campus sampler').id })
  const id = state.id
  await as(other)
  await assert.rejects(studio('resume', { id }), /unavailable/)
  await as(user)
  for (let pos = 0; pos < 11; pos++) {
    assert.equal(state.pos, pos)
    assert.equal(state.task.answers, undefined)
    assert.equal(state.task.audio, undefined)
    if (state.task.listen) {
      assert.ok((await studio('play', { id, pos })).sound)
      await assert.rejects(studio('play', { id, pos }), /limit|quota_exhausted/)
    }
    const start = await studio('begin', { id, pos })
    assert.equal((await studio('resume', { id })).deadline, start.deadline)
    state = await studio('answer', {
      id,
      pos,
      answer: state.task.kind === 'reading' ? state.task.choices[0] : 'test',
    })
  }
  assert.equal(state.result.length, 11)
  assert.equal(state.result[7].correct, true)
  assert.equal(state.result[6].correct, false)
  await studio('delete', { id })
  assert.equal((await studio('home')).history.length, 0)
  const member = async (code = null) => (await one('select my_membership($1) m', code)).m
  assert.ok((await member()).plans.every((p) => p.price === 0))
  await assert.rejects(query('select pilot.studio($1,$2)', 'home', {}))
  assert.equal((await query("update platform_config set mode='freemium' where id=1 returning *")).length, 0)
  await as(admin)
  await query('update memberships set revoked=now() where student_id=$1', user)
  await db.exec(
    "reset role; update pilot.activity set occurred=now()-interval '1 day' where feature='communication'",
  )
  await as(user)
  await enroll('starter')
  await as(admin)
  await query("update platform_config set mode='freemium' where id=1")
  await query("update feature_limits set free_limit=0 where feature='aptitude'")
  const elite = (await member()).plans.find((p) => p.code === 'elite')
  await as(user)
  assert.equal((await query('select * from get_practice_questions($1,$2)', batch, topic)).length, 0)
  await assert.rejects(query('select submit_practice_answer($1,$2,$3,$4)', batch, topic, items[0].id, {}))
  await assert.rejects(studio('start', { preset: home.presets[0].id }))
  for (let i = 0; i < 2; i++) await studio('start', { kind: 'read', level: 'any' })
  await assert.rejects(studio('start', { kind: 'read', level: 'any' }), /limit|quota_exhausted/)
  await as(admin)
  const grant = 'select grant_membership($1,$2)'
  await query(grant, user, elite.id)
  await assert.rejects(query(grant, user, elite.id), /covered/)
  await as(user)
  assert.ok((await member()).plans.every((p) => !p.eligible))
  assert.equal((await query('select * from get_practice_questions($1,$2)', batch, topic)).length, 1)
  await as(admin)
  await query('update memberships set revoked=now() where student_id=$1', user)
  await as(user)
  assert.equal((await member()).history[0].active, false)
  assert.equal((await one("select arena_api('library') a")).a.limited, true)
  for (const action of ['run', 'submit', 'custom'])
    await assert.rejects(
      query('select arena_api($1,$2)', action, { id: randomUUID() }),
      /enrollment_required/,
    )
  await as(admin)
  await query('update interview_limits set enabled=true where id=1')
  await db.exec('reset role;set role service_role')
  await assert.rejects(query("select reserve_interview($1,'text',5,'{}')", user), /enrollment_required/)
  await as(admin)
  await query(grant, user, (await member()).plans.find((p) => p.code === 'starter').id)
  await db.exec('reset role;set role service_role')
  await query("select reserve_interview($1,'text',5,'{}')", user)
  await as(user)
  await assert.rejects(query('select import_studio($1,true)', '[]'), /Administrator/)
  await as(admin)
  const draft = { kind: 'open', prompt: 'Describe a challenge', explanation: 'Use a timeline.' }
  const batchImport = async (rows, preview) =>
    query('select import_studio($1,$2)', JSON.stringify(rows), preview)
  await assert.rejects(batchImport([draft, draft], false), /Row 2 duplicates/)
  await batchImport([draft], true)
  await batchImport([draft], false)
  await assert.rejects(
    query("insert into studio_assets(title,mime,body) values('bad','image/png','PHN2Zz4=')"),
  )
  await as(user)
  await assert.rejects(query('select payment_history(true)'), /Administrator/)
  await assert.rejects(query('select pilot.test_event($1)', {}), /permission/)
  const provider = localProvider(randomBytes(32))
  const create = async (plan, key) => (await one('select pilot.test_order($1,$2,$3) o', user, plan, key)).o
  const apply = async (e) => (await one('select pilot.test_event($1) status', e)).status
  const deliver = (id, status) => reconcile(provider, provider.simulate(id, status), apply)
  const pro = (await member()).plans.find((p) => p.code === 'pro')
  await db.exec('reset role')
  await query('update memberships set revoked=now() where student_id=$1 and revoked is null', user)
  await assert.rejects(create(pro.id, randomUUID()), /disabled/)
  await db.exec("set pilot.test_payments='enabled'")
  const key = randomUUID()
  const order = await create(pro.id, key)
  assert.equal((await create(pro.id, key)).id, order.id)
  await assert.rejects(create(pro.id, randomUUID()), /unique/)
  assert.equal(order.amount, 19900)
  provider.register(order)
  assert.equal(await deliver(order.id, 'pending'), 'pending')
  assert.equal(await deliver(order.id, 'failed'), 'failed')
  const capture = provider.simulate(order.id, 'captured')
  await assert.rejects(reconcile(provider, { ...capture, signature: '0'.repeat(64) }, apply), /signature/)
  const event = provider.verify(capture.raw, capture.signature)
  for (const change of [
    { amount: 10 },
    { currency: 'USD' },
    { method: 'card' },
    { providerOrder: 'other' },
  ]) {
    await assert.rejects(apply({ ...event, ...change }), /Mismatched/)
  }
  assert.equal(await reconcile(provider, capture, apply), 'captured')
  assert.equal(await reconcile(provider, capture, apply), 'captured')
  assert.equal(await deliver(order.id, 'failed'), 'captured')
  assert.equal(await deliver(order.id, 'captured'), 'captured')
  await assert.rejects(create(pro.id, randomUUID()), /covered/)
  assert.equal((await member()).history.filter((h) => h.active).length, 1)
  const upgrade = await create(elite.id, randomUUID())
  assert.ok(upgrade.amount < 29900)
  provider.register(upgrade)
  assert.equal(await deliver(upgrade.id, 'captured'), 'captured')
  assert.equal((await member()).history.filter((h) => h.active).length, 1)
  assert.equal(await deliver(upgrade.id, 'refunded'), 'refunded')
  assert.equal(await deliver(upgrade.id, 'captured'), 'refunded')
  assert.ok((await member()).history.every((h) => !h.active))
  await as(other)
  assert.equal((await one('select payment_history() m')).m.orders.length, 0)
  await as(admin)
  assert.equal((await one("select payment_history(true,'refunded') m")).m.orders.length, 1)
  await query("update platform_config set mode='free_launch' where id=1")
  await query(grant, user, elite.id)
  const group = await one(
    "insert into studio_presets(title,sections,is_published) select 'Group fixture',jsonb_build_array('group:'||id),true from studio_material where title='listening' returning id",
  )
  await as(user)
  let g = await studio('start', { preset: group.id })
  assert.equal(g.total, 2)
  await assert.rejects(studio('begin', { id: g.id, pos: 0 }), /Play/)
  const step = { id: g.id, pos: 0 }
  await studio('play', step)
  await studio('begin', step)
  g = await studio('answer', { ...step, answer: 'Thursday' })
  assert.equal(g.task.listen, false)
  await db.exec('reset role')
  await query("update platform_config set mode='maintenance' where id=1")
  await as(user)
  await assert.rejects(studio('start', { kind: 'short', level: 'any' }), /service_unavailable/)
  await assert.rejects(
    query('select * from get_practice_questions($1,$2)', batch, topic),
    /service_unavailable/,
  )
  await studio('begin', { id: g.id, pos: 1 })
  await db.exec('reset role')
  await query("update pilot.sessions set deadline=now()-interval '1 minute' where id=$1", g.id)
  await as(user)
  assert.equal((await studio('answer', { id: g.id, pos: 1, answer: 'Lab two' })).result[1].answer, null)
  await as(admin)
  await query("update platform_config set mode='freemium' where id=1")
  await query(grant, other, pro.id)
  await as(other)
  assert.equal((await one("select has_access('arena') ok")).ok, true)
  assert.equal((await one("select has_access('interview') ok")).ok, false)
  await db.exec('reset role')
  await query(
    "update memberships set created_at=now()-interval '31 days',expires=now()-interval '1 day' where student_id=$1",
    other,
  )
  await as(other)
  assert.equal((await one("select has_access('arena') ok")).ok, false)
  assert.equal((await member()).history[0].active, false)
  await db.exec('reset role')
  await query("update pilot.sessions set created_at=now()-interval '31 days' where id=$1", g.id)
  assert.equal(Number((await one('select purge_studio() n')).n), 1)
  await as(other)
  assert.equal((await one("select access_notice('technical',$1) a", batch)).a.plans.length, 2)
})
