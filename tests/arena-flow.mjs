import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'
import { acceptanceKey, grade, verifySandbox } from '../workers/coding/sandbox.mjs'
import { languages } from '../workers/coding/registry.mjs'

// Optional real grader for the browser fixture. Only the isolated test process receives the job.
async function execute(job) {
  const image = process.env.ARENA_IMAGE
  await verifySandbox(image, true)
  const receipt = JSON.parse(await readFile('.arena-accepted', 'utf8'))
  assert.equal(receipt.image, image)
  assert.equal(receipt.key, await acceptanceKey())
  assert.equal(receipt.registry, JSON.stringify(languages))
  return grade(image, job)
}
if (process.argv.includes('--grade-fixture')) {
  let input = ''
  process.stdin.setEncoding('utf8')
  for await (const s of process.stdin) input += s
  process.stdout.write(JSON.stringify(await execute(JSON.parse(input))))
}
export async function run(job) {
  if (process.platform === 'linux') return execute(job)
  const child = spawn(
    'wsl.exe',
    [
      '-d',
      'Ubuntu-24.04',
      '--cd',
      process.env.ARENA_WSL_DIR,
      '--exec',
      'bash',
      '-lc',
      'set -e; export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"; export ARENA_IMAGE=$(docker inspect --format={{.Id}} placement-arena:local); exec node tests/arena-flow.mjs --grade-fixture',
    ],
    { stdio: ['pipe', 'pipe', 'inherit'] },
  )
  let output = ''
  child.stdout.setEncoding('utf8')
  child.stdout.on('data', (s) => {
    output += s
  })
  child.stdin.end(JSON.stringify(job))
  const [code] = await once(child, 'close')
  assert.equal(code, 0)
  return JSON.parse(output)
}

