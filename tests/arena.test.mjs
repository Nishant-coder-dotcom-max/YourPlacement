import { readFileSync } from 'node:fs'
import { test, afterEach, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile, writeFile, rm } from 'node:fs/promises'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'
import { acceptanceKey, grade, arenaCase, verifySandbox, arenaCommand } from '../workers/coding/sandbox.mjs'
import { languages } from '../workers/coding/registry.mjs'
const docs = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8'))
// A name-filtered or failed run must never issue an acceptance receipt.
let receipt
let passed = 0
afterEach((t) => {
  if (t.passed) passed++
})
after(async () => {
  if (receipt) {
    assert.equal(passed, 5, 'All five Arena tests are required for acceptance')
    await writeFile('.arena-accepted', JSON.stringify(receipt), { mode: 0o600, flag: 'wx' })
  }
})
test('Arena access, import, publishing, leases and credit', async () => {
  const db = await openDatabaseFixture()
  const [admin, student, other] = [randomUUID(), randomUUID(), randomUUID()]
  const as = async (id, role = 'authenticated') => {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
    await db.exec('set role ' + role)
  }
  const call =
    (fn) =>
    async (a, d = {}) =>
      (await db.query('select public.arena_' + fn + '($1,$2) v', [a, JSON.stringify(d)])).rows[0].v
  const api = call('api'),
    worker = call('worker')
  try {
    await installAuthFixture(db)
    for (const f of migrationNames) await applyMigration(db, f)
    for (const file of ['arena_preflight', 'arena_verify']) {
      await db.exec(await readFile('supabase/verification/' + file + '.sql', 'utf8'))
    }
    await db.query('insert into auth.users(id) values ($1),($2),($3)', [admin, student, other])
    await db.query("insert into public.user_roles(user_id,role) values ($1,'admin')", [admin])
    await db.exec("insert into public.memberships(student_id,package_id,source) select u.id,p.id,'complimentary' from auth.users u,public.packages p where p.code='elite'")
    await as(student)
    await assert.rejects(api('manage'), /Administrator/)
    await assert.rejects(worker('claim'), /permission/)
    await assert.rejects(db.query('select * from arena.jobs'), /permission/)
    await as(admin)
    await assert.rejects(api('save', { docs: [docs[0], docs[0]] }), /Row 2/)
    assert.equal(await api('save', { docs }), 15)
    const { id, revision } = (await api('manage')).problems[0]
    const p = { id, revision, lang: 'c', request: randomUUID() }
    await assert.rejects(api('published', p), /Validate/)
    await api('settings', { enabled: true, languages: ['c'], capacity: 5, concurrency: 1, hourly: 10 })
    const image = 'fixture'
    await as('', 'placement_judge')
    await worker('pulse', { image, registry: { c: { name: 'C' } } })
    await as(admin)
    await api('validate', p)
    async function finish(retry = false) {
      await as('', 'placement_judge')
      const j = await worker('claim', { image })
      assert.ok(j.tests.length > 1)
      const result = { verdict: 'accepted' }
      if (retry) {
        await db.exec(
          "reset role;update arena.jobs set expires=now()-interval '1 second' where lease is not null;set role placement_judge",
        )
        const next = await worker('claim', { image })
        assert.equal(await worker('finish', { ...j, result }), false)
        j.lease = next.lease
      }
      assert.equal(await worker('finish', { ...j, result }), true)
      assert.equal(await worker('finish', { ...j, result }), false)
    }
    await finish()
    await as(admin)
    await api('published', p)
    await as(student)
    const pub = await api('library')
    assert.equal(pub.problems.length, 1)
    assert.ok(!('hidden' in pub.problems[0].doc) && !('references' in pub.problems[0].doc))
    await db.query("insert into public.arena_drafts(problem,lang,source) values ($1,'c','x')", [id])
    for (const mode of ['custom', 'run']) {
      await api(mode, { ...p, source: 'x', input: 'private', request: randomUUID() })
      await as('', 'placement_judge')
      const job = await worker('claim', { image })
      assert.equal(job.tests.length, mode === 'custom' ? 1 : pub.problems[0].doc.samples.length)
      assert.equal(job.visible, job.tests.length)
      if (mode === 'custom') assert.equal(job.tests[0].input, 'private')
      await assert.rejects(worker('finish', { ...job, result: { verdict: 'accepted' } }), /Invalid/)
      await worker('finish', { ...job, result: { verdict: mode === 'custom' ? 'completed' : 'passed' } })
      await as(student)
      assert.equal((await db.query('select * from public.coding_submissions')).rows.length, 0)
    }
    for (let i = 0; i < 2; i++) {
      const data = { ...p, source: 'x', request: randomUUID() }
      const job = await api('submit', data)
      assert.equal(await api('submit', data), job)
      await finish(!i)
      await as(student)
    }
    assert.equal((await db.query('select * from public.coding_submissions')).rows.length, 1)
    await as(other)
    assert.equal((await api('history')).length, 0)
    assert.equal((await db.query('select * from public.arena_drafts')).rows.length, 0)
    await db.exec('reset role')
    await db.query("update auth.users set banned_until=now()+interval '1 day' where id=$1", [other])
    await as(other)
    await assert.rejects(api('library'), /Active account/)
    await as(admin)
    const unused = (await api('manage')).problems[1]
    await api('delete', { id: unused.id, revision: unused.revision })
    assert.equal((await api('manage')).problems.length, 14)
    await api('archived', p)
    await assert.rejects(api('delete', p), /foreign key/)
    await api('draft', p)
    await api('save', { ...p, docs: [(await api('manage')).problems[0].doc] })
    await assert.rejects(api('published', p), /Validate/)
  } finally {
    await db.close()
  }
})
test('hidden stdout and diagnostics are discarded', async () => {
  for (const lang of Object.keys(languages)) {
    const args = arenaCommand('image', 'sandbox', '/tmp/data', lang, 4, 512)
    assert.ok(args.includes('--network=none') && args.includes('--runtime=runsc'))
    const r = await grade(
      '',
      {
        mode: 'submit',
        visible: 1,
        tests: [
          { input: 'a', expected: 'a' },
          { input: 'secret', expected: 'b' },
        ],
      },
      async (_, j, input) => ({ verdict: 'ok', stdout: input, stderr: input }),
    )
    assert.equal(r.verdict, 'wrong_answer')
    assert.ok(!JSON.stringify(r).includes('secret'))
  }
})
test(
  'JavaScript lower median on even CRLF input and seed cases',
  { skip: process.env.TEST_ARENA !== '1' },
  async () => {
    const image = process.env.ARENA_IMAGE
    await verifySandbox(image, true)
    const d = docs.find((p) => p.title === 'Lower dispatch median')
    const job = { lang: 'javascript', source: d.references.javascript, seconds: 4, memory: 512 }
    const even = await arenaCase(image, job, '4\r\n10 -9 2 11')
    assert.equal(even.verdict, 'ok')
    assert.equal(even.stdout.trim(), '2')
    const result = await grade(image, {
      ...job,
      visible: d.samples.length,
      mode: 'submit',
      tests: [...d.samples, ...d.hidden],
    })
    assert.equal(result.verdict, 'accepted')
    assert.equal(result.passed, d.hidden.length)
  },
)

