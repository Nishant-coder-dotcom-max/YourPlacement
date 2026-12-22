import {resumePdf} from './fictional-pdf.mjs'
import { zipSync,strToU8 } from 'fflate'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import Papa from 'papaparse'
import { chromium } from 'playwright-core'
import { build,preview } from 'vite'

const project = 'https://placement-test.supabase.co'
const entityId = '00000000-0000-4000-8000-000000000004'
const user = {
  id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated',
  email: 'student@example.test', app_metadata: { provider: 'email' }, user_metadata: {},
  created_at: '2026-01-01T00:00:00Z',
}
const session = {
  access_token: 'mock-access-token', refresh_token: 'mock-refresh-token', expires_in: 3600,
  token_type: 'bearer', user,
}
const ready = (page, name) => page.getByRole('heading', { name, exact: true }).waitFor()

test('browser routes, protected pages, email forms, OAuth PKCE, recovery and mobile layout', async () => {
  process.env.VITE_SUPABASE_URL = project
  process.env.VITE_SUPABASE_ANON_KEY = 'sb_publishable_browser_test_key'
  const config={build:{outDir:'node_modules/.cache/browser-fixture'},logLevel:'error'}
  await build(config)
  const server = await preview({ ...config,preview: { host: '127.0.0.1', port: 0, strictPort: true } })
  let browser
  try {

    const address = server.httpServer.address()
    const base = 'http://127.0.0.1:' + address.port
    browser = await chromium.launch(process.env.TEST_BROWSER_EXECUTABLE
      ? { executablePath: process.env.TEST_BROWSER_EXECUTABLE }
      : { channel: 'chrome' })
    const context = await browser.newContext({ viewport: { width: 375, height: 812 } })
    const page = await context.newPage()
    page.setDefaultTimeout(12_000)
    const errors = []
    let isAdmin = false
    let tokenExchanges = 0
    let validPassword = false
    let oauthRequest
    let recoveryRequest
    let signupRequest
    let updatedPassword
    let codingReads = 0
    let codingQueued = false
    let savedAssessment
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route(project + '/**', async (route) => {
      const url = new URL(route.request().url())
      const json = (payload, status = 200) => route.fulfill({ status, json: payload })
      if (url.pathname === '/auth/v1/token') {
        if (url.searchParams.get('grant_type') === 'pkce') {
          tokenExchanges++
          assert.ok(route.request().postDataJSON().code_verifier)
          return json(session)
        }
        return validPassword ? json(session) : json({ message: 'Invalid login credentials', code: 'invalid_credentials' }, 400)
      }
      if (url.pathname === '/auth/v1/signup') {
        signupRequest = route.request().postDataJSON()
        assert.equal(url.searchParams.get('redirect_to'), base + '/auth/callback')
        return json({ ...user, identities: [] })
      }
      if (url.pathname === '/auth/v1/recover') {
        recoveryRequest = route.request().postDataJSON()
        assert.equal(url.searchParams.get('redirect_to'), base + '/auth/callback')
        return json({})
      }
      if (url.pathname === '/auth/v1/user') {
        if (route.request().method() === 'PUT') updatedPassword = route.request().postDataJSON().password
        return json(user)
      }
      if (url.pathname === '/auth/v1/logout') return route.fulfill({ status: 204 })
      if (url.pathname === '/auth/v1/authorize') {
        oauthRequest = url
        return route.fulfill({ status: 302, headers: { location: base + '/auth/callback?code=google-code' } })
      }
      if(url.pathname.endsWith('/rpc/my_membership'))return json({mode:'free_launch',plans:[],history:[{id:entityId,title:'Placement Elite',active:true,expires:'infinity'}],modules:{aptitude:{level:'full',remaining:{},batches:[{id:entityId,title:'Aptitude'}]}}})
      if(url.pathname.endsWith('/rpc/has_access'))return json(true)
      if(url.pathname.endsWith('/rpc/has_mock_attempt'))return json(false)
      if(url.pathname.endsWith('/rpc/open_batch'))return json(null)
      if (url.pathname.endsWith('/rpc/arena_api')) {
        const action=route.request().postDataJSON().action
        if(action==='manage')return json({online:false,settings:{enabled:false,registry:{},pending:0,capacity:10,hourly:10,concurrency:1},languages:{},problems:[]})
        return json(action==='history'?[]:{online:false,languages:{python:{name:'Python',starter:'# starter'}},problems:[{id:entityId,revision:entityId,doc:{title:'Beacon',topic:'Arrays',tags:[],difficulty:'Easy',statement:'Read one integer.',links:[{company:entityId}],starters:{},samples:[{input:'1',expected:'1'}]}}]})
      }
      if (url.pathname.endsWith('/rpc/has_content_role')) return json(isAdmin)
      if (url.pathname.endsWith('/rpc/admin_overview')) return json({ 'Registered students': 1 })
      if (url.pathname.endsWith('/rpc/get_practice_questions')) return json([{
        id: entityId, question_type: 'coding', difficulty: 'easy', statement: 'Echo standard input',
        options: [], sample_test_cases: [{ input: 'example', expected_output: 'example', order: 1 }],
      }])
      if (url.pathname.endsWith('/rpc/my_coding_submission')) {
        return json([{ id: codingQueued ? entityId : null, available: true,
          status: codingQueued ? (codingReads++ ? 'accepted' : 'running') : null }])
      }
      if (url.pathname.endsWith('/rpc/queue_coding_submission')) {
        assert.equal(route.request().postDataJSON().program, 'process.stdin.pipe(process.stdout)')
        codingQueued = true
        return json(entityId)
      }
      if (url.pathname.endsWith('/rpc/start_mock_assessment')) return json({
        id: entityId, title: 'Frontend mock assessment', deadline: new Date(Date.now() + 300_000).toISOString(),
        questions: [{ id: entityId, section: 'Aptitude', statement: 'Choose one', marks: 2, options: [{ key: 'A', text: 'Option A' }] }],
        answers: {}, result: null,
      })
      if (url.pathname.endsWith('/rpc/save_mock_response')) return json(null)
      if (url.pathname.endsWith('/rpc/get_mock_result')) return json({ questions: [] })
      if (url.pathname.endsWith('/rpc/submit_mock_assessment')) {
        assert.deepEqual(route.request().postDataJSON().responses, { [entityId]: 'A' })
        return json({ score: 2, max_score: 2 })
      }
      if (url.pathname.startsWith('/rest/v1/')) {
        if(url.pathname.endsWith('/arena_drafts'))return json(null)
        if(url.pathname.endsWith('/companies'))return json(url.searchParams.has('id')?{id:entityId,name:'Campus'}:[{id:entityId,name:'Campus'}])
        if (url.pathname.endsWith('/questions')) return json([
          { id: entityId, statement: 'VeryLongQuestion'.repeat(60), marks: 2, question_type: 'mcq', difficulty: 'easy', verification_status: 'verified', is_published: true },
        ])
        if (url.pathname.endsWith('/mock_assessments') && route.request().method() !== 'GET') {
          savedAssessment = route.request().postDataJSON()
          if (route.request().method() === 'PATCH') assert.equal(url.searchParams.get('id'), 'eq.' + entityId)
          return json({ id: entityId })
        }
        if (url.pathname.endsWith('/profiles')) return route.abort()
        if (url.pathname.endsWith('/topics')) return json([{ id: entityId, title: 'Coding practice', category: 'Coding' }])
        if (url.pathname.endsWith('/mock_assessments')) return json([
          { id: entityId, title: 'Frontend mock assessment', duration_minutes: 5, starts_at: null, ends_at: null },
        ])
        return json([])
      }
      return route.abort()
    })

    await page.goto(base + '/admin/questions')
    await ready(page, 'Administrator sign-in')

    await page.goto(base + '/profile')
    await ready(page, 'Welcome back')
    await page.getByLabel('Email address').fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('invalid-password')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.getByRole('alert').getByText('Invalid login credentials').waitFor()
    validPassword = true
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL(base + '/profile')
    await page.getByRole('alert').getByText('Unable to load your profile', { exact: false }).waitFor()

    await page.goto(base + '/admin/questions')
    await ready(page, 'Administrator access required')
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await page.waitForURL(base + '/admin/login')
    isAdmin = true
    await ready(page, 'Administrator sign-in')
    await page.getByLabel('Email address').fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('test-password-123')
    await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    await page.waitForURL(base + '/admin/dashboard')
    await ready(page, 'Admin dashboard')
    await page.getByText('Registered students', { exact: true }).waitFor()
    await page.getByRole('link', { name: /^questions$/i }).click()
    await ready(page, 'Questions')
    await page.getByRole('button', { name: 'Add record' }).click()
    await ready(page, 'Add record')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('button', { name: 'Sign out', exact: true }).click()
    await ready(page, 'Administrator sign-in')

    await page.goto(base + '/register')
    await ready(page, 'Start your preparation')
    await page.getByLabel('Email address').fill(user.email)
    await page.getByLabel('Password', { exact: true }).fill('short')
    await page.getByRole('button', { name: 'Create account' }).click()
    assert.equal(signupRequest, undefined)
    await page.getByLabel('Password', { exact: true }).fill('test-password-123')
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByRole('status').getByText('Check your email', { exact: false }).waitFor()
    assert.equal(signupRequest.email, user.email)
    assert.ok(signupRequest.code_challenge)

    await page.goto(base + '/forgot-password')
    await ready(page, 'Reset your password')
    await page.getByLabel('Email address').fill(user.email)
    await page.getByRole('button', { name: 'Send recovery email' }).click()
    await page.getByRole('status').getByText('you’ll receive', { exact: false }).waitFor()
    assert.ok(recoveryRequest.code_challenge)
    await page.goto(base + '/auth/callback?code=recovery-code')
    await ready(page, 'Choose a new password')
    await page.getByLabel('Password', { exact: true }).fill('new-password-123')
    await page.getByLabel('Confirm password').fill('different-password')
    await page.getByRole('button', { name: 'Update password' }).click()
    await page.getByRole('alert').getByText('The passwords must match.').waitFor()
    await page.getByLabel('Confirm password').fill('new-password-123')
    await page.getByRole('button', { name: 'Update password' }).click()
    await ready(page, 'Welcome back')
    assert.equal(updatedPassword, 'new-password-123')

    await page.goto(base + '/')
    await ready(page, 'Practice today. Get placement-ready.')
    assert.equal(await page.title(), 'yourrPlacement')
    await page.getByRole('main').getByText('P for Practice · P for Patience · P for Placement · P for Paisa', { exact: true }).waitFor()
    const taglinePhrases = page.locator('.hero-tagline .brand-tagline-phrase')
    assert.deepEqual(await taglinePhrases.evaluateAll(elements =>
      elements.map(element => getComputedStyle(element).animationDelay)), ['0s', '0.06s', '0.12s', '0.18s'])
    const marquee = page.locator('.company-track')
    await page.getByRole('button', { name: 'Pause company marquee' }).click()
    assert.equal(await marquee.evaluate(element => getComputedStyle(element).animationPlayState), 'paused')
    await page.getByRole('button', { name: 'Resume company marquee' }).click()
    assert.equal(await marquee.evaluate(element => getComputedStyle(element).animationPlayState), 'running')
    await page.locator('.company-window').hover()
    assert.equal(await marquee.evaluate(element => getComputedStyle(element).animationPlayState), 'paused')
    await page.emulateMedia({ reducedMotion: 'reduce' })
    assert.ok(await taglinePhrases.evaluateAll(elements =>
      elements.every(element => getComputedStyle(element).animationName === 'none')))
    assert.equal(await marquee.evaluate(element => getComputedStyle(element).animationName), 'none')
    assert.equal(await page.locator('.hero-copy').evaluate(element => getComputedStyle(element).animationName), 'none')
    for (const [width, height] of [[320, 640], [360, 640], [768, 1024], [1024, 768], [1440, 900], [1920, 1080]]) {
      await page.setViewportSize({ width, height })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
      for (const selector of ['.hero-tagline', 'footer .brand-tagline']) {
        const rows = await page.locator(selector).locator('.brand-tagline-phrase').evaluateAll(elements =>
          new Set(elements.map(element => element.getBoundingClientRect().top)).size)
        assert.ok(rows <= (width >= 1024 ? 1 : 2), `${selector} uses ${rows} rows at ${width}px`)
      }
      const primary = await page.getByRole('link', { name: 'Start AI Interview', exact: true }).boundingBox()
      assert.ok(primary && primary.y + primary.height <= height)
      const secondary = await page.locator('.hero-actions').getByRole('link', { name: 'Open Coding Arena' }).boundingBox()
      assert.ok(secondary && secondary.y + secondary.height <= height)
    }
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: 'AI Interview', exact: true }).getAttribute('href'), '/interviews')
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: 'Coding Arena', exact: true }).getAttribute('href'), '/arena')
    for (const [name, destination] of [['Open Coding Arena', '/arena'], ['Browse companies', '/companies'], ['Start preparing', '/register'], ['Log in', '/login']]) {
      assert.equal(await page.getByRole('link', { name, exact: true }).first().getAttribute('href'), destination)
    }
    for (const [name, destination] of [
      ['Company preparation', '/companies'], ['Mock assessments', '/assessments'], ['Topic-wise learning', '/batches'],
      ['Aptitude practice', '/batches'], ['Technical fundamentals', '/batches'], ['Communication', '/batches'],
    ]) {
      assert.equal(await page.locator('.track-grid').getByRole('link', { name: new RegExp('^' + name) }).getAttribute('href'), destination)
    }
    await page.getByRole('link', { name: 'Explore Placement Preparation', exact: true }).click()
    await page.waitForURL(base + '/#tracks')
    await page.setViewportSize({ width: 360, height: 640 })
    await page.getByRole('button', { name: 'Toggle navigation', exact: true }).click()
    assert.equal(await page.getByRole('link', { name: 'AI Interview', exact: true }).getAttribute('href'), '/interviews')
    await page.keyboard.press('Escape')
    assert.equal(await page.getByRole('button', { name: 'Toggle navigation' }).getAttribute('aria-expanded'), 'false')
    await page.route(base+'/interview-api/status',r=>r.fulfill({json:{text:true,voice:true,minutes:5,daily:1}}))
    await page.getByRole('link', { name: 'Start AI Interview', exact: true }).click()
    await page.waitForURL(base + '/login')
    await ready(page, 'Welcome back')
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await page.waitForURL(base + '/interviews')
    await ready(page, 'AI interview practice')
    assert.equal(oauthRequest.searchParams.get('provider'), 'google')
    assert.equal(oauthRequest.searchParams.get('redirect_to'), base + '/auth/callback')
    assert.equal(oauthRequest.searchParams.get('code_challenge_method'), 's256')
    assert.equal(tokenExchanges, 2)
    await page.reload()
    await ready(page, 'AI interview practice')
    await page.getByRole('navigation').getByRole('link', { name: 'yourrPlacement' }).click()
    await ready(page, 'Practice today. Get placement-ready.')
    await page.locator('.company-track').getByText('Campus', { exact: true }).waitFor()
    await page.getByRole('main').getByRole('link', { name: 'Go to dashboard' }).click()
    await page.waitForURL(base + '/dashboard')
    await page.goto(base + '/arena')
    await ready(page,'Coding Arena')
    await page.getByText(/Judge offline/).waitFor({timeout:5000})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true)
    await page.getByRole('link',{name:/Beacon/}).click()
    await page.locator('.cm-content').waitFor()
    for(const width of [375,1440]){
      await page.setViewportSize({width,height:850})
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    }
    await page.setViewportSize({width:375,height:812})
    await page.goto(base + '/dashboard')
    await ready(page, 'AI Mock Interview')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('button', { name: 'Toggle student navigation' }).click()
    await page.getByRole('link', { name: 'AI Interview', exact: true }).click()
    await page.waitForURL(base + '/interviews')
    await ready(page, 'AI interview practice')
    await page.goto(base + '/arena')
    await ready(page,'Coding Arena')
    await page.getByText(/Judge offline/).waitFor({timeout:5000})
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth),true)
    await page.getByRole('link',{name:/Beacon/}).click()
    await page.locator('.cm-content').waitFor()
    for(const width of [375,1440]){
      await page.setViewportSize({width,height:850})
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    }
    await page.setViewportSize({width:375,height:812})
    await page.goto(base + '/dashboard')
    await ready(page, 'AI Mock Interview')
    await page.setViewportSize({ width: 1440, height: 900 })
    assert.equal(await page.getByRole('navigation').getByRole('link', { name: 'AI Interview', exact: true }).getAttribute('href'), '/interviews')
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.route(base+'/interview-api/start',r=>{
      const body=r.request().postDataJSON()
      assert.equal(body.skills,body.mode==='voice'?'':'Python')
      assert.ok(!JSON.stringify(body).includes('private@example.org'))
      return r.fulfill({json:{ticket:'test-ticket'}})
    })
    let voiceTest=true,pcm=false
    await page.routeWebSocket('**/interview-api/live',ws=>ws.onMessage(data=>{
      if(Buffer.isBuffer(data)){pcm=true;return}
      const send=value=>ws.send(JSON.stringify(value))
      if(data==='test-ticket'){
        send({started:true,expires:new Date(Date.now()+300000).toISOString()})
        if(voiceTest){send({listening:true});ws.send(Buffer.alloc(4800));send({interrupt:true});return}
        send({speaker:'interviewer',text:'Good day. Welcome to your placement interview. Tell me about yourself.'})
        send({thinking:false})
      }else if(JSON.parse(data).mute)return
      else if(JSON.parse(data).end) send({done:true,message:'Insufficient evidence.'})
      else {send({coding:true,focus:'coding'});send({speaker:'interviewer',text:'Why did you use a cache? Then solve Reserve battery.'})}
    }))
    await page.getByRole('link', { name: 'Start Interview', exact: true }).click()
    await page.waitForURL(base + '/interviews')
    await ready(page,'AI interview practice')
    await page.getByLabel('Gemini Live',{exact:false}).check()
    await page.getByLabel('Target role').fill('Engineer')
    await page.getByRole('checkbox').check()
    await page.evaluate(()=>{navigator.mediaDevices.getUserMedia=async()=>{throw new DOMException('Denied','NotAllowedError')}})
    await page.getByRole('button',{name:'Start interview'}).click()
    await page.getByText(/Microphone or connection/).waitFor()
    await page.evaluate(()=>{
      navigator.mediaDevices.getUserMedia=async()=>{
        const ctx=new AudioContext()
        const osc=ctx.createOscillator()
        const output=ctx.createMediaStreamDestination()
        osc.connect(output);osc.start()
        window.testMic=output.stream
        return output.stream
      }
    })
    await page.getByRole('button',{name:'Start interview'}).click()
    await page.getByText('Listening',{exact:true}).waitFor()
    await page.waitForTimeout(800)
    assert.equal(pcm,true)
    await page.getByRole('button',{name:'Mute',exact:true}).click()
    await page.getByText('Mic muted').waitFor()
    const hold = page.getByRole('button',{name:'Hold to talk'})
    await hold.focus()
    await page.keyboard.down('Space')
    await page.getByText('Listening',{exact:true}).waitFor()
    await page.keyboard.up('Space')
    await page.getByText('Mic muted').waitFor()
    await page.evaluate(()=>window.testMic.getTracks()[0].dispatchEvent(new Event('ended')))
    await page.getByText('Microphone disconnected',{exact:true}).waitFor()
    assert.equal(await hold.count(),0)
    await page.getByRole('button',{name:'End interview'}).click()
    await ready(page,'Session ended')
    assert.equal(await page.evaluate(()=>window.testMic.getTracks()[0].readyState),'ended')
    voiceTest=false
    await page.getByRole('button',{name:'Back to setup and history'}).click()
    await page.getByLabel('Target role').fill('Engineer')
    await page.getByLabel(/Text .*adaptive/).check()
    const upload=page.locator('input[type=file]')
    for(const [name,buffer,match] of [
      ['empty.pdf',Buffer.alloc(0),/file is empty/],
      ['fake.docx',Buffer.from('bad'),/Cannot read/],
      ['huge.pdf',Buffer.alloc(2000001),/exceeds 2 MB/],
      ['test.exe',Buffer.from('bad'),/Choose a PDF/],
      ['fictional.pdf',resumePdf(),/Resume processed/]
    ]){
      await upload.setInputFiles({name,mimeType:'application/octet-stream',buffer})
      await page.getByText(match).waitFor()
      if(name==='fictional.pdf')assert.match(await page.getByLabel('Keep keywords').inputValue(),/Python/)
      await page.getByText('Remove resume context').click()
    }
    await page.locator('input[type=file]').setInputFiles({name:'sample.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      buffer:Buffer.from(zipSync({'word/document.xml':strToU8('<w:t>Python private@example.org</w:t>')}))})
    await page.getByText('Python',{exact:true}).waitFor()
    if(process.env.YP_VIEWS==='1')await page.screenshot({path:'docs/verification/resume.png',fullPage:true})
    await page.getByRole('checkbox').check()
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true)
    await page.getByRole('button',{name:'Start interview'}).click()
    await page.getByText('Tell me about yourself.',{exact:false}).waitFor()
    if(process.env.YP_VIEWS==='1')await page.screenshot({path:'docs/verification/interview.png',fullPage:true})
    await page.getByLabel(/Your response/).fill('I built a cache')
    await page.getByRole('button',{name:'Send answer'}).click()
    await page.getByText(/Why did you use a cache/).waitFor()
    await page.locator('.cm-content').waitFor()
    await page.getByText(/Manual code discussion/).waitFor()
    await page.getByRole('button',{name:'Submit Answer'}).waitFor()
    await page.setViewportSize({width:375,height:840})
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth))
    await page.setViewportSize({width:1440,height:900})
    await page.getByRole('button',{name:'End interview'}).click()
    await page.getByText('Insufficient evidence.').waitFor()
    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(base+'/companies/'+entityId)
    await page.locator('a[href*="/arena?company="]').click()
    await page.getByRole('link',{name:/Beacon/}).waitFor()
    await page.goto(base+'/companies')
    await ready(page,'Company preparation paths')
    const mobileMenu = page.getByRole('button', { name: 'Toggle student navigation' })
    await mobileMenu.click()
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true')
    await page.getByRole('link', { name: 'Assessments', exact:true }).click()
    await ready(page, 'Mock assessments')
    await page.setViewportSize({ width: 768, height: 1024 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.setViewportSize({ width: 1440, height: 900 })
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    await page.getByRole('link', { name: 'Open assessment' }).click()
    await page.getByRole('button', { name: 'Start or resume assessment' }).click()
    await ready(page, 'Frontend mock assessment')
    await page.getByLabel('Option A').check()
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Submit assessment' }).click()
    await page.getByRole('status').getByText('2/2').waitFor()

    await page.setViewportSize({ width: 375, height: 812 })
    await page.goto(base + '/batches/' + entityId + '/topics/' + entityId)
    await page.getByRole('button', { name: 'Open JavaScript editor' }).click()
    await page.getByLabel('JavaScript solution').fill('process.stdin.pipe(process.stdout)')
    await page.getByRole('button', { name: 'Submit solution' }).click()
    await page.getByRole('status').getByText('Accepted', { exact: true }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)

    for (const [route, heading] of [
      ['/dashboard', 'Welcome.'], ['/batches', 'Your learning space'],
      ['/my-batches', 'Your learning space'], ['/coding-solved', 'Accepted coding problems'],
      ['/admin/dashboard', 'Admin dashboard'], ['/admin/companies', 'Companies'],
      ['/admin/assessments', 'Assessment builder'], ['/admin/users', 'Students'],
      ['/admin/batches', 'Batches'], ['/admin/settings', 'Settings and audit logs'],
      ['/unknown', 'Page not found'],
    ]) {
      await page.goto(base + route)
      await ready(page, heading)
    }
    await page.goto(base+'/admin/arena')
    await page.getByText(/Bulk import/).click()
    const row={title:'CSV example',statement:'Read, then print',tags:'[]',links:'[]',samples:'[{"input":"1","expected":"1"}]',hidden:'[{"input":"2","expected":"2"}]',references:'{}',starters:'{}',topic:'Loops',input:'number',output:'number',constraints:'positive',marks:2,seconds:4,memory:512,difficulty:'Easy'}
    const csv=rows=>page.locator('input[type=file]').setInputFiles({name:'arena.csv',mimeType:'text/csv',buffer:Buffer.from(Papa.unparse(rows))})
    await csv([row,row])
    await page.getByText(/duplicate title/).waitFor()
    await csv([row])
    await page.getByText(/1 rows ready/).waitFor()
    const {checkArena}=await import('./arena-flow.mjs')
    await checkArena(page,base,project)
    await page.goto(base + '/admin/assessments')
    await ready(page, 'Assessment builder')
    await page.getByRole('button', { name: 'Add', exact: true }).waitFor()
    await page.getByRole('button', { name: 'Select all eligible matching' }).click()
    await page.getByText('1 questions · 2 marks').waitFor()
    for (const width of [360, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 })
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `overflow at ${width}px`)
    }
    await page.getByLabel('Assessment title').fill('Builder smoke test')
    await page.getByRole('button', { name: 'Save draft' }).click()
    await page.getByText('Draft saved.').waitFor()
    assert.equal(savedAssessment.is_published, false)
    await page.getByRole('button', { name: 'Publish', exact: true }).click()
    await page.getByText('Assessment published with a frozen question snapshot.').waitFor()
    assert.equal(savedAssessment.is_published, true)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    server.httpServer.close()
  }
})