export async function checkArena(page, base, project) {
  const db = await openDatabaseFixture()
  const [admin, ...students] = Array.from({ length: 5 }, () => randomUUID())
  const [student] = students
  const rpc = (action, data = {}, judge = false, user = admin) =>
    db.transaction(async (tx) => {
      await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [judge ? '' : user])
      await tx.exec(judge ? 'set local role placement_judge' : 'set local role authenticated')
      return (
        await tx.query('select public.arena_' + (judge ? 'worker' : 'api') + '($1,$2) v', [
          action,
          JSON.stringify(data),
        ])
      ).rows[0].v
    })
  const image = 'browser-fixture'
  const registry = Object.fromEntries(
    Object.entries(languages).map(([key, { name, starter }]) => [key, { name, starter }]),
  )
  const pulse = () => rpc('pulse', { image, registry }, true)
  const url = project + '/rest/v1/rpc/arena_api'
  const draftRoute = project + '/rest/v1/arena_drafts**'
  const settingsMigration = '20261219030000_arena_settings_where.sql'
  const realAdmin = process.env.TEST_ADMIN_BROWSER === '1'
  const realGrader = realAdmin || process.env.TEST_STUDENT_BROWSER === '1'
  let timer
  try {
    await installAuthFixture(db)
    for (const migration of migrationNames) {
      if (migration < settingsMigration) await applyMigration(db, migration)
    }
    await db.query('insert into auth.users(id) select unnest($1::uuid[])', [[admin, ...students]])
    await db.query("insert into public.user_roles(user_id,role) values ($1,'admin')", [admin])
    const docs = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8')).slice(0, 2)
    await rpc('save', { docs })
    await page.route(draftRoute, async (route) => {
      const req = route.request(),
        params = new URL(req.url()).searchParams
      const rows = await db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [student])
        await tx.exec('set local role authenticated')
        if (req.method() === 'POST') {
          const { problem, lang, source } = req.postDataJSON()
          await tx.query(
            'insert into public.arena_drafts(problem,lang,source) values ($1,$2,$3) on conflict(student,problem,lang) do update set source=excluded.source',
            [problem, lang, source],
          )
          return []
        }
        return (
          await tx.query('select source from public.arena_drafts where problem=$1 and lang=$2', [
            params.get('problem').slice(3),
            params.get('lang').slice(3),
          ])
        ).rows
      })
      await route.fulfill({ json: rows })
    })
    let admission=0
    await page.route(url, async (route) => {
      const { action, data } = route.request().postDataJSON()
      try {
        const user = ['library', 'history', 'run', 'job', 'custom', 'submit'].includes(action)
          ? student
          : admin
        const started=performance.now()
        const json=await rpc(action,data,false,user)
        if(['run','custom','submit'].includes(action))admission=Math.round(performance.now()-started)
        await route.fulfill({json})
      } catch (e) {
        await route.fulfill({ status: 400, json: { message: e.message } })
      }
    })
    await page.goto(base + '/admin/arena')
    const button = (name) => page.getByRole('button', { name, exact: true })
    await page.getByText('Worker Offline', { exact: true }).waitFor()
    await pulse()
    timer = setInterval(pulse, 10000)
    await button('Refresh').click()
    await page.getByText('Worker Online', { exact: true }).waitFor()
    assert.equal(await button('Publish').first().isDisabled(), true)
    await button('Edit').first().click()
    assert.equal(await button('Validate References').count(), 3)
    await button('Validate References').last().click()
    await page
      .getByText(/JavaScript · Queued/)
      .first()
      .waitFor()
    await button('Validate All References').click()
    const count = docs.length * Object.keys(registry).length
    await page.getByText(new RegExp(`\\b${count} queued or running`)).waitFor()
    for (let i = 0; i < count; i++) {
      const job = await rpc('claim', { image }, true)
      assert.equal(job.mode, 'validate')
      const lease = { id: job.id, lease: job.lease }
      await rpc('running', lease, true)
      if (job.lang === 'javascript') {
        await button('Refresh').click()
        await page
          .getByText(/JavaScript · Running/)
          .first()
          .waitFor()
      }
      const result = realAdmin ? await run(job) : { verdict: 'accepted' }
      assert.equal(result.verdict, 'accepted')
      assert.ok(await rpc('finish', { ...lease, result }, true))
    }
    await page.getByText(`${count}/${count} passed`, { exact: false }).waitFor()
    const publish = button('Bulk Publish Validated Problems (2)')
    page.once('dialog', (dialog) => dialog.dismiss())
    await publish.click()
    assert.equal((await rpc('library')).problems.length, 0)
    page.once('dialog', (dialog) => dialog.accept())
    await publish.click()
    await page.getByText('2 validated problem(s) published.').waitFor()
    const library = await rpc('library', {}, false, student)
    assert.equal(library.problems.length, 2)
    assert.equal(library.online, false)
    assert.deepEqual(library.languages, {})

    const before = await rpc('manage')
    for (const name of migrationNames) if (name >= settingsMigration) await applyMigration(db, name)
    await db.exec("insert into public.memberships(student_id,package_id,source) select u.id,p.id,'complimentary' from auth.users u,public.packages p where p.code='elite'")
    const after = await rpc('manage')
    assert.deepEqual({ ...after.settings, seen: before.settings.seen }, before.settings)
    assert.deepEqual(after.problems, before.problems)
    assert.equal(after.validations.filter(({ status }) => status === 'accepted').length, count)

    const limits = { capacity: 3, hourly: 1, concurrency: 2 }
    const enabledLanguages = Object.keys(registry).sort()
    await assert.rejects(
      rpc('settings', { enabled: true, languages: enabledLanguages, ...limits }, false, student),
      /Administrator/,
    )
    await page.getByLabel('Student execution', { exact: true }).check()
    for (const lang of enabledLanguages) await page.getByLabel(lang, { exact: true }).check()
    for (const [name, value] of Object.entries(limits)) {
      await page.getByLabel(name, { exact: true }).fill(String(value))
    }
    await button('Apply limits').click()
    await page.getByRole('status').getByText('Updated', { exact: true }).waitFor()
    await page.getByText(/Student execution enabled/).waitFor()
    await pulse()
    await page.reload()
    await page.getByText('Worker Online', { exact: true }).waitFor()
    assert.equal(await page.getByLabel('Student execution', { exact: true }).isChecked(), true)
    for (const lang of enabledLanguages)
      assert.equal(await page.getByLabel(lang, { exact: true }).isChecked(), true)
    for (const [name, value] of Object.entries(limits)) {
      assert.equal(await page.getByLabel(name, { exact: true }).inputValue(), String(value))
    }
    const { settings } = await rpc('manage')
    assert.equal(settings.image, before.settings.image)
    assert.deepEqual(settings.registry, before.settings.registry)
    assert.ok(Date.parse(settings.seen) > Date.parse(before.settings.seen))

    const { id, revision } = library.problems[0]
    await page.setViewportSize({ width: 1440, height: 900 })
    await page.goto(base + '/arena?problem=' + id)
    const selector = page.getByLabel('Language', { exact: true })
    await selector.waitFor()
    assert.deepEqual(
      await selector.locator('option').evaluateAll((options) => options.map((option) => option.value).sort()),
      enabledLanguages,
    )
    for (const lang of enabledLanguages) await selector.selectOption(lang)
    const queued = page.waitForResponse(
      (response) => response.url() === url && response.request().postDataJSON().action === 'run',
    )
    await button('Run Code').click()
    const response = await queued
    assert.ok(response.ok(), await response.text())
    const firstJob = await response.json()

    const enqueue = (user) =>
      rpc('run', { id, revision, lang: 'c', source: 'fixture', request: randomUUID() }, false, user)
    await enqueue(students[1])
    await enqueue(students[2])
    await assert.rejects(enqueue(students[3]), /Queue busy/)
    assert.equal((await rpc('library', {}, false, students[3])).queueFull, true)
    const first = await rpc('claim', { image }, true)
    assert.equal(first.id, firstJob)
    assert.ok(await rpc('claim', { image }, true))
    assert.equal(await rpc('claim', { image }, true), null)
    await rpc('finish', { id: first.id, lease: first.lease, result: { verdict: 'passed' } }, true)
    await assert.rejects(enqueue(student), /hourly quota/)
    assert.ok(await rpc('claim', { image }, true))
    assert.ok(await enqueue(students[3]))
    await page
      .locator('.console')
      .getByText(/Hourly quota/)
      .waitFor()
    assert.deepEqual(await rpc('history'), [])
    const validation = (await db.query("select id from arena.jobs where mode='validate' limit 1")).rows[0]
    assert.deepEqual(await rpc('job', validation), [])
    assert.equal((await rpc('library')).remaining, 1)
    await db.exec(
      "update arena.jobs set status='system_error', lease=null where status in ('queued','compiling','running')",
    )
    await rpc('settings', { ...limits, enabled: false, languages: enabledLanguages })
    await page.reload()
    await page
      .locator('.console')
      .getByText(/Student execution disabled/)
      .waitFor()
    await rpc('settings', { ...limits, enabled: true, languages: enabledLanguages, hourly: 12 })
    await page.reload()
    await selector.selectOption('javascript')
    const doc = docs.find((d) => d.title === library.problems[0].doc.title)
    const code = doc.references.javascript
    async function exercise(action, source, verdict, label) {
      const editor = page.locator('.cm-content')
      await editor.click()
      await page.keyboard.press('Control+a')
      await page.keyboard.insertText(source)
      await page.getByText('Draft saved', { exact: true }).waitFor()
      if (action === 'custom') {
        await button('Custom Input').click()
        await button('Use sample input').click()
        assert.equal(await page.getByLabel('Custom standard input').inputValue(), doc.samples[0].input)
      }
      const clicked=performance.now()
      const queued = page.waitForResponse(
        (r) => r.url() === url && r.request().postDataJSON().action === action,
      )
      await button(
        action === 'submit' ? 'Submit Code' : action === 'run' ? 'Run Code' : 'Run Custom Input',
      ).click()
      const response = await queued
      assert.ok(response.ok(), await response.text())
      const id = await response.json()
      const received=performance.now()
      const job = await rpc('claim', { image }, true)
      assert.equal(job.id, id)
      assert.equal(job.source, source)
      const lease = { id, lease: job.lease }
      await rpc('running', lease, true)
      const grading=performance.now()
      const result = realGrader
        ? await run(job)
        : {
            verdict,
            rows: Array.from({length:verdict==='compilation_error'?1:job.visible},()=>({
                verdict: ['passed', 'completed', 'accepted'].includes(verdict) ? 'ok' : verdict,
                stdout: 'sample',
                stderr: '',
              })),
            passed: verdict === 'accepted' ? doc.hidden.length : 0,
          }
      assert.equal(result.verdict, verdict)
      const finished=performance.now()
      await rpc('finish', { ...lease, result }, true)
      const saved=performance.now()
      const [detail] = await rpc('job', { id }, false, student)
      assert.deepEqual(await rpc('job', { id }, false, students[1]), [])
      assert.equal(detail.samples.length, action==='custom'?1:doc.samples.length)
      assert.equal(job.visible,detail.samples.length)
      assert.equal(job.tests.length, job.visible+(action==='submit'?doc.hidden.length:0))
      assert.equal(detail.result.rows.length, verdict==='compilation_error'?1:job.visible)
      assert.equal(detail.result.hiddenTotal, action === 'submit' ? doc.hidden.length : 0)
      if (verdict === 'compilation_error') assert.equal(detail.result.hiddenDone, 0)
      await page.locator('.console .result strong').filter({ hasText: label }).waitFor()
      assert.equal(detail.samples[0].input, doc.samples[0].input)
      assert.equal(
        detail.result.hiddenDone,
        action === 'submit' && verdict !== 'compilation_error' ? doc.hidden.length : 0,
      )
      assert.equal(detail.result.hiddenPassed, verdict === 'accepted' ? doc.hidden.length : 0)
      console.log(realGrader ? 'gVisor' : 'fixture', action, verdict, JSON.stringify({clickToReceipt:Math.round(received-clicked),admission,claimAndRunning:Math.round(grading-received),grading:Math.round(finished-grading),save:Math.round(saved-finished),sync:Math.round(performance.now()-saved)}))
    }
    await exercise('run', code, 'passed', 'Samples passed')
    await exercise('custom', code + '\n', 'completed', 'Custom run completed')
    assert.equal((await rpc('library', {}, false, student)).problems[0].solved, 0)
    await exercise('submit', 'console.log(-123456)', 'wrong_answer', 'Wrong Answer')
    await exercise('submit', 'const =', 'compilation_error', 'Compilation Error')
    await exercise('submit', 'throw Error("invalid")', 'runtime_error', 'Runtime Error')
    await exercise('submit', 'while(true){}', 'time_limit_exceeded', 'Time Limit Exceeded')
    await exercise('submit', code, 'accepted', 'Accepted')
    await page
      .locator('.heading')
      .getByText(/Solved/)
      .waitFor()
    await button('Review source').click()
    await page.locator('.console pre').filter({ hasText: 'const tokens' }).first().waitFor()
    await page.locator('.console').getByText('Next Problem →').click()
    await page.getByRole('heading', { name: library.problems[1].doc.title }).waitFor()
    await page.getByText('Previous Problem').click()
    await selector.selectOption('javascript')
    await page.locator('.cm-content').filter({ hasText: 'const tokens' }).waitFor()
    assert.equal((await rpc('library', {}, false, student)).score, doc.marks)
    if (process.env.ARENA_SCREENSHOT) await page.screenshot({ path: process.env.ARENA_SCREENSHOT })
    await button('Submissions').click()
    await page
      .locator('.history')
      .getByText(/Accepted/)
      .waitFor()
    await button('View details & source').first().click()
    await page.locator('.console pre').filter({ hasText: 'const tokens' }).first().waitFor()
    for (const width of [375, 768, 1440]) {
      await page.setViewportSize({ width, height: 850 })
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
    }
    clearInterval(timer)
    await db.exec("update arena.settings set seen=now()-interval '50 seconds' where singleton")
    await page.reload()
    await page
      .locator('.console')
      .getByText(/Worker offline/)
      .waitFor()
    assert.ok(await button('Submit Code').isDisabled())
  } finally {
    clearInterval(timer)
    await page.unroute(draftRoute)
    await page.unroute(url)
    await db.close()
  }
}