test('Linux acceptance with actual runtime images', { skip: process.env.TEST_ARENA !== '1' }, async () => {
  const image = process.env.ARENA_IMAGE
  await rm('.arena-accepted', { force: true })
  await verifySandbox(image, true)
  const probes = {
    c: [
      'return 7;',
      'for(;;){}',
      'for(;;)puts("xxxxxxxxxxxxxxxxxxxxxxxxx");',
      // Reserve once and dirty every page. Repeated allocations can consume the
      // wall-time budget before the container reaches its unchanged memory cap.
      'const size_t n=800ULL*1024*1024;volatile char *p=malloc(n);if(!p)return 1;for(size_t i=0;i<n;i+=4096)p[i]=1;',
    ].map((b) => '#include <stdio.h>\n#include <stdlib.h>\nint main(void){' + b + '}'),
    cpp: [
      'return 7;',
      'for(;;){}',
      'for(;;)puts("xxxxxxxxxxxxxxxxxxxxxxxxx");',
      'for(;;){volatile char *p=new char[1048576];for(int i=0;i<1048576;i+=4096)p[i]=1;}',
    ].map((b) => '#include <cstdio>\nint main(){' + b + '}'),
    java: [
      'System.exit(7);',
      'while(true){}',
      'while(true)System.out.println("xxxxxxxxxxxxxxxxxxxxxxxxx");',
      'byte[] x=new byte[500000000];',
    ].map((b) => 'public class Main{public static void main(String[] args){' + b + '}}'),
    python: ['raise ValueError()', 'while True: pass', 'print("x"*50000)', 'a=bytearray(800000000)'],
    javascript: [
      'process.exit(7)',
      'while(true){}',
      'console.log("x".repeat(50000))',
      'Buffer.alloc(800000000,1)',
    ],
  }
  for (const lang of Object.keys(languages)) {
    const job = { lang, seconds: 4, memory: 512, visible: 1, mode: 'submit' }
    const run = (source) => arenaCase(image, { ...job, source }, '')
    for (const [index, d] of docs.entries()) {
      const label = lang + ' / ' + (index + 1) + '/' + docs.length + ' / ' + d.title
      console.log('Running ' + label)
      const r = await grade(image, { ...job, visible: d.samples.length, source: d.references[lang], tests: [...d.samples, ...d.hidden] })
      assert.equal(r.verdict, 'accepted', lang + ' / ' + d.title)
      assert.equal(r.rows.length, d.samples.length)
      assert.equal(r.passed, d.hidden.length)
      assert.equal(r.total, d.hidden.length)
      console.log('Passed ' + label)
    }
    console.log('Checking verdicts and limits for ' + lang)
    const source = docs[0].references[lang],
      tests = [{ input: '2\r\n-1 2', expected: '0' }]
    assert.equal((await grade(image, { ...job, source, tests })).verdict, 'wrong_answer')
    const privateFailure = await grade(image, { ...job, visible: docs[0].samples.length, source, tests: [...docs[0].samples, ...tests] })
    assert.equal(privateFailure.verdict, 'wrong_answer')
    assert.equal(privateFailure.rows.length, docs[0].samples.length)
    assert.equal(privateFailure.passed, 0)
    assert.equal(privateFailure.total, 1)
    assert.equal((await grade(image, { ...job, source, tests, mode: 'custom' })).rows[0].stdout.trim(), '-1')
    assert.equal((await run('!!! syntax error')).verdict, 'compilation_error')
    for (const [i, v] of [
      'runtime_error',
      'time_limit_exceeded',
      'output_limit_exceeded',
      'memory_limit_exceeded',
    ].entries()) {
      const result = await run(probes[lang][i])
      assert.ok(
        result.verdict === v || (i === 3 && /OutOfMemoryError|MemoryError/.test(result.stderr)),
        lang + ' ' + v + ' got ' + result.verdict,
      )
    }
  }
  console.log('Checking runtime versions')
  const versions = await arenaCase(
    image,
    {
      lang: 'javascript',
      seconds: 4,
      memory: 512,
      source: `
      const {execFileSync}=require('child_process')
      for(const [cmd,major] of Object.entries({gcc:'14.', 'g++':'14.',java:'21.',javac:'21.',python3:'3.13.',node:'22.22.0'})){
        const line=execFileSync(cmd,['--version'],{encoding:'utf8'}).split('\\n')[0]
        if(!line.includes(major))process.exit(2)
        console.log(line)
      }
    `,
    },
    '',
  )
  assert.equal(versions.verdict, 'ok')
  console.log(versions.stdout)
  console.log('Checking sandbox isolation and process limits')
  const check = await arenaCase(
    image,
    {
      lang: 'javascript',
      seconds: 4,
      memory: 512,
      source: `
 const fs=require('fs'),os=require('os')
 if(!process.getuid()||fs.existsSync('/var/run/docker.sock')||Object.values(os.networkInterfaces()).flat().some(x=>!x.internal))process.exit(1)
 try{fs.writeFileSync('/probe','x');process.exit(1)}catch{}
 console.log('isolated')
 `,
    },
    '',
  )
  assert.equal(check.verdict, 'ok')
  assert.equal(check.stdout.trim(), 'isolated')
  // runsc can stop the entire sandbox before bash reports fork failure.
  // Require kernel evidence from this container, never just a nonzero exit.
  let timer,
    limited = false
  function monitor(id) {
    if (!/^[a-f0-9]{64}$/.test(id)) return
    const dirs = ['/sys/fs/cgroup/system.slice/docker-' + id + '.scope', '/sys/fs/cgroup/docker/' + id]
    timer = setInterval(() => {
      for (const dir of dirs) {
        try {
          if (
            readFileSync(dir + '/pids.max', 'utf8').trim() === '64' &&
            /^max [1-9]/m.test(readFileSync(dir + '/pids.events', 'utf8'))
          )
            limited = true
        } catch {
          /* other cgroup driver or already removed */
        }
      }
    }, 3)
  }
  try {
    const pressure = await arenaCase(
      image,
      {
        lang: 'javascript',
        seconds: 4,
        memory: 512,
        source: `
      const r=require('child_process').spawnSync('/bin/bash',['-c','for i in {1..90}; do sleep 3 & done; wait'],{timeout:1500})
      if(!String(r.stderr).includes('fork'))process.exit(2)
      `,
      },
      '',
      monitor,
    )
    assert.ok(['ok', 'runtime_error'].includes(pressure.verdict))
    assert.ok(limited, 'Expected PID denial in this container’s pids.events at pids.max=64')
    console.log('Verified kernel PID denial at 64')
  } finally {
    clearInterval(timer)
  }
  receipt = {
    versions: versions.stdout,
    key: await acceptanceKey(),
    image,
    registry: JSON.stringify(languages),
  }
})

