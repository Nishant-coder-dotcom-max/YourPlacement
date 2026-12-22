import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'
import { acceptanceKey, grade, verifySandbox } from '../workers/coding/sandbox.mjs'
import { languages } from '../workers/coding/registry.mjs'

const real = process.env.TEST_ADMIN_SANDBOX === '1'
const image = real ? process.env.ARENA_IMAGE : 'fixture'
const docs = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8'))
const settingsMigration = '20261219030000_arena_settings_where.sql'
test('admin-only reference batches on a disabled student judge', async () => {
  if (real) {
    await verifySandbox(image, true)
    const receipt = JSON.parse(await readFile('.arena-accepted', 'utf8'))
    assert.equal(receipt.image, image)
    assert.equal(receipt.registry, JSON.stringify(languages))
    assert.equal(receipt.key, await acceptanceKey())
  }
  const db = await openDatabaseFixture()
  const [admin, student] = [randomUUID(), randomUUID()]
  const as = async (user) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [user])
    await db.exec(user ? 'set role authenticated' : 'set role placement_judge')
  }
  const call = async (fn, a, d = {}) =>
    (await db.query('select public.arena_' + fn + '($1,$2) v', [a, JSON.stringify(d)])).rows[0].v
  const api = (...args) => call('api', ...args)
  const worker = (...args) => call('worker', ...args)
  const registry = Object.fromEntries(Object.keys(languages).map((k) => [k, { name: k }]))
  const target = ({ id, revision }) => ({ id, revision })
  try {
    await installAuthFixture(db)
    for (const file of migrationNames) {
      if (file < settingsMigration) await applyMigration(db, file)
    }
    if (process.env.TEST_ARENA_SAFEUPDATE === '1') {
      assert.ok(process.env.TEST_NATIVE_POSTGRES_URL, 'safeupdate requires the native database fixture')
      await db.exec("load 'safeupdate'")
    }
    await db.query('insert into auth.users(id) values ($1),($2)', [admin, student])
    await db.query("insert into public.user_roles(user_id,role) values ($1,'admin')", [admin])
    await as(admin)
    await api('save', { docs })
    const list = (await api('manage')).problems
    const targets = list.map(target)
    await assert.rejects(api('validate_many', { targets }), /offline/)
    await as('')
    await worker('pulse', { image, registry })
    await as(admin)
    const before = await api('manage')
    const settings = { enabled: true, languages: Object.keys(languages), capacity: 3, hourly: 2, concurrency: 2 }
    const safeUpdate = await db.query("select current_setting('safeupdate.enabled', true) as enabled")
    if (process.env.TEST_ARENA_SAFEUPDATE === '1') assert.equal(safeUpdate.rows[0].enabled, 'on')
    if (safeUpdate.rows[0].enabled === 'on') {
      await assert.rejects(api('settings', settings), /UPDATE requires a WHERE clause/)
    }
    await db.exec('reset role')
    const rpcMetadata = () => db.query(`
      select oid, proowner, proacl, prosecdef, proconfig from pg_proc where oid in (
        'arena.arena_api(text,jsonb)'::regprocedure, 'arena.arena_worker(text,jsonb)'::regprocedure,
        'public.arena_api(text,jsonb)'::regprocedure, 'public.arena_worker(text,jsonb)'::regprocedure
      ) order by oid
    `)
    const metadata = (await rpcMetadata()).rows
    for (const name of migrationNames) if (name >= settingsMigration) await applyMigration(db, name)
    await db.exec("insert into public.memberships(student_id,package_id,source) select u.id,p.id,'complimentary' from auth.users u,public.packages p where p.code='elite'")
    assert.deepEqual((await rpcMetadata()).rows, metadata)
    await as(admin)
    assert.deepEqual(await api('manage'), before)
    await as(student)
    await assert.rejects(api('settings', settings), /Administrator/)
    for (const action of ['manage', 'validate', 'validate_many', 'publish_many', 'published'])
      await assert.rejects(api(action, { targets }), /Administrator/)
    await assert.rejects(db.query('select * from arena.validation_requests'), /permission/)
    await assert.rejects(db.query("select arena.arena_api('manage','{}')"), /permission/)
    await as(admin)
    await assert.rejects(api('settings', { ...settings, capacity: 0 }), /check constraint/)
    assert.deepEqual((await api('manage')).settings, before.settings)
    await api('settings', settings)
    assert.deepEqual((await api('manage')).settings, { ...before.settings, ...settings })
    await as(student)
    const enabledLibrary = await api('library')
    assert.equal(enabledLibrary.online, true)
    assert.deepEqual(enabledLibrary.languages, registry)
    await as(admin)
    await api('settings', before.settings)
    const initial = await api('manage')
    assert.equal(initial.workerOnline, true)
    assert.equal(initial.online, false)
    assert.deepEqual(initial.languages, {})
    assert.equal(initial.validations.length, 75)
    const first = target(list.find((p) => p.doc.title === 'Shift ledger'))
    const second = target(list.find((p) => p.doc.title === 'Last beacon'))
    // Invalid code in a disposable draft tests compiler diagnostics.
    const bad = { ...docs[0], title: 'Broken reference', references: { javascript: 'const = invalid' } }
    await api('save', { docs: [bad] })
    const broken = target((await api('manage')).problems.find((p) => p.doc.title === bad.title))
    await api('validate_many', { targets: [first] })
    assert.equal(await api('validate_many', { targets: [first] }), 0)
    await api('validate_many', { targets: [second, broken] })
    await assert.rejects(api('published', first), /Validate/)
    assert.equal((await api('manage')).waiting, 11)
    await as('')
    for (let i = 0; i < 11; i++) {
      await worker('pulse', { image, registry })
      const job = await worker('claim', { image })
      assert.equal(job.mode, 'validate')
      assert.equal(await worker('claim', { image }), null)
      const lease = { id: job.id, lease: job.lease }
      assert.ok(await worker('running', lease))
      await as(admin)
      assert.equal((await api('manage')).validations.filter((x) => x.status === 'running').length, 1)
      await as('')
      if (!real) break
      const result = await grade(image, job)
      console.log(job.title, job.lang, result.verdict)
      assert.equal(result.verdict, job.title === bad.title ? 'compilation_error' : 'accepted')
      assert.ok(await worker('finish', { ...lease, result }))
    }
    if (!real) {
      await as(admin)
      assert.equal(await api('validate_many', { targets }), 65)
      assert.equal((await api('manage')).settings.pending, 1)
      return
    }
    await worker('pulse', { image, registry })
    await as(admin)
    const done = await api('manage')
    assert.equal(done.waiting, 0)
    assert.equal(done.validations.filter((v) => v.status === 'accepted').length, 10)
    assert.match(done.validations.find((v) => v.problem === broken.id).compiler, /SyntaxError/)
    await assert.rejects(api('publish_many', { targets: [first, broken] }), /Validate/)
    assert.equal((await api('manage')).problems.find((p) => p.id === first.id).state, 'draft')
    assert.equal(await api('publish_many', { targets: [first, second] }), 2)
    await as(student)
    const library = await api('library')
    assert.equal(library.online, false)
    assert.equal(library.problems.length, 2)
    assert.ok(!library.validations && !library.settings)
    for (const action of ['run', 'submit', 'custom'])
      await assert.rejects(
        api(action, { ...first, request: randomUUID(), source: 'x', lang: 'javascript' }),
        /disabled/,
      )
    await as(admin)
    assert.deepEqual(await api('history'), [])
    assert.equal((await api('library')).remaining, before.settings.hourly)
    await api('save', { ...first, docs: [docs[0]] })
    await assert.rejects(api('published', first), /Stale/)
    const updated = (await api('manage')).problems.find((p) => p.id === first.id)
    await assert.rejects(api('published', target(updated)), /Validate/)
    assert.equal((await api('manage')).settings.enabled, false)
  } finally {
    await db.close()
  }
})
