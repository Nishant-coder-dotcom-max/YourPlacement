import {similarity} from '../src/features/studio/feedback.ts'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { studentDestination } from '../src/features/auth/destination.ts'
import { readQuestionCsv, writeQuestionCsv } from '../src/features/admin/questionCsv.ts'

test('sequence match handles omissions, case and reordering',()=>{
 assert.deepEqual(similarity('One two three','ONE three.'),{score:67,missing:['two']})
 assert.ok(similarity('a b','b a').score<100)
})
test('post-login redirects preserve the student route and reject foreign or normalized unsafe paths', () => {
  assert.equal(studentDestination('/assessments?company=abc#round'), '/assessments?company=abc#round')
  assert.equal(studentDestination('/interviews'), '/interviews')
  assert.equal(studentDestination('/arena?problem=abc&company=xyz#editor'),'/arena?problem=abc&company=xyz#editor')
  assert.equal(studentDestination('/interviews?company=abc'),'/interviews?company=abc')
  for (const bad of [null, 'https://external.example', '//external.example', '/dashboard/../admin', '/dashboard/%2e%2e/admin', '/dashboard\\..\\admin', '/dashboard\n']) {
    assert.equal(studentDestination(bad), '/dashboard')
  }
})

test('question CSV round-trips multiline text, quotes, metadata and spreadsheet-sensitive cells', () => {
  const question = {
    statement: '=A1\r\nWhat is "correct"?', question_type: 'mcq', difficulty: 'easy', verification_status: 'draft',
    is_published: false, marks: 1, options: [{ option_key: 'A', option_text: '1, 2' }], answer_config: { option_key: 'A' },
  }
  const csv = writeQuestionCsv([question])
  assert.match(csv, /"'=A1/)
  const [row] = readQuestionCsv('\uFEFF' + csv)
  for (const [key, value] of Object.entries(question)) assert.deepEqual(row[key], value)
  assert.throws(() => readQuestionCsv(writeQuestionCsv([question, question])), /duplicate/i)
  assert.throws(() => readQuestionCsv(writeQuestionCsv([{ ...question, marks: -1 }])), /marks/i)
  assert.throws(() => readQuestionCsv(csv + '\r\n"open quote'), /quote/i)
})
