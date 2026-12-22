import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { test } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const url = process.env.TEST_LIVE_SUPABASE_URL
const mailbox = process.env.TEST_LIVE_MAILPIT_URL
const key = process.env.TEST_LIVE_SUPABASE_ANON_KEY
const adminEmail = process.env.TEST_LIVE_ADMIN_EMAIL
const adminPassword = process.env.TEST_LIVE_ADMIN_PASSWORD
const appPort = Number(process.env.TEST_LIVE_APP_PORT ?? 5179)
const enabled = process.env.TEST_LIVE_ALLOW_WRITES === 'isolated-test-project'

function data(result, action) {
  if (result.error) throw Error(action + ': ' + result.error.message)
  return result.data
}

async function emailLink(address, excludedId) {
  for (let retry = 0; retry < 25; retry++) {
    const search = new URL('/api/v1/search', mailbox)
    search.searchParams.set('query', 'to:' + address)
    const list = await fetch(search, { signal: AbortSignal.timeout(4000) })
    assert.ok(list.ok, 'Mailpit search')
    const message = (await list.json()).messages.find(({ ID }) => ID !== excludedId)
    if (message) {
      const details = await fetch(new URL('/api/v1/message/' + message.ID, mailbox), { signal: AbortSignal.timeout(4000) })
      assert.ok(details.ok, 'Mailpit message')
      const { HTML, Text } = await details.json()
      const link = (Text?.match(/https?:\/\/[^\s<>()]+\/verify\?[^\s<>()]+/) ?? HTML?.match(/https?:\/\/[^"\s<>]+\/verify\?[^"\s<>]+/))?.[0]
      if (!link) throw Error('Missing verification link in SMTP message')
      const target = new URL(link.replaceAll('&amp;', '&'))
      assert.equal(target.origin, new URL(url).origin)
      return { href: target.href, id: message.ID }
    }
    await delay(400)
  }
  throw Error('No matching email delivered to Mailpit')
}

