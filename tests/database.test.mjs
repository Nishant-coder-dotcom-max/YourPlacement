import assert from 'node:assert/strict'
import { test } from 'node:test'
import { applyMigration, installAuthFixture, migrationNames, openDatabaseFixture } from './postgres-fixture.mjs'

const admin = '00000000-0000-4000-8000-000000000001'
const student = '00000000-0000-4000-8000-000000000002'
const other = '00000000-0000-4000-8000-000000000003'
const topic = '00000000-0000-4000-8000-000000000004'
const batch = '00000000-0000-4000-8000-000000000005'
const lesson = '00000000-0000-4000-8000-000000000006'
const mock = '00000000-0000-4000-8000-000000000007'

test('clean migrations, student ownership, admin question workflow and assessment scoring', async () => {
  const db = await openDatabaseFixture()
  const select = async (query, params = []) => (await db.query(query, params)).rows
  async function as(user, role = 'authenticated') {
    await db.exec('reset role')
    await db.query("select set_config('request.jwt.claim.sub', $1, false)", [user])
    await db.exec('set role ' + role)
  }

  try {
    await installAuthFixture(db)
    for (const file of migrationNames) await applyMigration(db, file)

    await db.query('insert into auth.users(id) values ($1), ($2), ($3)', [admin, student, other])
    await db.query("insert into public.user_roles(user_id, role) values ($1, 'admin')", [admin])
    await as('', 'anon')
    await assert.rejects(select('select public.admin_overview()'), /permission denied/i)

    await as(student)
    assert.equal((await select("select public.has_content_role('admin') as allowed"))[0].allowed, false)
    await assert.rejects(select('select public.admin_overview()'), /administrator access/i)
    await assert.rejects(select("insert into public.user_roles values ($1, 'admin')", [student]), /permission denied/i)
    assert.equal((await select('select * from public.admin_students')).length, 0)
    await assert.rejects(select('select public.admin_save_question($1)', [{}]), /administrator access/i)

    await as(admin)
    assert.equal((await select("select public.has_content_role('admin') as allowed"))[0].allowed, true)
    await db.query("insert into public.topics(id,slug,title,category,is_published) values ($1,'test-topic','Test topic','Aptitude',true)", [topic])
    await db.query("insert into public.batches(id,slug,title,category,is_published) values ($1,'test-batch','Test batch','Aptitude',true)", [batch])
    await db.query('insert into public.batch_topics(batch_id,topic_id,topic_order) values ($1,$2,1)', [batch, topic])
    await db.query("insert into public.lessons(id,topic_id,slug,title,lesson_order,is_published) values ($1,$2,'test-lesson','Test lesson',1,true)", [lesson, topic])
    const content = {
      statement: 'Question one', question_type: 'mcq', difficulty: 'easy', topic_id: topic,
      verification_status: 'verified', is_published: true, marks: 3,
      options: [{ option_key: 'A', option_text: 'First' }, { option_key: 'B', option_text: 'Second' }],
      answer_config: { option_key: 'A' },
    }
    await assert.rejects(select('select public.admin_save_question($1)', [{ ...content, answer_config: { option_key: 'C' } }]), /invalid option/i)
    const [{ id }] = await select('select public.admin_save_question($1) id', [content])
    const [{ id: draftId }] = await select('select public.admin_save_question($1) id', [{
      ...content, statement: 'Draft question', verification_status: 'draft', is_published: false,
    }])
    assert.deepEqual((await select('select public.admin_preview_question_import($1) duplicates', [JSON.stringify([content])]))[0].duplicates, [2])
    await assert.rejects(select('select public.admin_import_questions($1)', [JSON.stringify([{ ...content, statement: 'Imported first' }, content])]), /duplicate/i)
    assert.equal((await select("select id from public.questions where statement = 'Imported first'")).length, 0)
    await db.query("insert into public.mock_assessments(id,title,batch_id,duration_minutes,sections,is_published) values ($1,'Test mock',$2,30,$3,true)",
      [mock, batch, JSON.stringify([{ title: 'Aptitude', question_ids: [id] }])])

    await as(student)
    assert.deepEqual(await select("update public.questions set statement='Unauthorized' where id=$1 returning id", [draftId]), [])
    assert.deepEqual(await select('delete from public.questions where id=$1 returning id', [draftId]), [])
    assert.equal((await select('select * from public.question_answer_keys')).length, 0)
    assert.deepEqual((await select('select id from public.profiles')).map((row) => row.id), [student])
    await assert.rejects(select("update public.profiles set id=$1 where id=$2", [other, student]), /row-level security/i)
    await assert.rejects(select('select public.admin_set_student_status($1,true)', [other]), /administrator access/i)
    await assert.rejects(select('select * from public.mock_assessment_versions'), /permission denied/i)
    await assert.rejects(select('select public.start_mock_assessment($1)', [mock]), /unavailable/i)
    await assert.rejects(select('insert into public.enrollments(student_id,batch_id,progress_percent) values ($1,$2,100)', [student, batch]), /permission denied/i)
    await assert.rejects(select('insert into public.enrollments(student_id,batch_id) values ($1,$2)', [other, batch]), /row-level security/i)
    await db.query('insert into public.enrollments(student_id,batch_id) values ($1,$2)', [student, batch])
    assert.equal((await select('select progress_percent from public.enrollments'))[0].progress_percent, '0.00')
    await db.query('insert into public.lesson_progress(student_id,lesson_id) values ($1,$2)', [student, lesson])
    assert.equal((await select('select progress_percent from public.enrollments'))[0].progress_percent, '100.00')
    const [{ attempt }] = await select('select public.start_mock_assessment($1) attempt', [mock])
    assert.equal(attempt.questions[0].answer, undefined)
    assert.equal(attempt.questions.length, 1)
    await assert.rejects(select('select public.submit_mock_assessment($1,$2)', [attempt.id, { [id]: 'C' }]), /invalid assessment option/i)
    const [{ attempt_id: practiceId }] = await select('select * from public.submit_practice_answer($1,$2,$3,$4)', [batch, topic, id, { option_key: 'A' }])
    assert.equal((await select('select * from public.get_practice_reviews($1::uuid[])', [[practiceId]]))[0].attempt_id, practiceId)

    await as(other)
    assert.equal((await select('select * from public.practice_attempts')).length, 0)
    assert.equal((await select('select * from public.get_practice_reviews($1::uuid[])', [[practiceId]])).length, 0)
    await assert.rejects(select('select public.submit_mock_assessment($1,$2)', [attempt.id, {}]), /unavailable/i)

    await as(admin)
    await select('select public.admin_save_question($1)', [{ ...content, id, answer_config: { option_key: 'B' } }])
    assert.deepEqual(await select("update public.questions set verification_status='archived', is_published=false where id=$1 returning id", [draftId]), [{ id: draftId }])
    assert.deepEqual(await select('delete from public.questions where id=$1 returning id', [draftId]), [{ id: draftId }])
    await assert.rejects(select('delete from public.questions where id=$1', [id]), /foreign key/i)
    await select('select public.admin_set_student_status($1,true)', [student])
    assert.ok((await select('select * from public.admin_audit_log')).length > 0)
    await assert.rejects(select('delete from public.admin_audit_log'), /permission denied/i)

    await as(student)
    assert.equal((await select('select * from public.enrollments')).length, 0)
    await assert.rejects(select('select public.get_practice_questions($1,$2)', [batch, topic]), /active account required/i)
    await as(admin)
    await select('select public.admin_set_student_status($1,false)', [student])

    await as(student)
    await select('select public.save_mock_response($1,$2,$3)', [attempt.id, id, 'A'])
    await db.exec('reset role')
    await db.query("update public.mock_attempt_sessions set deadline = now() - interval '1 second' where id=$1", [attempt.id])
    await as(student)
    await assert.rejects(select('select public.save_mock_response($1,$2,$3)', [attempt.id, id, 'B']), /expired/i)
    const [{ result }] = await select('select public.submit_mock_assessment($1,$2) result', [attempt.id, { [id]: 'B' }])
    assert.deepEqual(result, { score: 3, max_score: 3 })
    const [{ result: retry }] = await select('select public.submit_mock_assessment($1,$2) result', [attempt.id, {}])
    assert.deepEqual(retry, result)
    assert.equal((await select('select * from public.assessment_attempts')).length, 1)
    assert.equal((await select('select * from public.admin_mock_results')).length, 0)
    await as(admin)
    assert.equal((await select('select * from public.admin_mock_results')).length, 1)

    const [{ id: coding }] = await select('select public.admin_save_question($1) id', [{
      ...content, statement: 'Echo input', question_type: 'coding', options: [], answer_config: null,
      test_cases: [
        { input: 'sample', expected_output: 'sample', is_sample: true },
        { input: 'hidden case', expected_output: 'hidden case', is_sample: false },
      ],
    }])
    const request = '00000000-0000-4000-8000-000000000008'
    const program = 'process.stdin.pipe(process.stdout)'
    await as(student)
    await assert.rejects(select('select * from public.claim_coding_job()'), /permission denied/i)
    await assert.rejects(select('select * from public.coding_jobs'), /permission denied/i)
    assert.equal((await select('select available from public.my_coding_submission($1)', [coding]))[0].available, false)
    await assert.rejects(select('select public.queue_coding_submission($1,$2,$3,$4,$5)', [batch, topic, coding, request, program]), /offline/i)
    await as('', 'placement_judge')
    assert.equal((await select('select * from public.claim_coding_job()')).length, 0)
    await assert.rejects(select('select * from public.profiles'), /permission denied/i)

    await as(student)
    const visible = await select('select sample_test_cases from public.get_practice_questions($1,$2) where id=$3', [batch, topic, coding])
    assert.deepEqual(visible[0].sample_test_cases.map((sample) => sample.input), ['sample'])
    await assert.rejects(select('select * from public.submit_practice_answer($1,$2,$3,$4)', [batch, topic, coding, { code: program }]), /coding submission queue/i)
    await assert.rejects(select('select public.queue_coding_submission($1,$2,$3,$4,$5)', [batch, topic, coding, request, 'é'.repeat(8193)]), /16384 bytes/i)
    const queue = () => select('select public.queue_coding_submission($1,$2,$3,$4,$5) id', [batch, topic, coding, request, program])
    const [{ id: codingJob }] = await queue()
    assert.equal((await queue())[0].id, codingJob)
    await as(other)
    assert.equal((await select('select status from public.my_coding_submission($1)', [coding]))[0].status, null)
    await assert.rejects(select('select public.queue_coding_submission($1,$2,$3,$4,$5)', [batch, topic, coding, request, program]), /unavailable/i)

    await as('', 'placement_judge')
    const [claimed] = await select('select * from public.claim_coding_job()')
    assert.equal(claimed.id, codingJob)
    assert.equal(claimed.source, program)
    assert.deepEqual(claimed.cases.map(({ input }) => input), ['sample', 'hidden case'])
    assert.equal((await select('select public.finish_coding_job($1,$2,$3) ok', [codingJob, request, 'accepted']))[0].ok, false)
    assert.equal((await select('select public.finish_coding_job($1,$2,$3) ok', [codingJob, claimed.lease, 'accepted']))[0].ok, true)
    assert.equal((await select('select public.finish_coding_job($1,$2,$3) ok', [codingJob, claimed.lease, 'wrong_answer']))[0].ok, false)
    await as(student)
    assert.equal((await select('select status from public.my_coding_submission($1)', [coding]))[0].status, 'accepted')
    assert.equal((await select('select status from public.coding_submissions'))[0].status, 'accepted')
    await db.exec('reset role')
    assert.deepEqual((await select('select source, cases from public.coding_jobs where id=$1', [codingJob]))[0], { source: null, cases: null })
  } finally {
    await db.close()
  }
})
