import { run } from './arena-flow.mjs'
import { test } from 'node:test'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview, build } from 'vite'
import {
  openDatabaseFixture,
  applyMigration,
  migrationNames,
  installAuthFixture,
} from './postgres-fixture.mjs'

test('Synthetic campus journey, history, clocks, saved writing, code, results, interview setup and authoring', async (t) => {
  const project = 'https://journey.supabase.co'
  process.env.VITE_SUPABASE_URL = project
  process.env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_fixture'
  const cfg = { build: { outDir: 'node_modules/.cache/journey' }, logLevel: 'error' }
  await build(cfg)
  const server = await preview({ ...cfg, preview: { host: '127.0.0.1', port: 0 } })
  t.after(() => server.httpServer.close())
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  const db = await openDatabaseFixture()
  t.after(() => db.close())
  await installAuthFixture(db)
  for (const f of migrationNames) {
    if (f.includes('_simulations')) await db.exec("insert into companies(name,slug,is_published) values('GreenWave','n',true)")
    await applyMigration(db, f)
  }
  const uid = randomUUID()
  const query = async (sql, ...args) => (await db.query(sql, args)).rows
  await query('insert into auth.users(id) values($1)', uid)
  assert.equal((await query('select count(*)::int n from memberships where student_id=$1', uid))[0].n,0)
  const [elite] = await query("select id,revision from packages where code='elite'")
  for (const doc of JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8')))
    await query("insert into arena.problems(doc,state) values($1,'published')", JSON.stringify(doc))
  await db.exec(
    `update arena.settings set enabled=true,languages='{javascript}',image='fixture',seen=clock_timestamp(),registry='{"javascript":{"name":"JavaScript","starter":""}}' where singleton`,
  )
  await query("select set_config('request.jwt.claim.sub',$1,false)", uid)
  await db.exec('set role authenticated')
  await query('select enroll_plan($1,$2)',elite.id,elite.revision)
  await assert.rejects(query('select enroll_plan($1,$2)',elite.id,elite.revision), /already_enrolled/)
  const [company] = await query("select * from companies where slug='tcs'")
  const companies = await query('select * from companies where is_published')
  const paths = await query('select * from company_roles where is_published')
  const roles = paths.filter(r=>r.company_id===company.id)
  const stages = await query(
    `select s.*,coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object('batch_topics',jsonb_build_object('topics',jsonb_build_object('title',t.title)))) from recruitment_stage_topics l join topics t on t.id=l.topic_id where l.recruitment_stage_id=s.id),'[]') recruitment_stage_topics from recruitment_stages s order by stage_order`,
  )
  assert.equal(stages.length,76)
  const browser = await chromium.launch({ channel: 'chrome' })
  t.after(() => browser.close())
  const page = await browser.newPage({ reducedMotion: 'reduce' })
  page.setDefaultTimeout(10000)
  await page.addInitScript(
    (uid) =>
      localStorage.setItem(
        'sb-journey-auth-token',
        JSON.stringify({
          access_token: 'fixture',
          refresh_token: 'test',
          expires_at: Date.now() / 1000 + 3600,
          user: { id: uid, role: 'authenticated' },
        }),
      ),
    uid,
  )
  let admin = false,
    failFirstSave = true,
    starts = 0
  const errors = []
  page.on('pageerror', (e) => {
    errors.push(e.message)
    console.log(e.message)
  })
  page.on('dialog', (d) => d.accept())
  await page.route(project + '/**', async (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.split('/').at(-1)
    const body = req.postDataJSON() ?? {}
    let json = []
    try {
      if (path === 'my_membership') json = (await query('select my_membership() v'))[0].v
      if (path === 'has_access') json = true
      if (path === 'has_content_role') json = admin
      if (path === 'access_notice') json = { full: true }
      if (path === 'companies') json = url.searchParams.has('id') ? companies.find(c=>'eq.'+c.id===url.searchParams.get('id')) : [company]
      if (path === 'company_roles') json = paths.filter(r=>!url.searchParams.has('company_id') || 'eq.'+r.company_id===url.searchParams.get('company_id'))
      if (path === 'recruitment_stages') json = stages.filter(s=>!url.searchParams.has('company_role_id') || url.searchParams.get('company_role_id').includes(s.company_role_id))
      if (path === 'simulation' && body.op === 'answer' && failFirstSave) {
        failFirstSave = false
        return route.fulfill({status:400,json:{message:'Temporary connection loss'}})
      }
      if (path === 'simulation')
        json = (await query('select simulation($1,$2) v', body.op, JSON.stringify(body.p)))[0].v
      if (path === 'arena_api')
        json = (await query('select arena_api($1,$2) v', body.action, JSON.stringify(body.data)))[0].v
      await route.fulfill({ json })
    } catch (e) {
      console.log(path, e.message)
      await route.fulfill({ status: 400, json: { message: e.message } })
    }
  })
  await page.route(base + '/interview-api/**', (r) => {
    if (r.request().url().endsWith('start')) starts++
    return r.fulfill({ json: { minutes: 5, daily: 1, text: true, voice: false } })
  })
  async function shot(name) {
    for (const width of [360, 768, 1366]) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForTimeout(150)
      assert.ok(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        name + ' overflow ' + width,
      )
      if (process.env.YP_VIEWS === '1' && (width === 1366 || name === 'question' || name === 'roadmap' || name === 'coding'))
        await page.screenshot({ path: 'docs/verification/' + name + '-' + width + '.png', fullPage: true })
    }
  }
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  assert.equal(companies.length,16)
  const times=[]
  for (const c of companies) {
    const start=performance.now()
    await page.goto(base+'/companies/'+c.id)
    await page.getByText(c.name+' Mock Test - 1',{exact:true}).waitFor()
    times.push(Math.round(performance.now()-start))
    const role=paths.find(r=>r.company_id===c.id)
    const steps=stages.filter(s=>s.company_role_id===role.id)
    assert.deepEqual(await page.locator('article ol li h4').allTextContents(),steps.map(s=>s.title))
    if (role.source_url) assert.equal(await page.getByText('Read source').getAttribute('href'),role.source_url)
    for (const [i,s] of steps.entries()) {
      const card=page.locator('article ol li').nth(i)
      if (s.module==='topic') {
        const [topic]=s.recruitment_stage_topics
        assert.ok(topic, c.name+' missing topic '+s.title)
        assert.equal(await card.locator('a').first().getAttribute('href'),'/batches/'+topic.batch_id+'/topics/'+topic.topic_id)
      }
      if (s.module==='studio' || s.module==='arena') assert.equal(await card.locator('a').last().getAttribute('href'),'/'+s.module)
      if (s.module==='mock') assert.equal(await card.locator('a').last().getAttribute('href'),'/assessments?company='+c.id)
      if (s.module==='soon') {
        assert.equal(await card.locator('a').count(),0)
        assert.match(await card.innerText(),/Coming Soon/)
      }
      if (s.module==='interview') assert.ok((await card.locator('a').last().getAttribute('href')).includes('role='+role.id))
    }
  }
  console.log('Local route to visible template ms',times.join(','))
  await page.goto(base + '/companies')
  await page.getByLabel('Search company name').fill('TCS')
  await click('Search')
  await page.getByText('View preparation path').click()
  await page.getByText('Recommended practice order').waitFor()
  await page.goBack()
  assert.equal(await page.getByLabel('Search company name').inputValue(), 'TCS')
  await page.goForward()
  await page.getByText('TCS Mock Test - 1').waitFor()
  await shot('roadmap')
  await page.getByRole('link', { name: 'Preview mock' }).first().click()
  await click('Start or resume simulation')
  await page.getByLabel('2% gain').check()
  await page.getByText(/Temporary connection loss/).waitFor()
  assert.ok(await page.getByLabel('2% gain').isChecked())
  await page.getByText('Question 1 · 2 marks · Synced').waitFor()
  await page.reload()
  await page.getByLabel('2% gain').waitFor()
  assert.ok(await page.getByLabel('2% gain').isChecked())
  await db.exec("reset role; update arena.settings set seen=clock_timestamp() where singleton; set role authenticated")
  await shot('question')
  await click('Finish section')
  await page.getByText('SECTION 2 OF 5').waitFor()
  await click('Finish section')
  await page.getByText('SECTION 3 OF 5').waitFor()
  await click('Finish section')
  await page.getByRole('textbox').fill('Fictional client email with update and next steps.')
  await page.getByText('Question 1 · 0 marks · Synced').waitFor()
  await click('Finish section')
  await page
    .locator('.cm-content')
    .waitFor()
    .catch(async (e) => {
      console.log(await page.locator('body').innerText())
      throw e
    })
  await shot('coding')
  if (process.env.TEST_STUDENT_BROWSER === '1') {
    const doc = JSON.parse(await readFile('supabase/seeds/arena.json', 'utf8')).find(
      (d) => d.title === 'Reserve battery',
    )
    const lease = async (op) => {
      await db.transaction(async (tx) => {
        await tx.exec('set local role placement_judge')
        await tx.query(
          `select arena_worker('pulse','{"image":"fixture","registry":{"javascript":{"name":"JavaScript","starter":""}}}')`,
        )
      })
      const waiting = page.waitForResponse(
        (r) => r.url().endsWith('/rpc/simulation') && r.request().postDataJSON().op === op,
      )
      await click(op === 'run' ? 'Run Code' : 'Submit Code')
      const jobId = await (await waiting).json()
      const job = await db.transaction(async (tx) => {
        await tx.exec('set local role placement_judge')
        return (await tx.query(`select arena_worker('claim','{"image":"fixture"}') j`)).rows[0].j
      })
      assert.equal(job.id, jobId)
      assert.equal(job.tests.length, op === 'run' ? 3 : 10)
      return job
    }
    const finish = async (job) => {
      const result = await run(job)
      assert.equal(result.verdict, job.mode === 'run' ? 'passed' : 'accepted')
      await db.transaction(async (tx) => {
        await tx.exec('set local role placement_judge')
        const response = await tx.query("select arena_worker('finish',$1) v", [
          JSON.stringify({ id: job.id, lease: job.lease, result }),
        ])
        assert.equal(response.rows[0].v, true)
      })
    }
    await page.locator('.cm-content').focus()
    await page.keyboard.press('Control+a')
    await page.keyboard.insertText(doc.references.javascript)
    await finish(await lease('run'))
    await page.getByText('Samples passed').waitFor()
    const job = await lease('submit')
    await click('Finish section')
    await page.getByText(/Waiting for verified coding/).waitFor()
    await finish(job)
    await page
      .getByText(/accepted\s+· 20 \/ 20/)
      .waitFor()
      .catch(async (e) => {
        console.log((await page.locator('body').innerText()).slice(-600))
        throw e
      })
  } else await click('Finish section')
  await page.getByText('PRACTICE REPORT').waitFor()
  await shot('report')
  await page.getByRole('link', { name: 'Prepare for Your TCS Interview' }).click()
  await page.locator('select option[value="' + roles[0].id + '"]').waitFor({ state: 'attached' })
  assert.equal(await page.getByLabel('Job role').inputValue(), roles[0].id)
  assert.equal(starts, 0)
  admin = true
  await db.exec('reset role')
  await query("insert into user_roles(user_id,role) values($1,'admin')", uid)
  await db.exec('set role authenticated')
  await page.goto(base + '/admin/simulations')
  await page
    .getByLabel('Template', { exact: true })
    .selectOption({ index: 1 })
    .catch(async (e) => {
      console.log((await page.locator('body').innerText()).slice(0, 600))
      throw e
    })
  await click('Preview assessment')
  await page.getByRole('radio').first().check()
  assert.ok(await page.getByRole('radio').first().isChecked())
  await shot('builder')
  await click('Edit sections')
  await page.getByLabel('Assessment title').fill('Fictional practice set')
  await page.getByLabel('Seconds',{exact:true}).first().fill('480')
  await click('Save new version')
  await click('Send to review')
  await click('Publish reviewed version')
  await page.getByText('Save new version', { exact: true }).waitFor()
  const published=await page.getByLabel('Template',{exact:true}).inputValue()
  const second=randomUUID()
  await db.exec('reset role')
  await query('insert into auth.users(id) values($1)',second)
  await query("insert into memberships(student_id,package_id,source) select $1,id,'complimentary' from packages where code='elite'",second)
  await query("select set_config('request.jwt.claim.sub',$1,false)",second)
  await db.exec("update arena.settings set seen=clock_timestamp() where singleton; set role authenticated")
  const [list]=await query("select simulation('list',$1) v", {id:published})
  assert.equal(list.v[0].plan[0].seconds,480)
  await query("select simulation('start',$1)",{id:published})
  for(const pos of list.v[0].plan.keys()) await query("select simulation('next',$1)",{id:published,pos})
  await db.exec('reset role')
  await query("select set_config('request.jwt.claim.sub',$1,false)",uid)
  await db.exec('set role authenticated')
  await click('Student results')
  await page.getByText('Latest 1 attempts').waitFor()
  await page.locator('summary').filter({hasText:second}).click()
  await page.getByText(/blank/).first().waitFor()
  await click('Archive')
  await page
    .locator('select[aria-label="Template"] option:checked')
    .filter({ hasText: 'archived' })
    .waitFor({ state: 'attached' })
  assert.deepEqual(errors, [])
})
