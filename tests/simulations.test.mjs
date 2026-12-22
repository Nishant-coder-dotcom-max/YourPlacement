import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { reviewDrafts } from '../workers/coding/review-drafts.mjs'
import { readFile } from 'node:fs/promises'
import {
  openDatabaseFixture,
  installAuthFixture,
  migrationNames,
  applyMigration,
} from './postgres-fixture.mjs'

test('Company simulations · publication, access, clocks, isolation, late grade and recovery', async (t) => {
  const db = await openDatabaseFixture()
  t.after(() => db.close())
  await installAuthFixture(db)
  for (const file of migrationNames) {
    if (file.includes('_simulations')) {
      await db.exec("insert into public.companies(name,slug,is_published) values ('GreenWave','n',true)")
    }
    await applyMigration(db, file)
  }
  await db.exec(await readFile('supabase/verification/simulations_verify.sql', 'utf8'))
  const [admin, student, other] = [randomUUID(), randomUUID(), randomUUID()]
  const as = async (uid) => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [uid])
    await db.exec('set role authenticated')
  }
  const sql = async (q, ...params) => (await db.query(q, params)).rows
  const call = async (op, p = {}) => (await sql('select simulation($1,$2) v', op, JSON.stringify(p)))[0].v
  await sql('insert into auth.users(id) values($1),($2),($3)', admin, student, other)
  await sql("insert into user_roles(user_id,role) values($1,'admin')", admin)
  await as(student)
  assert.deepEqual(await call('list'), [])
  await assert.rejects(call('manage'), /Administrator/)
  await assert.rejects(sql('select * from pilot.simulations'), /permission/)
  await db.exec(
    "reset role; insert into memberships(student_id,package_id,source) select u.id,p.id,'complimentary' from auth.users u,packages p where p.code='elite'",
  )
  await as(admin)
  const m = await call('manage')
  assert.equal(m.templates.length, 17)
  const green = (await sql("select evidence,verified_on,evidence_note from company_roles where company_id=(select id from companies where slug='n')"))[0]
  assert.equal(green.evidence,'Awaiting confirmation')
  assert.equal(green.verified_on,null)
  assert.match(green.evidence_note,/placement cell/)
  const mock = m.templates.find((x) => x.title === 'TCS Mock Test - 1')
  const { id } = mock
  const draft = await call('save', {
    title: 'Test version',
    sections: mock.sections.slice(0, 2),
    role: mock.role_id,
  })
  await assert.rejects(call('published', { id: draft }), /transition/)
  for (const op of ['review', 'published', 'archived']) await call(op, { id: draft })
  await as(student)
  const all = await call('list')
  assert.equal(all.length, 17)
  assert.equal(new Set(all.map((x) => x.company)).size, 16)
  assert.ok(all.every((x) => x.plan.length >= (x.name === 'EPAM' ? 2 : 3)))
  await assert.rejects(call('start', { id }), /unavailable/)
  await db.exec('reset role')
  for (const doc of JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8')))
    await sql("insert into arena.problems(doc,state) values($1,'published')", JSON.stringify(doc))
  await db.exec(
    `update arena.settings set enabled=true,languages='{java}',image='fixture',seen=clock_timestamp(),registry='{"java":{"name":"Java"}}' where singleton`,
  )
  await as(student)
  const first = await call('start', { id })
  assert.equal(first.items.length, 5)
  assert.ok(!JSON.stringify(first).includes('"key"'))
  await assert.rejects(call('answer', { id, index: 0, pos: 1, value: '1' }), /closed/)
  await call('answer', { id, index: 0, pos: 0, value: '1' })
  await call('flag', { id, index: 0, pos: 0, value: true })
  const resumed = await call('start', { id })
  assert.equal(resumed.items[0].answer, '1')
  assert.equal(resumed.items[0].flag, true)
  assert.equal(first.deadline, resumed.deadline)
  await as(other)
  await assert.rejects(call('resume', { id }), /No active/)
  await as(student)
  await call('next', { id, pos: 0 })
  const rapid = await call('next', { id, pos: 1 })
  assert.equal(rapid.items.length, 1)
  assert.equal(rapid.pos, 2)
  await assert.rejects(call('answer', { id, pos: 2, index: 1, value: '1' }), /closed/)
  const advance = async (n) => {
    await db.exec(
      "reset role; update pilot.sittings set begins=begins-interval '" +
        n +
        " seconds' where pos>=0; set role authenticated",
    )
    return call('resume', { id })
  }
  assert.equal((await advance(13)).items[0].index, 1)
  assert.equal((await advance(24)).pos, 3)
  await call('answer', { id, pos: 3, index: 0, value: 'An email draft' })
  assert.equal((await call('next', { id, pos: 3 })).items.length, 2)
  const payload = { id, pos: 4, index: 0, lang: 'java', source: 'class Main{}', request: randomUUID() }
  const job = await call('submit', payload)
  assert.equal(await call('submit', payload), job)
  assert.equal((await advance(5401)).result.at(-1).items[0].status, 'queued')
  assert.ok((await call('submit', { ...payload, index: 1 })).result)
  await db.exec('reset role')
  assert.equal((await sql('select count(*)::int n from arena.jobs'))[0].n, 1)
  assert.equal((await sql("select count(*)::int n from pilot.activity where feature='mock'"))[0].n, 1)
  const claimed = (await sql(`select arena_worker('claim','{"image":"fixture"}') j`))[0].j
  await db.exec('set role placement_judge')
  await sql("select arena_phase($1,$2,'preparing')", job, claimed.lease)
  await as(student)
  await assert.rejects(sql("select arena_phase($1,$2,'saving')", job, claimed.lease), /permission/)
  assert.equal(
    (await sql("select arena_api('job',$1) v", JSON.stringify({ id: job })))[0].v[0].phase,
    'preparing',
  )
  await db.exec('reset role')
  await sql(
    "select arena_worker('finish',$1)",
    JSON.stringify({ id: job, lease: claimed.lease, result: { verdict: 'accepted' } }),
  )
  await as(student)
  const { result } = await call('resume', { id })
  assert.equal(result[0].items[0].marks, 2)
  assert.equal(result[3].items[0].response, 'An email draft')
  assert.equal(result.at(-1).items[0].marks, 20)
  await as(admin)
  assert.equal((await call('analytics', { id })).length, 1)
  const drafts = await reviewDrafts()
  const importDrafts=()=>sql("select arena_api('save',$1) n",JSON.stringify({docs:drafts}))
  assert.equal((await importDrafts())[0].n,15)
  await assert.rejects(importDrafts(),/duplicate/i)
  const library = (await sql("select arena_api('manage') v"))[0].v.problems
  assert.equal(library.filter(p=>p.state==='draft').length,15)
  assert.equal(library.filter(p=>p.state==='published').length,15)
  for(const p of library.filter(p=>p.state==='draft')){
    const original=library.find(old=>old.doc.title+' (Practice v2)'===p.doc.title)
    assert.deepEqual(p.doc,{...original.doc,title:p.doc.title})
  }
  const oneWay = await call('save', {
    role: mock.role_id,
    title: 'One-way navigation',
    sections: [{ ...mock.sections[0], free: false }],
  })
  await call('review', { id: oneWay })
  await call('published', { id: oneWay })
  await as(student)
  assert.equal((await call('start', { id: oneWay })).items.length, 1)
  await assert.rejects(call('answer', { id: oneWay, pos: 0, index: 1, value: '2' }), /closed/)
  assert.equal((await call('forward', { id: oneWay, pos: 0, index: 0 })).items[0].index, 1)
  await assert.rejects(call('answer', { id: oneWay, pos: 0, index: 0, value: '1' }), /closed/)
  const gen = all.find((x) => x.name === 'Cognizant')
  const speaking = await call('start', { id: gen.id })
  assert.deepEqual(
    speaking.items.map((x) => x.kind),
    ['listening', 'choice', 'speaking'],
  )
  await call('answer', { id: gen.id, pos: 0, index: 2, value: 'My synthetic speech transcript.' })
  assert.equal((await call('resume', { id: gen.id })).items[2].answer, 'My synthetic speech transcript.')
  for (const plan of all.filter(p => ![id, gen.id].includes(p.id))) {
    let view = await call('start',{id:plan.id})
    for(const [pos,section] of plan.plan.entries()){
      assert.equal(view.title, section.title)
      assert.equal(view.pos,pos)
      assert.ok(view.items.every(i=> !('key' in i) && !('hidden' in i)))
      view=await call('next',{id:plan.id,pos})
    }
    assert.equal(view.result.length,plan.plan.length)
  }
  await as(other)
  await assert.rejects(call('analytics',{id}), /Administrator/)
  await assert.rejects(call('resume',{id}),/No active/)
  await as(student)
  await db.exec(
    'reset role; update memberships set revoked=now() where revoked is null;set role authenticated',
  )
  await assert.rejects(call('resume', { id: gen.id }), /access required/)
  assert.ok((await call('resume', { id })).result)
})