test('real Auth, SMTP, PostgREST, browser registration, admin workflows, assessment and persistence', { skip: !enabled }, async () => {
  assert.ok(url && key && adminEmail && adminPassword && mailbox, 'Set the dedicated staging variables from SETUP_GUIDE.md.')
  const admin = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
  data(await admin.auth.signInWithPassword({ email: adminEmail, password: adminPassword }), 'Administrator login')
  assert.equal(data(await admin.rpc('has_content_role', { required_role: 'admin' }), 'Administrator role'), true)
  const tag = 'qa-' + randomUUID().slice(0, 8)
  const published = { is_published: true }
  const add = async (table, row) => data(await admin.from(table).insert(row).select().single(), 'Insert ' + table)
  const update = async (table, id, fields) => data(await admin.from(table).update(fields).eq('id', id).select().single(), 'Update ' + table)
  const company = await add('companies', { name: tag, slug: tag, ...published })
  const role = await add('company_roles', { company_id: company.id, title: tag + ' role', hiring_year: 2026, ...published })
  const stage = await add('recruitment_stages', { company_role_id: role.id, title: tag + ' round', stage_order: 1 })
  const batch = await add('batches', { title: tag + ' batch', slug: tag, category: 'Aptitude', ...published })
  const topic = await add('topics', { title: tag + ' topic', slug: tag, category: 'Aptitude', ...published })
  data(await admin.from('batch_topics').insert({ batch_id: batch.id, topic_id: topic.id, topic_order: 1 }), 'Add batch topic')
  assert.equal(data(await admin.from('batch_topics').update({ topic_order: 2 }).eq('batch_id', batch.id).eq('topic_id', topic.id).select().single(), 'Update batch topic').topic_order, 2)
  const lesson = await add('lessons', { topic_id: topic.id, title: tag + ' lesson', slug: tag, lesson_order: 1, ...published })
  assert.equal((await update('companies', company.id, { eligibility: 'All branches' })).eligibility, 'All branches')
  assert.equal((await update('company_roles', role.id, { description: 'Role details' })).description, 'Role details')
  assert.equal((await update('recruitment_stages', stage.id, { duration_minutes: 25 })).duration_minutes, 25)
  assert.equal((await update('batches', batch.id, { description: 'Batch details' })).description, 'Batch details')
  assert.equal((await update('topics', topic.id, { description: 'Topic details' })).description, 'Topic details')
  assert.equal((await update('lessons', lesson.id, { content: 'Lesson details' })).content, 'Lesson details')

  const options = [{ option_key: 'A', option_text: 'Correct choice' }, { option_key: 'B', option_text: 'Other choice' }]
  const question = {
    statement: tag + ' question', topic_id: topic.id, company_id: company.id, recruitment_stage_id: stage.id,
    difficulty: 'easy', verification_status: 'verified', is_published: true, marks: 3,
    question_type: 'mcq', options, answer_config: { option_key: 'A' },
  }
  const createQuestion = async (payload) => data(await admin.rpc('admin_save_question', { payload }), 'Save question')
  const questionId = await createQuestion(question)
  await createQuestion({ ...question, id: questionId, explanation: 'Updated explanation' })
  const imported = { ...question, statement: tag + ' imported draft', is_published: false, verification_status: 'draft' }
  assert.deepEqual(data(await admin.rpc('admin_preview_question_import', { rows: [question] }), 'Duplicate preview'), [2])
  assert.equal(data(await admin.rpc('admin_import_questions', { rows: [imported] }), 'CSV import'), 1)
  const removable = data(await admin.from('questions').update({ verification_status: 'archived' }).eq('statement', imported.statement).select('id').single(), 'Archive fixture question')
  assert.equal(data(await admin.from('questions').delete().eq('id', removable.id).select('id').single(), 'Delete fixture question').id, removable.id)
  const mock = await add('mock_assessments', {
    title: tag + ' mock', duration_minutes: 5, batch_id: batch.id, company_id: company.id,
    sections: [{ title: 'Aptitude', question_ids: [questionId] }], is_published: true,
  })
  assert.equal((await update('mock_assessments', mock.id, { duration_minutes: 6 })).duration_minutes, 6)

  const practice = [
    [questionId, { option_key: 'A' }],
    [await createQuestion({ ...question, question_type: 'multiple_select', statement: tag + ' multiple', answer_config: { option_keys: ['A', 'B'] } }), { option_keys: ['B', 'A'] }],
    [await createQuestion({ ...question, question_type: 'numerical', statement: tag + ' numerical', options: [], answer_config: { answer: 5, tolerance: 0.1 } }), { value: 5.03 }],
    [await createQuestion({ ...question, question_type: 'fill_in_blank', statement: tag + ' fill', options: [], answer_config: { accepted_values: ['Answer'], case_sensitive: false } }), { value: 'answer' }],
    [await createQuestion({ ...question, question_type: 'essay', statement: tag + ' essay', options: [], answer_config: null }), { text: 'A student’s response' }],
  ]
  const coding = await createQuestion({ ...question, question_type: 'coding', statement: tag + ' coding',
    options: [], answer_config: null, test_cases: [{ input: 'example', expected_output: 'example', is_sample: true }] })

  const email = tag + '@yourplacement.test'
  const password = 'A' + randomUUID() + '!3'
  const newPassword = 'B' + randomUUID() + '!4'
  const app = 'http://127.0.0.1:' + appPort
  process.env.VITE_SUPABASE_URL = url
  process.env.VITE_SUPABASE_ANON_KEY = key
  const server = await createServer({ server: { host: '127.0.0.1', port: appPort, strictPort: true } })
  let browser

  try {
    await server.listen()
    browser = await chromium.launch(process.env.TEST_BROWSER_EXECUTABLE
      ? { executablePath: process.env.TEST_BROWSER_EXECUTABLE } : { channel: 'chrome' })
    const page = await browser.newPage({ viewport: { width: 375, height: 812 } })
    page.setDefaultTimeout(15_000)
    const scriptErrors = []
    page.on('pageerror', (error) => scriptErrors.push(error.message))
    const login = async (activePassword) => {
      await page.getByLabel('Email address').fill(email)
      await page.getByLabel('Password', { exact: true }).fill(activePassword)
      await page.getByRole('button', { name: 'Sign in', exact: true }).click()
    }

    await page.goto(app + '/register')
    await page.getByLabel('Email address').fill(email)
    await page.getByLabel('Password', { exact: true }).fill(password)
    await page.getByRole('button', { name: 'Create account' }).click()
    await page.getByText('Check your email', { exact: false }).waitFor()
    const student = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    assert.ok((await student.auth.signInWithPassword({ email, password })).error, 'Unconfirmed email must be denied')
    const confirmation = await emailLink(email)
    await page.goto(confirmation.href)
    await page.waitForURL(app + '/dashboard')
    await page.getByRole('dialog').getByRole('button',{name:'Maybe Later'}).click()
    await page.reload()
    await page.getByRole('heading', { name: /^Welcome/ }).waitFor()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.equal(await page.evaluate(async () => {
      const { supabase } = await import('/src/lib/supabase.ts')
      const first = await supabase.auth.getSession()
      const second = await supabase.auth.refreshSession()
      return !second.error && first.data.session?.refresh_token !== second.data.session?.refresh_token
    }), true)

    const identity = data(await student.auth.signInWithPassword({ email, password }), 'Confirmed student login').user.id
    assert.equal(await page.getByRole('dialog').count(),0)
    const initial=data(await student.rpc('my_membership'),'Read plans')
    assert.deepEqual(initial.history,[])
    const plan=initial.plans.find(p=>p.code==='elite')
    assert.equal(plan.price,0)
    assert.match((await student.rpc('open_batch',{batch:batch.id})).error.message,/enrollment_required/)
    data(await student.rpc('enroll_plan',{plan:plan.id,expected_revision:plan.revision}),'Explicit Elite enrollment')
    assert.ok((await student.rpc('admin_overview')).error)
    assert.ok((await student.from('mock_assessments').insert({ title: 'disallowed', duration_minutes: 1 })).error)
    data(await admin.from('enrollments').insert({ student_id: identity, batch_id: batch.id }), 'Admin enroll student')
    assert.equal(data(await admin.from('admin_students').select('id').eq('id', identity).single(), 'Find registered student').id, identity)

    await page.goto(app + '/batches/' + batch.id + '/topics/' + topic.id)
    await page.getByRole('button', { name: 'Mark complete' }).click()
    await page.getByRole('button', { name: 'Completed', exact: true }).waitFor()
    await page.reload()
    await page.getByRole('button', { name: 'Completed', exact: true }).waitFor()
    assert.equal(Number(data(await student.from('enrollments').select('progress_percent').eq('batch_id', batch.id).single(), 'Read student progress').progress_percent), 100)

    for (const [id, response] of practice) {
      const [attempt] = data(await student.rpc('submit_practice_answer', {
        target_batch_id: batch.id, target_topic_id: topic.id, target_question_id: id, submitted_response: response,
      }), 'Submit practice response')
      if (response.text) {
        assert.equal(attempt.status, 'pending_review')
        data(await admin.rpc('review_practice_attempt', {
          target_attempt_id: attempt.attempt_id, reviewed_correct: true, reviewed_score: 90, reviewer_feedback: 'Good explanation',
        }), 'Review descriptive answer')
      } else {
        assert.equal(attempt.is_correct, true)
      }
    }
    assert.equal(data(await student.rpc('my_coding_submission', { question: coding }), 'Check coding runner')[0].available, false)
    await page.getByRole('button', { name: 'Open JavaScript editor' }).click()
    await page.getByText('The coding runner is offline.').waitFor()
    assert.equal(await page.getByRole('button', { name: 'Submit solution' }).isDisabled(), true)

    await page.goto(app + '/assessments/' + mock.id)
    await page.getByRole('button', { name: 'Start or resume assessment' }).click()
    await page.getByLabel('Correct choice').check()
    await createQuestion({ ...question, id: questionId, answer_config: { option_key: 'B' } })
    page.once('dialog', (dialog) => dialog.accept())
    await page.getByRole('button', { name: 'Submit assessment' }).click()
    await page.getByRole('status').getByText('3/3').waitFor()
    await page.goto(app + '/dashboard')
    await page.getByText(mock.title, { exact: true }).waitFor()
    assert.ok(data(await admin.from('admin_mock_results').select('score').eq('assessment_id', mock.id).single(), 'Read completed assessment').score === 3)

    await page.goto(app + '/forgot-password')
    await page.getByLabel('Email address').fill(email)
    await page.getByRole('button', { name: 'Send recovery email' }).click()
    await page.getByText('you’ll receive', { exact: false }).waitFor()
    const recovery = await emailLink(email, confirmation.id)
    await page.goto(recovery.href)
    await page.getByLabel('Password', { exact: true }).fill(newPassword)
    await page.getByLabel('Confirm password').fill(newPassword)
    await page.getByRole('button', { name: 'Update password' }).click()
    await page.getByText('Password updated.', { exact: false }).waitFor()
    assert.ok((await student.auth.signInWithPassword({ email, password })).error, 'Old password must be denied')
    await login(newPassword)
    await page.waitForURL(app + '/dashboard')
    await page.goto(app + '/admin/questions')
    await page.getByRole('heading', { name: 'Administrator access required' }).waitFor()
    const suspend = async (suspended) => data(await admin.rpc('admin_set_student_status', { target_student: identity, suspend: suspended }), 'Change student status')
    await suspend(true)
    assert.ok((await student.auth.signInWithPassword({ email, password: newPassword })).error, 'Suspended account must be denied')
    await suspend(false)
    data(await student.auth.signInWithPassword({ email, password: newPassword }), 'Restored student login')
    assert.ok(data(await admin.from('admin_audit_log').select('id').limit(1), 'Read audit log').length)

    const adminPage = await browser.newPage({ viewport: { width: 375, height: 812 } })
    await adminPage.goto(app + '/admin/login')
    await adminPage.getByLabel('Email address').fill(adminEmail)
    await adminPage.getByLabel('Password', { exact: true }).fill(adminPassword)
    await adminPage.getByRole('button', { name: 'Sign in', exact: true }).click()
    await adminPage.waitForURL(app + '/admin/dashboard')
    await adminPage.getByRole('link', { name: /^questions$/i }).click()
    await adminPage.getByRole('heading', { name: 'Questions', exact: true }).waitFor()
    await adminPage.getByLabel('Search questions').fill(tag)
    await adminPage.getByRole('button', { name: 'Search', exact: true }).click()
    await adminPage.getByText(question.statement, { exact: true }).waitFor()
    assert.equal(await adminPage.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true)
    assert.deepEqual(scriptErrors, [])
  } finally {
    await browser?.close()
    await server.close()
  }
})
