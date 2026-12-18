# Phase 5A security test plan

Run this plan only after applying `20261115_create_secure_question_practice.sql` to a disposable, non-production Supabase project. The migration is intentionally not executed by this repository. Use separate authenticated test users: student A, student B, a content editor, a content reviewer, and an administrator/bootstrap operator. Keep the browser client configured only with the anonymous key.

## Test fixture

1. Create a published batch, a published topic, and its `batch_topics` relationship using the existing Phase 4 schema.
2. Enroll only student A in that batch.
3. As a trusted bootstrap operator (not a browser client), assign the editor and reviewer entries in `user_roles`. Confirm a student cannot insert, update, or delete any `user_roles` row, including their own.
4. As the content editor, create verified and published questions for MCQ, multiple select, numerical, fill-in-the-blank, essay, email, and coding. Create the required options before each automatic answer key. Add both sample and hidden coding test cases. Add explanation and published/unpublished solution fixtures with each reveal policy.
5. Keep additional fixtures unpublished, unverified, attached to an unpublished topic, and attached to a different topic/batch. These validate negative paths.

## Access control and leakage checks

1. **Anonymous denial.** As `anon`, select from `questions`, `question_options`, `question_answer_keys`, `question_test_cases`, `question_solutions`, `practice_attempts`, and `user_roles`; call every practice RPC. Expect no readable protected rows and/or a permission or authentication error. In particular, `get_practice_questions`, `submit_practice_answer`, and `get_practice_review` must not succeed.
2. **Direct protected-table denial.** As student A, query `questions` including `explanation`, plus all answer-key, test-case, solution, and role tables. Expect zero rows or permission denial. Confirm that no `answer_config`, hidden-case input/output, solution content, role assignment, or explanation is available by REST/direct SQL.
3. **Safe projection.** As enrolled student A, call `get_practice_questions(batch_id, topic_id)`. Confirm that it returns only verified, published questions belonging to that published batch/topic and only `id`, question fields needed to render, options, and sample test cases. Confirm it does not return `explanation`, `answer_config`, hidden test cases, or solutions.
4. **Publication gates.** Repeat the safe read and submission calls for an unpublished question, an unverified question, an unpublished topic, an unrelated topic, and an unpublished batch. Expect each to be unavailable. Unpublish a previously attempted question, topic, or batch and call `get_practice_review`; expect `Question is no longer available` and no reveal.
5. **Enrollment gate.** As student B (not enrolled), call both question-list and submit RPCs with otherwise-valid IDs. Expect denial. Enroll student B in another batch that shares neither the target relationship nor question, then retry. Expect denial.
6. **Ownership.** Submit an attempt as student B. As student A, query student B's `practice_attempts` and call `get_practice_review(student_b_attempt_id)`. Expect zero rows from the direct query and `Attempt not found` from the RPC.
7. **Append-only attempts.** As a student, attempt direct insert, update, and delete on `practice_attempts`, including writes to `is_correct`, `score`, `validated_at`, `feedback`, `reviewed_at`, `reviewed_by`, and `review_feedback`. Expect permission denial. Submit the same response twice through the RPC and verify two distinct rows with separate IDs; verify neither can be altered or deleted by the student.
8. **Role escalation.** As student A and as a content editor, try to grant a role to self or another account through REST/direct SQL. Expect permission denial. Verify that content editor access does not satisfy reviewer authorization for manual review. Verify the reviewer cannot directly alter role assignments.

## Validation and lifecycle checks

1. **Correctness validation.** For a verified/published/enrolled MCQ, multiple-select, numerical, and fill-in-the-blank question, submit one correct and one incorrect response. Verify each call creates a new attempt with `status = submitted`, server-derived `is_correct`, score `100` or `0`, and `submitted_at`/`validated_at` populated. Verify no answer key is in the response.
2. **Invalid student responses.** Submit an unknown MCQ option, unknown multiple-select option, duplicate multiple-select options, an empty multiple-select set, a non-finite numerical value, and malformed JSON shapes. Expect an RPC error and no attempt row.
3. **Invalid authoring configurations.** As a content editor, attempt malformed MCQ config, duplicate/invalid multiple-select keys, invalid numerical answer or negative tolerance, empty fill values, and answer keys for essay, email, reading-comprehension, or coding questions. Expect trigger errors. Attempt to attach options to a non-option question or test cases to a non-coding question. Expect trigger errors.
4. **Publication integrity.** Try to publish an automatic question without its answer key, with an invalid key, without a topic, on an unpublished topic, or without `verification_status = 'verified'`. Expect failure. Attempt to delete the answer key for a published automatic question or delete an option referenced by its key. Expect failure and verify the original data remains intact.
5. **Manual review.** Submit essay, email, and reading-comprehension responses as student A. Verify `pending_review`, null correctness/score/validation fields, and a submission timestamp. Call `review_practice_attempt` as student A and as an editor; expect denial. Call it as the reviewer with a valid score and feedback; verify `reviewed`, `reviewed_at`, `reviewed_by`, review feedback, and the assigned score. Retry review, review a non-manual attempt, and use scores outside 0–100; expect denial.
6. **Coding is deferred.** Submit a coding response and verify `execution_pending` with null correctness and score. Confirm no browser-accessible answer key exists and hidden test cases never appear in either direct student queries or the question-list RPC. Do not set `execution_complete` in a production-like flow until a future trusted execution service is introduced.
7. **Status-transition authority.** Verify students cannot directly create `in_progress` attempts or change an existing status. The only current student-created states are `submitted`, `pending_review`, and `execution_pending` through the submit RPC. `reviewed` is reachable only through the reviewer RPC. `execution_complete` remains reserved for a future trusted execution integration.

## Explanation and solution reveal checks

1. For an `in_progress` fixture, call `get_practice_review` and verify it returns neither explanation nor solutions.
2. For each automatic question, test `after_submission`, `after_correct`, `after_manual_review`, `after_execution_complete`, and `never` for explanations and solutions independently. Verify the corresponding field is null/empty until its exact condition is met; verify only `is_published` solutions are returned when allowed.
3. For a pending-review manual attempt, confirm `after_submission` may reveal only when configured, `after_manual_review` remains hidden until reviewer completion, and `never` remains hidden.
4. For coding attempts, verify neither explanations nor solutions are revealed in `execution_pending`, even under `after_submission`. If a future trusted executor sets `execution_complete`, verify only the configured policy permits disclosure.

## Phase 4 regression checks

1. As an enrolled student, complete and undo a published lesson. Verify the existing Phase 4 `lesson_progress` trigger recalculates only that student's enrollment progress.
2. As another student, attempt to create or remove that lesson progress. Expect the existing Phase 4 ownership/enrollment policy to deny it.
3. Verify published batch, topic, lesson, company, and company-role reads still behave according to the Phase 4 policies. Verify no Phase 5A policy reopens direct student access to `questions.explanation`.

## Recording results

Record the project URL, migration revision, SQL/API command used, authenticated role/user, expected result, actual result, and evidence for every case above. This document is a repeatable plan only; no database security test has been executed from this workspace.
