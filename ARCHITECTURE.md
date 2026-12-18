# YourPlacement architecture

## Application boundaries

The existing Vite SPA keeps public routes, student routes, and the administrator area in the same React Router tree. Feature modules load on demand. The browser communicates with Supabase using the public API key and the current session. Application state stays in the page that owns it, while the auth provider subscribes to Supabase session events.

The callback route exchanges the provider code once through the Supabase SDK. Recovery unlocks the password form only after the SDK emits its recovery event. An authenticated route redirect accepts local student routes. The OAuth destination is stored for that browser tab. Auth owns verified email, credentials and identity linking. The profile email is a separate editable field.

## Data ownership and administration

PostgreSQL RLS protects student data and published catalog reads. Trusted SQL provisions staff in `user_roles`. The administrator route guard checks this role through an RPC for navigation. Policies and individual RPCs check privileges in PostgreSQL. The student directory exposes operational fields through a role-checked view. Audit triggers record actions and record identifiers with the actor UUID, and client roles have no audit write privileges.

Published content is managed through the existing catalog tables. Topics own lessons and practice questions. A batch connects topics to student enrollments. Company roles own recruitment stages. Questions can point to a company, stage and topic. Normalized answer keys and hidden test cases stay behind role checks. The question editor updates question data, answers and options in a single transaction. CSV import checks duplicates by normalized statement and topic and commits the whole file atomically.

Lesson completion is student-owned. Enrollment progress is calculated in PostgreSQL, including on enrollment and after completion changes. Existing profile and learning records remain usable after the additive migrations.

## Mock assessments

An assessment can be open to all active students or limited to an enrolled batch. Optional availability timestamps control starting windows. The catalog can also associate an assessment with a company. Publishing validates the ordered sections and freezes its verified MCQs, marks, options and keys in a private version record. Starting copies that snapshot into a private attempt session. One student can complete one attempt per assessment record. Republish to update the next student’s snapshot, or create another assessment to offer a retake.

The student assessment RPC returns visible question fields only. Stored answers are accepted before the server deadline. After the deadline the submission uses only answers stored before it. Submission validates option membership, grades on the server and writes the dashboard’s existing assessment history in the same transaction. Retrying submission returns the stored result. Scores floor at zero after negative marking. These are preparation tests. Use practice-unpublished questions if you want to withhold answer explanations from students who use the separate learning catalog.

## Future interviews

`src/features/interviews/contracts.ts` defines the requests, sessions, transcript, feedback and conversation boundaries. A future implementation can use an authenticated server adapter for resume upload and parsing, provider credentials, temporary voice access, and history. The browser should exchange an opaque resume ID and session ID with the service. Store resumes and transcripts privately by student ID and define consent, retention, deletion and session-expiry behavior before enabling recording. No interview routes, provider services, or storage are required by the current app.

## Coding submissions

The student browser queues JavaScript text through PostgreSQL. RLS and the RPC verify the student, batch enrollment, and published question. The queue snapshots the case inputs and expected outputs, limits the global backlog and per-student submission rate, and uses expiring leases. Healthy workers claim jobs using a restricted PostgreSQL group role. Only the matching current lease can complete a job.

A dedicated Linux worker creates one gVisor container per test case with a digest-pinned image, no network, a read-only filesystem, a non-root user, no Linux capabilities, and explicit memory, CPU, PID, output, and time limits. The source is mounted read-only; the current test's input is supplied through standard input. Expected output stays with the host grader and logs, source, and hidden case data stay outside the student response. PostgreSQL clears the stored job source and cases after completion, and only accepted solutions add to the existing solved metric. The worker verifies the runtime before advertising availability.
