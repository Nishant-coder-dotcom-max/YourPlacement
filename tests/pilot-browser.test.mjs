import { test } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { chromium } from 'playwright-core'
import { build, preview } from 'vite'
import {
  applyMigration,
  installAuthFixture,
  migrationNames,
  openDatabaseFixture,
} from './postgres-fixture.mjs'

test('Chrome pilot with synthetic auth and local SQL dispatch', async (t) => {
  const project = 'https://pilot.supabase.co'
  process.env.VITE_SUPABASE_URL = project
  process.env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_fixture'
  const cfg = { build: { outDir: 'node_modules/.cache/pilot' }, logLevel: 'error' }
  await build(cfg)
  const server = await preview({ ...cfg, preview: { host: '127.0.0.1', port: 0 } })
  const base = 'http://127.0.0.1:' + server.httpServer.address().port
  t.after(() => server.httpServer.close())
  const db = await openDatabaseFixture()
  t.after(() => db.close())
  await installAuthFixture(db)
  for (const f of migrationNames) await applyMigration(db, f)
  const id = randomUUID()
  const admin = randomUUID()
  await db.query('insert into auth.users(id) values($1)', [admin])
  await db.query("insert into user_roles(user_id,role) values($1,'admin')", [admin])
  await db.query('insert into auth.users(id) values($1)', [id])
  await db.exec('update studio_questions set prep=0,seconds=5 where is_published')
  await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id])
  await db.exec('set role authenticated')
  const browser = await chromium.launch({ channel: 'chrome', args: ['--use-fake-device-for-media-stream'] })
  t.after(() => browser.close())
  const ctx = await browser.newContext({ permissions: ['microphone'] })
  await ctx.addInitScript(
    (id) =>
      localStorage.setItem(
        'sb-pilot-auth-token',
        JSON.stringify({
          access_token:
            'test.' +
            btoa(JSON.stringify({ session_id: localStorage.getItem('login') || 'first', iat: Date.now() })) +
            '.signature',
          refresh_token: 'test',
          expires_at: Date.now() / 1000 + 3600,
          user: { id, role: 'authenticated' },
        }),
      ),
    id,
  )
  const batch = (await db.query("select * from batches where slug='aptitude'")).rows[0]

  const topics = (
    await db.query(
      'select bt.topic_order,to_jsonb(t) topics,to_jsonb(c) curriculum_categories from batch_topics bt join topics t on bt.topic_id=t.id join curriculum_categories c on bt.category_id=c.id where bt.batch_id=$1',
      [batch.id],
    )
  ).rows
  const page = await ctx.newPage()
  page.setDefaultTimeout(7000)
  await page.addInitScript(() => {
    const mic = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
    window.testTracks = []
    navigator.mediaDevices.getUserMedia = async (options) => {
      const stream = await mic(options)
      window.testTracks.push(...stream.getTracks())
      return stream
    }
  })
  let asAdmin = true
  const errors = []
  page.on('pageerror', (e) => errors.push(e.message))
  await page.route(project + '/**', async (route) => {
    const req = route.request()
    let json = []
    if (req.url().endsWith('/rpc/has_content_role')) json = asAdmin
    if (req.url().endsWith('/rpc/access_notice')) json = { full: true }
    const path = new URL(req.url()).pathname.split('/').pop()
    if (path === 'packages' || path === 'plan_statistics') {
      json = await db.transaction(async (tx) => {
        await tx.query("select set_config('request.jwt.claim.sub',$1,true)", [admin])
        if (path === 'plan_statistics') return (await tx.query('select plan_statistics() v')).rows[0].v
        if (req.method() === 'PATCH') {
          const { features, limited, quotas } = req.postDataJSON()
          const params = new URL(req.url()).searchParams
          return (
            await tx.query(
              'update packages set features=$1,limited=$2,quotas=$3 where id=$4 and revision=$5 returning revision',
              [
                JSON.stringify(features),
                JSON.stringify(limited),
                quotas,
                params.get('id').slice(3),
                params.get('revision').slice(3),
              ],
            )
          ).rows[0]
        }
        return (await tx.query('select * from packages order by display_order')).rows
      })
    }
    if (path === 'enroll_plan') {
      const { plan, expected_revision } = req.postDataJSON()
      json = (await db.query('select enroll_plan($1,$2) v', [plan, expected_revision])).rows[0].v
    }
    if (path === 'open_batch') {
      await db.query('select open_batch($1)', [req.postDataJSON().batch])
      json = null
    }
    if (path === 'batches') json = batch
    if (path === 'batch_topics') json = topics
    if (path === 'topics') json = topics.find((x) => x.topics.title === 'Figure series').topics
    if (path === 'enrollments') json = { progress_percent: 0 }
    if (path === 'get_practice_questions')
      json = (
        await db.query('select * from get_practice_questions($1,$2)', [
          batch.id,
          req.postDataJSON().target_topic_id,
        ])
      ).rows
    if (req.url().endsWith('/rpc/payment_history'))
      json = (await db.query('select payment_history() v')).rows[0].v
    if (req.url().endsWith('/rpc/my_membership'))
      json = (await db.query('select my_membership() v')).rows[0].v
    if (req.url().endsWith('/rpc/studio')) {
      const { action, payload } = req.postDataJSON()
      json = (await db.query('select studio($1,$2) v', [action, payload])).rows[0].v
    }
    await route.fulfill({ json })
  })
  const click = (name) => page.getByRole('button', { name, exact: true }).click()
  const layout = async (view) => {
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 820 })
      if (view && process.env.TEST_PLAN_VIEWS === '1')
        await page.screenshot({
          path: 'node_modules/.cache/' + view + width + '.png',
          fullPage: view !== 'welcome',
        })
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        true,
        'overflow ' + width,
      )
    }
  }
  await page.goto(base + '/admin/membership')
  await page.getByRole('heading', { name: 'Access mode' }).waitFor()
  assert.equal(await page.getByRole('dialog').count(), 0)
  await click('Packages')
  await page.getByLabel('Free Starter Aptitude').selectOption('disabled')
  await click('Save Free Starter')
  await page.getByText('Free Starter saved for new enrollments.').waitFor()
  await layout()
  await page.getByLabel('Free Starter Aptitude').selectOption('limited')
  const updated = page.waitForResponse(
    (r) => r.url().includes('/packages?') && r.request().method() === 'PATCH',
  )
  await click('Save Free Starter')
  assert.equal((await updated).ok(), true)
  await page.goto(base + '/')
  const dialog = page.getByRole('dialog')
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  asAdmin = false
  await page.goto(base + '/')
  await dialog.waitFor()
  assert.equal(await page.evaluate(() => document.activeElement.textContent), 'Explore Plans')
  await layout('welcome')
  await click('Maybe Later')
  await page.reload()
  await dialog.waitFor()
  await click('Maybe Later')
  await db.exec('reset role')
  await db.query('insert into enrollments(student_id,batch_id) values($1,$2)', [id, batch.id])
  await db.query('update enrollments set progress_percent=42 where student_id=$1 and batch_id=$2', [id, batch.id])
  await db.exec('set role authenticated')
  const metric = page.locator('article').filter({ hasText: 'Enrolled batches' })
  await page.locator('a[href="/dashboard"]:visible').first().click()
  await page.getByText('No Active Plan').waitFor()
  await metric.getByText('0', { exact: true }).waitFor()
  assert.equal(await page.locator('a[href="/batches/' + batch.id + '"]').count(), 0)
  assert.equal(await dialog.count(), 0)
  // Rotate the token without a document reload, using the Supabase auth channel.
  const refreshed = page.waitForRequest((r) => r.url().includes('/rest/v1/student_activities'))
  await page.evaluate(() => {
    const channel = new BroadcastChannel('sb-pilot-auth-token')
    const session = JSON.parse(localStorage.getItem('sb-pilot-auth-token'))
    session.access_token = 'test.' + btoa(JSON.stringify({ session_id: 'first', iat: Date.now() })) + '.signature'
    channel.postMessage({ event: 'TOKEN_REFRESHED', session })
    channel.close()
  })
  await refreshed
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.locator('a[href="/"]:visible').first().click()
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.goto(base + '/profile')
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.evaluate(() => localStorage.setItem('login', 'second'))
  await page.goto(base + '/')
  await dialog.waitFor()
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  await page.goto(base + '/batches/' + batch.id)
  await dialog.getByText('Unlock Aptitude').waitFor()
  await click('Maybe Later')
  await page.waitForURL(base + '/')
  await page.goto(base + '/studio')
  await dialog.getByText('Unlock Communication Studio').waitFor()
  await click('Explore Plans')
  await page.getByRole('heading', { name: 'Free Starter' }).waitFor()
  await layout('plans')
  await click('Enroll in Placement Elite')
  await page.getByText('My sessions').waitFor()
  await page.evaluate(() => localStorage.setItem('login', 'third'))
  await page.goto(base + '/')
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.reload()
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.goto(base + '/dashboard')
  await metric.getByText('1', { exact: true }).waitFor()
  await page.locator('a[href="/batches/' + batch.id + '"]').getByText('42%').waitFor()
  await page.goto(base + '/batches')
  await page.getByRole('link', { name: 'Open Communication Studio' }).waitFor()
  await layout('learning')
  await page.getByRole('link', { name: 'Open Communication Studio' }).click()
  await page.getByText('My sessions').waitFor()
  assert.equal(await dialog.count(), 0)
  await layout()
  await click('Grammar and error correction')
  await click('Begin countdown')
  await page.reload()
  await page.getByRole('radio').first().check()
  await page.getByText('Session report').waitFor({ timeout: 9000 })
  await layout()
  await page.goto(base + '/studio')
  await click('Reading aloud')
  await click('Test microphone')
  await click('Stop recording')
  await page.locator('audio').waitFor()
  await click('Begin countdown')
  await click('Record response')
  await click('Stop recording')
  await page.locator('audio').waitFor()
  await page.getByLabel('Response', { exact: true }).fill('Our design team')
  await click('Submit and continue')
  await page.getByText(/Word sequence match/).waitFor()
  assert.equal(
    await page.evaluate(
      () => window.testTracks.length >= 2 && window.testTracks.every((t) => t.readyState === 'ended'),
    ),
    true,
  )
  await page.goto(base + '/studio')
  await click('Reading aloud')
  await click('Test microphone')
  await page.getByText(/microphone on/).waitFor()
  await click('← Studio & history')
  await page.getByText('My sessions').waitFor()
  assert.equal(await page.evaluate(() => window.testTracks.every((t) => t.readyState === 'ended')), true)
  await ctx.clearPermissions()
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, 'getUserMedia', {
      value: async () => {
        throw new DOMException('Denied', 'NotAllowedError')
      },
      configurable: true,
    })
  })
  await page.goto(base + '/studio')
  await click('Reading aloud')
  await click('Test microphone')
  await page.getByText(/Microphone unavailable/).waitFor()
  await page.addInitScript(() => Object.defineProperty(window, 'MediaRecorder', { value: undefined }))
  await page.reload()
  await page.getByText(/Recording unavailable/).waitFor()
  await page.goto(base + '/plans')
  await page.getByRole('article').getByText('Placement Elite', { exact: true }).waitFor()
  await layout()
  await page.getByRole('link', { name: /My membership/ }).click()
  await page.getByText('My purchases').waitFor()
  await layout()
  await page.goto(base + '/batches/' + batch.id)
  await page.getByLabel('Topic category').selectOption({ label: 'Non-verbal Reasoning' })
  assert.equal(await page.getByText('Percentages').count(), 0)
  await page.getByRole('link', { name: /Figure series/ }).click()
  await page.getByText('■', { exact: true }).waitFor()
  await page.getByRole('button',{name:/^practice$/i}).click()
  await page.reload()
  await page.getByText('■', { exact: true }).waitFor()
  assert.equal(await page.getByRole('button',{name:/^practice$/i}).getAttribute('aria-pressed'),'true')
  await page.getByRole('link',{name:'Back',exact:true}).click()
  await page.getByRole('heading',{name:'Lessons',exact:true}).waitFor()
  await page.getByRole('link',{name:'Back',exact:true}).click()
  await page.getByRole('link',{name:/Figure series/}).waitFor()
  assert.equal(await page.getByLabel('Topic category').inputValue(),'Non-verbal Reasoning')
  await page.goBack()
  await page.getByText('■', { exact: true }).waitFor()
  await layout()
  await db.exec('reset role')
  await db.query("update memberships set created_at=now()-interval '31 days',expires=now()-interval '1 day' where student_id=$1", [id])
  await db.exec('set role authenticated')
  await page.goto(base + '/dashboard')
  await page.getByText('No Active Plan').waitFor()
  await metric.getByText('0', { exact: true }).waitFor()
  await page.goto(base + '/')
  await page.reload()
  await dialog.getByText('Ready to continue?').waitFor()
  await click('Explore Plans')
  await click('Enroll in Free Starter')
  await page.getByRole('link', { name: 'Open Communication Studio' }).waitFor()
  await page.goto(base + '/')
  await page.reload()
  await page.waitForLoadState('networkidle')
  assert.equal(await dialog.count(), 0)
  await page.goto(base + '/dashboard')
  await metric.getByText('1', { exact: true }).waitFor()
  await page.locator('a[href="/batches/' + batch.id + '"]').getByText('42%').waitFor()
  asAdmin = true
  for (const [route, name] of [
    ['studio', 'Communication questions'],
    ['membership', 'Access mode'],
    ['payments', 'Test payment reconciliation'],
  ]) {
    await page.goto(base + '/admin/' + route)
    await page.getByRole('heading', { name, exact: true }).waitFor()
    await layout()
  }
  assert.deepEqual(errors, [])
})
