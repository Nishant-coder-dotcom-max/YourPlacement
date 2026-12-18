# YourPlacement audit

## Confirmed findings and changes

| Severity | Finding | Affected area | Change |
| --- | --- | --- | --- |
| High | The enrollment insert policy checked ownership and published status, but ordinary table grants allowed the student to include an arbitrary progress percentage. | `enrollments`, legacy dashboard and batch migrations | Restrict insert columns and calculate progress in triggers. Verify ownership and the stored percentage under authenticated roles. |
| High | Four legacy migration files shared one CLI version, and alphabetical order ran dependent scripts early. The README also omitted the practice migrations. | `supabase/migrations`, README | Give the four files ordered, unique versions. Document existing database reconciliation before upgrades. |
| High | Student enrollment and practice existed, but there was no administrative route or end-to-end authoring path. | `src/App.tsx`, Supabase catalog | Add role-checked admin routes, transactional question authoring, catalog editors, student management and immutable audit records. |
| High | Assessment tables held dashboard records only. They did not provide a test creation, attempt or scoring workflow. | Dashboard attempts, mock assessment routes and schema | Add assessment publishing, batch/company associations, frozen questions, timed responses, server scoring and persisted results. |
| Medium | Login and registration offered only Google. Both landed straight on a protected dashboard, with no dedicated failure or recovery path. | Auth context, provider and routes | Add email registration, verification callback, password login, recovery and a dedicated Google PKCE callback. Route guards wait for auth initialization. |
| Medium | Switching topic URLs could preserve answers from the previous topic. Two synchronous practice effects also caused lint warnings. | `TopicPage.tsx` | Scope state to the batch/topic pair, cancel stale reads and derive restoration status. |
| Medium | A failed profile lookup rendered a blank editable form, which could overwrite stored data if the connection recovered before saving. | `ProfilePage.tsx`, `ProfileForm.tsx` | Show a retry state and only render the form after a response. Create new profiles on Auth user insertion. |
| Medium | No route presented company eligibility or placement patterns, and recruitment stages were shown without role grouping. | Company detail and catalogue | Display company details and rounds by role, validate external link schemes, and add company search and linked assessments. |
| Medium | The app shipped with an eager route bundle, and the initial build reported a JavaScript chunk above 500 kB. | `src/App.tsx` | Lazy-load routes including admin and landing content. Use counted queries for the dashboard coding metric and paginate admin records, mock tests and companies. |
| Low | Invalid URLs silently showed the landing page. Navigation included nested interactive elements and unlabeled practice inputs. | Router, public header and practice forms | Add a page-not-found route, meaningful links, navigation state and accessible answer labels. |
| Low | The example env pointed to a specific Supabase project. | `.env.example`, Vite config | Use sample placeholders and reject credentials intended for server use in browser configuration. |

## Feature inventory

| Feature | Current behavior | Verification |
| --- | --- | --- |
| Landing and navigation | Preparation tracks, section links and paths to company and batch catalogues. | Browser route smoke checks plus source inspection. |
| Student authentication | Email forms, verification and recovery through PKCE, Google, logout, session persistence and protected-route return. | Browser with mocked Auth endpoints. Hosted email, OAuth and token refresh remain staging checks. |
| Student dashboard and profile | Own profile, batch progress, solved count, recent mock results and existing upcoming/activity summaries. | PostgreSQL role and progress checks, browser protection and network-failure handling. Existing hosted data was not inspected. |
| Batches and courses | Catalogue, search/category filters, enrollment, batch details, topics, lesson completion and saved progress. | PostgreSQL ownership and progress checks. Content depth depends on the published catalog. |
| Aptitude, logical reasoning, verbal and technical practice | Content is organized by published batch topics. Existing automatic and descriptive practice response types remain. | PostgreSQL MCQ and descriptive tests. Numerical, fill-in-the-blank and multiple-select need a staging content pass. |
| Coding practice | Read existing coding questions, sample case data and accepted submissions. Admins can edit question test cases. | Route smoke and source inspection. The JavaScript queue and worker are implemented. Runner acceptance remains pending. |
| Company preparation | Company search, hiring roles, recruitment rounds, eligibility, placement pattern and associated mock tests. | Browser path smoke and migration checks. Hosted company data remains unverified. |
| Mock assessments | Published MCQs, ordered sections, marks, negative marking, availability, batch access, timer, recoverable attempt and result history. | Real PostgreSQL scoring and answer ownership plus browser with mocked API. |
| Staff workflows | Questions, batch content, company content, assessments, users, administrative settings and logs. | SQL checks for role denial, question mutations, suspension, review and audit protection. Browser route smoke and responsive layout. |

## Remaining issues

- Hosted Supabase Data API, Auth, Google, confirmation/recovery email and account-ban behavior require staging credentials and configuration. The test suite substitutes the Auth schema and JavaScript API responses locally.
- The question importer previews field validation and checks duplicates in the file and database. PostgreSQL rechecks duplicates and validates the full transaction on commit. CSV export is scoped to the current filtered page. Coding cases and existing solutions are outside the CSV format.
- Timed mocks score MCQs. Coding and descriptive work remain in the practice workflow. Coding runs through the dedicated gVisor worker once configured and verified.
- Some older dashboard data is passively displayed, including historical topic mastery, upcoming assignments and activity rows. Catalog coverage, imported student data and future analytics definitions remain to be verified. Batch progress recalculates after enrollment and lesson completion; content edits do not proactively backfill every enrollment.
- Large existing batch and practice lists still need pagination and staged load testing. Admin aggregate queries and indexes need query plans from realistic data.

## Stabilization follow-up

- Switched practice review restoration to authenticated batches of up to 50 owned attempts, replacing one HTTP request per review.
- Added the JavaScript editor, bounded coding queue, and gVisor worker. The queue, verdict access, learner ownership, and dashboard credit are covered by PostgreSQL tests. Dedicated runtime acceptance is pending.
- Added a native upgrade fixture and a real backend browser test. The local GoTrue/PostgREST run reached SMTP delivery, confirmation, session refresh, recovery, admin API operations, lesson completion, multiple practice answer types, and assessment scoring. See [the readiness report](PRODUCTION_READINESS.md) for which scenarios passed and what still needs an external project.
