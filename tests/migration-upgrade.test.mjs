import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { applyMigration, installAuthFixture, migrationNames, openDatabaseFixture } from './postgres-fixture.mjs'

test('upgrade legacy data in a separate database without replaying renumbered SQL', async () => {
  const db = await openDatabaseFixture()
  const student = '00000000-0000-4000-8000-000000000001'
  const batch = '00000000-0000-4000-8000-000000000002'
  const topic = '00000000-0000-4000-8000-000000000003'
  const lesson = '00000000-0000-4000-8000-000000000004'
  const question = '00000000-0000-4000-8000-000000000005'
  const nextStudent = '00000000-0000-4000-8000-000000000006'
  const snapshot = async () => (await db.query(`
    select (select row_to_json(p) from public.profiles p where p.id=$1) profile,
      (select row_to_json(e) from public.enrollments e where e.student_id=$1 and e.batch_id=$2) enrollment,
      (select row_to_json(lp) from public.lesson_progress lp where lp.student_id=$1 and lp.lesson_id=$3) lesson,
      (select row_to_json(pa) from public.practice_attempts pa where pa.student_id=$1 and pa.question_id=$4) practice,
      (select row_to_json(a) from public.assessment_attempts a where a.student_id=$1) assessment
  `, [student, batch, lesson, question])).rows[0]

  try {
    await installAuthFixture(db)
    const legacy = migrationNames.filter((name) => name < '20261115180000')
    const fingerprints = await readFile(new URL('../supabase/verification/legacy_migrations.sql', import.meta.url), 'utf8')
    assert.ok((await db.query(fingerprints)).rows.every((row) => !row.fingerprints_present))
    for (const migration of legacy) await applyMigration(db, migration)
    const verified = (await db.query(fingerprints)).rows
    assert.deepEqual(verified.map((row) => row.version), legacy.slice(0, 4).map((name) => name.split('_')[0]))
    assert.ok(verified.every((row) => row.fingerprints_present))
    await db.exec("create schema supabase_migrations; create table supabase_migrations.schema_migrations(version text primary key); insert into supabase_migrations.schema_migrations values ('20261115')")
    for (const { version } of verified) await db.query('insert into supabase_migrations.schema_migrations values ($1)', [version])
    await db.query("delete from supabase_migrations.schema_migrations where version='20261115'")

    await db.query("insert into auth.users(id,email) values ($1,'legacy@example.test')", [student])
    await db.query("insert into public.profiles(id,full_name,graduation_year) values ($1,'Legacy student',2019)", [student])
    await db.query("insert into public.batches(id,slug,title,category,is_published) values ($1,'legacy-batch','Legacy batch','Aptitude',true)", [batch])
    await db.query("insert into public.topics(id,slug,title,category,is_published) values ($1,'legacy-topic','Legacy topic','Aptitude',true)", [topic])
    await db.query("insert into public.lessons(id,topic_id,slug,title,lesson_order,is_published) values ($1,$2,'legacy-lesson','Legacy lesson',1,true)", [lesson, topic])
    await db.query("insert into public.batch_topics(batch_id,topic_id,topic_order) values ($1,$2,1)", [batch, topic])
    await db.query('insert into public.enrollments(student_id,batch_id) values ($1,$2)', [student, batch])
    await db.query('insert into public.lesson_progress(student_id,lesson_id) values ($1,$2)', [student, lesson])
    await db.query("insert into public.questions(id,topic_id,question_type,difficulty,statement) values ($1,$2,'essay','easy','Legacy prompt')", [question, topic])
    await db.query("insert into public.practice_attempts(student_id,batch_id,topic_id,question_id,status,response,submitted_at) values ($1,$2,$3,$4,'pending_review',$5,now())",
      [student, batch, topic, question, { text: 'Legacy answer' }])
    await db.query("insert into public.assessment_attempts(student_id,assessment_title,score,max_score) values ($1,'Legacy mock',7,10)", [student])
    const prior = await snapshot()
    assert.ok(Object.values(prior).every(Boolean))
    assert.equal(Number(prior.enrollment.progress_percent), 100)

    for (const migration of migrationNames.filter((name) => !legacy.includes(name))) await applyMigration(db, migration)
    assert.deepEqual(await snapshot(), prior)
    const ledger = (await db.query('select version from supabase_migrations.schema_migrations order by version')).rows
    assert.deepEqual(ledger.map((entry) => entry.version), verified.map((row) => row.version))
    await db.query("insert into auth.users(id,email) values ($1,'new@example.test')", [nextStudent])
    assert.equal((await db.query('select email from public.profiles where id=$1', [nextStudent])).rows[0].email, 'new@example.test')
  } finally {
    await db.close()
  }
})
