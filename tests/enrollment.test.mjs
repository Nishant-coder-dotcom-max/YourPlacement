import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'

test('plan migration, registration, direct authorization, pricing, limits and history', async (t) => {
  const db = await openDatabaseFixture()
  t.after(() => db.close())
  await installAuthFixture(db)
  const q = async (sql, ...args) => (await db.query(sql, args)).rows
  const value = async (...args) => Object.values((await q(...args))[0])[0]
  const as = async (id) => {
    await db.exec('reset role')
    await q("select set_config('request.jwt.claim.sub',$1,false)", id)
    await db.exec('set role authenticated')
  }
  const [admin, legacy, user, essentials, pro, elite, other] = Array.from({ length: 7 }, () => randomUUID())
  const before = migrationNames.filter((f) => f < '20261220070000')
  for (const f of before) await applyMigration(db, f)
  await q('insert into auth.users(id) values($1),($2)', admin, legacy)
  await q("insert into user_roles(user_id,role) values($1,'admin')", admin)
  const version = await value(
    "insert into memberships(student_id,package_id,source) select $1,id,'complimentary' from packages where code='pro' returning version",
    legacy,
  )
  for (const f of migrationNames.slice(before.length)) await applyMigration(db, f)
  assert.equal(await value('select version from memberships where student_id=$1', legacy), version)
  await q('insert into auth.users(id) select unnest($1::uuid[])', [user, essentials, pro, elite, other])
  assert.equal(await value('select count(*)::int from memberships'), 1)
  const info = () => value('select my_membership()')
  const plan = async (code) => (await info()).plans.find((p) => p.code === code)
  const enroll = async (code) => {
    const p = await plan(code)
    return value('select enroll_plan($1,$2)', p.id, p.revision)
  }
  const start = () => value("select studio('start',$1)", { kind: 'read', level: 'any' })
  const { batch_id: b, topic_id: topic } = (
    await q(
      "select batch_id,topic_id from batch_topics join batches on batch_id=batches.id where slug='aptitude' and category_id is not null limit 1",
    )
  )[0]
  const items = () => q('select * from get_practice_questions($1,$2)', b, topic)
  // Publish fixture rows privately so no judge or real student records are involved.
  const linked = await value('select id from companies where is_published order by id desc limit 1')
  await q(
    "insert into arena.problems(state,doc) select 'published',jsonb_build_object('title','Intro '||i,'difficulty','Easy','links',$1::jsonb) from generate_series(1,7) i",
    JSON.stringify([{ company: linked }]),
  )
  await q('insert into enrollments(student_id,batch_id) values($1,$2)', user, b)
  await q('update enrollments set progress_percent=42 where student_id=$1 and batch_id=$2', user, b)
  await as(legacy)
  assert.equal(await value("select has_access('arena')"), true)
  await as(user)
  const initial = await info()
  assert.deepEqual(initial.history, [])
  const saved = (state) => state.modules.aptitude.batches.find((row) => row.id === b).progress
  assert.equal(saved(initial), 42)
  assert.equal(await value('select batch_available($1)', b), false)
  assert.deepEqual(
    initial.plans.map((p) => [p.code, p.price, p.paise]),
    [
      ['starter', 0, 0],
      ['essentials', 0, 14900],
      ['pro', 0, 19900],
      ['elite', 0, 29900],
    ],
  )
  await assert.rejects(items(), /enrollment_required/)
  await assert.rejects(q('select open_batch($1)', b), /enrollment_required/)
  await assert.rejects(q('insert into enrollments(student_id,batch_id) values($1,$2)', user, b), /row-level/)
  await assert.rejects(start(), /enrollment_required/)
  await assert.rejects(q('select start_mock_assessment($1)', randomUUID()), /enrollment_required/)
  await assert.rejects(
    q("select submit_practice_answer($1,$2,$3,'{}')", b, topic, randomUUID()),
    /enrollment_required/,
  )
  await assert.rejects(q('select grant_membership($1,$2)', user, initial.plans[3].id), /Administrator/)
  await assert.rejects(q("select * from sample_choices('aptitude')"), /Administrator/)
  await assert.rejects(q('select plan_statistics()'), /Administrator/)
  await assert.rejects(q('select * from pilot.activity'), /permission/)
  for (const action of ['run', 'custom', 'submit'])
    await assert.rejects(q('select arena_api($1,$2)', action, { id: randomUUID() }), /enrollment_required/)
  const all = Object.keys(initial.modules)
  for (const [id, code, full] of [
    [user, 'starter', []],
    [essentials, 'essentials', ['aptitude', 'programming', 'technical', 'communication', 'mock', 'company']],
    [pro, 'pro', ['arena']],
    [elite, 'elite', all],
  ]) {
    await as(id)
    await enroll(code)
    const state = await info()
    assert.equal(state.history.length, 1)
    assert.equal(state.history[0].active, true)
    assert.equal(state.history[0].expires === 'infinity', code === 'starter')
    for (const f of all)
      assert.equal(state.modules[f].level, full.includes(f) ? 'full' : 'limited', code + ' ' + f)
    await assert.rejects(enroll(code), /already_enrolled/)
  }
  const library = async () => (await value("select arena_api('library')")).problems
  await as(pro)
  assert.equal((await library()).length, 7)
  assert.equal(await value("select has_access('company',$1)", linked), true)
  await as(user)
  const sampleLibrary = await library()
  assert.equal(sampleLibrary.length, 5)
  assert.equal(await value('select count(*)::int from companies'), 1)
  assert.equal(await value("select has_access('company',$1)", linked), false)
  await as(admin)
  await q("insert into access_samples(feature,resource) values('arena',$1)", sampleLibrary[0].id)
  await q("insert into access_samples(feature,resource) values('company',$1)", linked)
  await assert.rejects(
    q("insert into access_samples(feature,resource) values('mock',$1)", randomUUID()),
    /published/,
  )
  await assert.rejects(q("update packages set enrollment_open=false where code='starter'"), /valid_price/)
  await as(user)
  assert.equal((await library()).length, 1)
  assert.equal(await value('select id from companies'), linked)
  await assert.rejects(q("select arena_api('submit',$1)", { id: sampleLibrary[1].id }), /package_restricted/)
  assert.equal((await plan('elite')).credit, 0)
  await assert.rejects(q('select interview_access($1)', other), /permission/)
  await q('select open_batch($1)', b)
  assert.equal(saved(await info()), 42)
  assert.equal(await value('select batch_available($1)', b), true)
  const questions = await items()
  assert.ok(questions.length > 0 && questions.length <= 5)
  const actual = questions[0].id
  await as(admin)
  const testQuestion = await value('select admin_save_question($1)', {
    statement: 'Test sum',
    question_type: 'mcq',
    difficulty: 'easy',
    topic_id: topic,
    verification_status: 'verified',
    is_published: true,
    marks: 1,
    options: [
      { option_key: 'A', option_text: 'One' },
      { option_key: 'B', option_text: 'Two' },
    ],
    answer_config: { option_key: 'B' },
  })
  const mocks = await q(
    "insert into mock_assessments(title,duration_minutes,sections,is_published) select 'Timed '||i,10,$1::jsonb,true from generate_series(1,2) i returning id",
    JSON.stringify([{ title: 'Test', question_ids: [testQuestion] }]),
  )
  await q("insert into access_samples(feature,resource) values('mock',$1)", mocks[0].id)
  await as(user)
  assert.equal(await value('select count(*)::int from mock_assessments'), 1)
  await assert.rejects(q('select start_mock_assessment($1)', mocks[1].id), /package_restricted/)
  const snapshot = await value('select start_mock_assessment($1)', mocks[0].id)
  assert.equal(snapshot.questions.length, 1)
  await as(other)
  assert.equal(await value('select has_mock_attempt($1)', mocks[0].id), false)
  await as(admin)
  await q("update feature_limits set free_limit=0 where feature='aptitude'")
  await as(user)
  assert.equal((await items()).length, 0)
  await assert.rejects(
    q("select submit_practice_answer($1,$2,$3,'{}')", b, topic, actual),
    /package_restricted/,
  )
  await as(admin)
  assert.equal(await value("select id from sample_choices('aptitude',$1)", actual), actual)
  await q("insert into access_samples(feature,resource) values ('aptitude',$1)", actual)
  const readId = await value("select id from studio_questions where kind='read' and is_published limit 1")
  await q("insert into access_samples(feature,resource) values ('communication',$1)", readId)
  await as(user)
  assert.deepEqual(
    (await items()).map((x) => x.id),
    [actual],
  )
  await assert.rejects(q("select studio('start',$1)", { kind: 'open', level: 'any' }), /package_restricted/)
  assert.equal((await start()).task.id, readId)
  await start()
  await assert.rejects(start(), /quota_exhausted/)
  assert.equal((await info()).modules.communication.remaining.day, 0)
  await as(admin)
  await q('update interview_limits set enabled=true,minutes=10,daily=4 where id=1')
  await db.exec('reset role;set role service_role')
  const reserve = (mins) => q("select reserve_interview($1,'text',$2,'{}')", user, mins)
  assert.equal((await value('select interview_access($1)', user)).minutes, 5)
  await assert.rejects(reserve(10), /duration_restricted/)
  await reserve(5)
  await db.exec(
    "reset role;update interview_sessions set status='completed' where status='active';set role service_role",
  )
  assert.equal((await value('select interview_access($1)', user)).reason, 'quota_exhausted')
  await assert.rejects(reserve(5), /quota_exhausted/)
  await as(user)
  await enroll('essentials')
  await start()
  await as(admin)
  assert.equal((await value('select plan_statistics()'))[initial.plans[1].id].upgrades, 1)
  await q("update packages set quotas=$1,launch_days=7,limited=limited-'interview' where code='pro'", {
    communication: { hour: 1, day: 2, month: 3, attempts: 4 },
  })
  await as(pro)
  assert.equal((await info()).modules.interview.level, 'limited')
  await as(other)
  assert.equal((await info()).history.length, 0)
  await assert.rejects(
    q('select enroll_plan($1,$2)', initial.plans[2].id, initial.plans[2].revision),
    /plan_changed/,
  )
  await enroll('pro')
  assert.equal((await info()).modules.interview.level, 'disabled')
  const unfinished = await start()
  assert.deepEqual((await info()).modules.communication.remaining, { hour: 0, day: 1, month: 2, attempts: 3 })
  await assert.rejects(start(), /quota_exhausted/)
  await db.exec('reset role')
  assert.equal(
    await value("select expires-created_at=interval '7 days' from memberships where student_id=$1", other),
    true,
  )
  await q(
    "update memberships set created_at=now()-interval '8 days',expires=now()-interval '1 day' where student_id=$1",
    other,
  )
  await as(other)
  assert.equal((await info()).expired, true)
  await assert.rejects(start(), /membership_expired/)
  await assert.rejects(q("select studio('resume',$1)", { id: unfinished.id }), /membership_expired/)
  await as(admin)
  await q("update packages set renewable=false where code='pro'")
  await q("update packages set enrollment_open=false where code='essentials'")
  await q("update packages set launch_paise=99 where code='elite'")
  assert.equal(await value("select count(*)::int from admin_audit_log where operation='price_change'"), 1)
  await as(other)
  await assert.rejects(enroll('pro'), /renewal_disabled/)
  await assert.rejects(enroll('essentials'), /enrollment_closed/)
  await assert.rejects(enroll('elite'), /payment_required/)
  await as(admin)
  await q("update platform_config set mode='freemium' where id=1")
  await as(other)
  await assert.rejects(enroll('elite'), /payment_required/)
  await enroll('starter')
  assert.equal((await info()).history.length, 2)
  await db.exec('reset role')
  assert.equal(await value('select count(*)::int from pilot.orders'), 0)
  assert.equal(await value('select count(*)::int from pilot.transactions'), 0)
})
