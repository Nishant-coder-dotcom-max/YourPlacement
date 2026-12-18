import assert from 'node:assert/strict'
import { test } from 'node:test'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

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
  const server = await createServer({ server: { host: '127.0.0.1', port: 0, strictPort: true } })
  let browser
  try {
    await server.listen()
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
      if (url.pathname.endsWith('/rpc/submit_mock_assessment')) {
        assert.deepEqual(route.request().postDataJSON().responses, { [entityId]: 'A' })
        return json({ score: 2, max_score: 2 })
      }
      if (url.pathname.startsWith('/rest/v1/')) {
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

    await page.goto(base + '/companies')
    await ready(page, 'Welcome back')
    await page.getByRole('button', { name: 'Continue with Google' }).click()
    await page.waitForURL(base + '/companies')
    await ready(page, 'Company preparation paths')
    assert.equal(oauthRequest.searchParams.get('provider'), 'google')
    assert.equal(oauthRequest.searchParams.get('redirect_to'), base + '/auth/callback')
    assert.equal(oauthRequest.searchParams.get('code_challenge_method'), 's256')
    assert.equal(tokenExchanges, 2)
    await page.reload()
    await ready(page, 'Company preparation paths')
    const mobileMenu = page.getByRole('button', { name: 'Toggle student navigation' })
    await mobileMenu.click()
    assert.equal(await mobileMenu.getAttribute('aria-expanded'), 'true')
    await page.getByRole('link', { name: 'Mock Tests' }).click()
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
      ['/dashboard', 'Welcome.'], ['/batches', 'Build your placement foundation'],
      ['/my-batches', 'Your enrolled preparation batches'], ['/coding-solved', 'Accepted coding problems'],
      ['/admin/dashboard', 'Admin dashboard'], ['/admin/companies', 'Companies'],
      ['/admin/assessments', 'Mock assessments'], ['/admin/users', 'Students'],
      ['/admin/batches', 'Batches'], ['/admin/settings', 'Settings and audit logs'],
      ['/unknown', 'Page not found'],
    ]) {
      await page.goto(base + route)
      await ready(page, heading)
    }
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