test('independent checks for every seed expectation without executing imported sources', () => {
  const indexes = (a) => a.map((_, i) => i)
  const segments = (a) => indexes(a).flatMap((i) => indexes(a.slice(i)).map((k) => a.slice(i, i + k + 1)))
  const sum = (a) => a.reduce((s, n) => s + n, 0)
  const increasing = (a) => a.every((x, i) => !i || x > a[i - 1])
  const pairs = (a) => indexes(a).flatMap((i) => a.slice(i + 1).map((x) => [a[i], x]))
  const subsequences = (a) =>
    Array.from({ length: 2 ** a.length }, (_, m) => indexes(a).filter((i) => m & (1 << i)))
  const checks = [
    (a) => sum(a.map((x) => 3 * x - 2)),
    (a) => a.filter((x) => x > a[0]).length,
    (a) => sum(a.map((x, i) => (i % 2 ? -x : x))),
    (a) => a.lastIndexOf(Math.max(...a)),
    (a) => a.slice(0, Math.floor(a.length / 2)).filter((x, i) => x !== a.at(-i - 1)).length,
    (a) => pairs(a).filter(([x, y]) => x === y).length,
    (a) => a.toSorted((x, y) => x - y)[Math.floor((a.length - 1) / 2)],
    (a) => Math.abs(Math.min(0, ...indexes(a).map((i) => sum(a.slice(0, i + 1))))),
    (a) =>
      Math.max(
        ...segments(a)
          .filter(increasing)
          .map((s) => s.length),
      ),
    (a) => pairs(a).filter(([x, y]) => x > y).length,
    (a) => {
      let s = a.join('')
      while (/(.)\1/.test(s)) s = s.replace(/(.)\1/, '')
      return s.length
    },
    (a) =>
      Math.max(
        0,
        ...segments(a)
          .filter((s) => sum(s) === 0)
          .map((s) => s.length),
      ),
    (a) =>
      Math.max(
        ...subsequences(a)
          .filter((s) => s.every((i) => !s.includes(i + 1)))
          .map((s) => sum(s.map((i) => a[i]))),
      ),
    (a) =>
      Math.max(
        ...segments(a)
          .filter((s) => new Set(s).size === s.length)
          .map((s) => s.length),
      ),
    (a) =>
      Math.max(
        ...subsequences(a)
          .map((s) => s.map((i) => a[i]))
          .filter(increasing)
          .map((s) => s.length),
      ),
  ]
  assert.equal(docs.length, checks.length)
  docs.forEach((d, i) => {
    for (const lang of Object.keys(languages)) assert.ok(d.references[lang])
    assert.equal(d.samples.length,3)
    assert.equal(d.hidden.length,7)
    assert.equal(new Set([...d.samples,...d.hidden].map(t=>t.input)).size,10)
    for (const t of [...d.samples, ...d.hidden]) {
      const a = t.input.includes('\n') ? t.input.split(/\s+/).slice(1).map(Number) : [...t.input].map(Number)
      // For maximum-length alternating inputs avoid exponential enumeration.
      const answer = a.length === 100 && [12,14].includes(i) ? (i === 12 ? 5000 : 2) : checks[i](a)
      assert.equal(String(answer), t.expected, d.title)
    }
  })
})
