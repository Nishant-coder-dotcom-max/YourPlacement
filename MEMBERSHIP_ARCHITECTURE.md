# Plan enrollment and My Learning

## Student journey

1. A visitor can browse Home. Email registration or Google sign-in creates an account. The profile trigger never grants a membership. The dashboard, profile, plan comparison and saved history are available to signed-in students before enrollment and after expiry.
2. A student without a current pass gets a dismissible invitation. The browser remembers dismissal across navigation and token rotation. A full homepage reload shows the invitation again after the server confirms that the account is an unenrolled student. Admin accounts are excluded everywhere. The fallback is the last sign-in time. Private browsing or clearing site storage may remove that preference. The dialog uses native modal focus, Escape and an explicit close action. Admin and recovery routes are excluded.
3. Batches opens Explore Plans for an unenrolled student and My Learning for a member. /plans opens the comparison, /my-batches is a compatible alias and /membership links history and purchases. Protected shortcuts show a contextual invitation. The app accepts only internal student destinations and checks the current entitlement again after enrollment. A restricted destination falls back to My Learning.
4. Choosing a zero-price plan creates a versioned pass. Opening an eligible published batch creates its original progress row once. The dashboard counts saved batches only when the server reports an active pass and an available module. Batch assignments alone cannot authorize practice. Historical rows and scores remain in place. A batch-specific mock retains its batch prerequisite. Open the relevant batch first.
5. My Learning shows questions, completed sessions, solved problems, graded attempts and lesson progress where recorded. Limits come from the database. Service availability can change before a start. Arena checks the worker and queue at execution. The interview relay checks approval and actual provider availability before issuing a ticket.
6. Expiry removes only that pass. A student who enrolled in Starter keeps it. Other students may explicitly renew or select another plan. No automated conversion, payment or recurring renewal occurs. Started mocks retain their original snapshot and deadline. Completed Studio reports and interview history follow the existing retention settings.

## Default access matrix

| Access | Free Starter | Placement Essentials | Coding Pro | Placement Elite |
| --- | --- | --- | --- | --- |
| Free Launch price | ₹0 | ₹0 | ₹0 | ₹0 |
| Planned regular price | ₹0 permanently | ₹149 per 30 days | ₹199 per 30 days | ₹299 per 30 days |
| Initial launch validity | Permanent | 30 days | 30 days | 30 days |
| Aptitude | Up to 5 per topic | Full | Starter | Full |
| Programming Logic | Up to 5 per topic | Full | Starter | Full |
| Technical Fundamentals | Up to 5 per topic | Full | Starter | Full |
| Communication Studio | 2 drills per UTC day | Drills and simulations | Starter | Drills and simulations |
| Coding Arena | Up to 5 published Easy problems | Starter | Full, all verified languages | Full, all verified languages |
| AI Mock Interview | 1 trial per UTC week, 5 minutes | Starter | Starter | Premium, including voice, text and resume context when available |
| Company preparation | Selected companies | Full | Starter plus Arena-linked companies | Full |
| Mock assessments | Selected mocks | Full | Starter plus coding batch mocks | Full |
| Analytics | Basic progress | Basic progress | Basic plus submissions by language | Coding and graded practice by track |

Full access still requires publication, applicable batch membership, service availability, provider approval, consent and infrastructure quotas. The sample counts are ceilings. An empty catalogue remains empty. The legacy coding slug maps to Programming Logic. Other custom batches default to Technical Fundamentals.

## Administrator guide

Use /admin/membership with an active admin account.

- **Access mode** controls Free Launch, Freemium or maintenance. Free Launch uses the launch price. Freemium uses the regular price. Any nonzero amount blocks self-enrollment while checkout is disabled. Maintenance pauses enrollment and new activity. It keeps the plan and history screens available.
- **Packages** lists counts for issued, active, upgraded and expired passes. The matrix edits one versioned column at a time. Select disabled, limited or full and expand Usage limits to set hour, day, week, month, all-time attempts or interview minutes. Save that plan. Blank values inherit defaults, zero attempts blocks starts, and supported durations are 5, 10, 15, 20, 30, 45 or 60 minutes. The lower platform or voice limit still wins. Refresh the matrix after editing package metadata. For a new package, configure the matrix before publishing it.
- **Package details** control the title, description, display order, recommendation, publication, enrollment, upgrades, manual renewal, prices in whole paise and separate launch and regular validity. Codes stay fixed. Starter stays published, renewable, open and zero-priced. Its expiry is PostgreSQL infinity. Price edits are linked to the old and new revision in the audit log.
- **Features and limits** controls live maintenance and limited defaults. The sample count is per topic for core practice, a catalogue count for companies, mocks and Arena, daily starts for Studio and weekly starts for interviews. Set trial minutes on the interview row. Plan overrides apply before the independent service ceilings.
- **Selected samples** lets an administrator search published content by text or UUID. Adding the first record replaces automatic selection for that feature across limited plans. Remove the last record to restore automatic selection. Automatic questions use creation time and ID. Arena uses published Easy problems. Companies and mocks default to one published record each, ordered by ID. Coding coverage also includes explicit Arena company links and mocks attached to the coding batch. Review these mappings on staging.
- **Student memberships & complimentary grants** lists passes by student and package with their source, expiry and revocation. Add a record with the student UUID and a published plan to grant a complimentary pass. Adjust finite expiry or revoke a pass. Revocation ends that grant. Close enrollment or disable renewals if further self-enrollment should be unavailable. Freemium coupons retain the existing limited-use redemption flow.

## Server contract

The original pilot treated Free Launch as universal authorization. Its question sampler and trial counter could also admit a student without a membership. The upgrade separates the quote from authorization. It restricts new batch rows, reads, answer submission, mock starts, Studio, the legacy queue, Arena and interview reservations at the database boundary. Private schemas must stay out of the Data API.

- **my_membership** returns published quotes, immutable pass history, effective levels, progress and quota data scoped to the caller. **enroll_plan** accepts only a plan ID and expected revision. It derives the student from auth.uid(), locks that student, checks the current package and mode, and writes only a membership. Stale revisions fail. Positive prices return payment_required. The private, opt-in payment test provider still requires verified settlement. See [payment safeguards](PAYMENT_SETUP.md).
- The existing package snapshot trigger preserves issued terms. Older passes retain their full-feature list and inherit limited defaults elsewhere. Full outranks limited, which outranks disabled. At equal levels the most permissive quota wins. Global defaults, curation and pauses are live. Enrollment checks reject duplicates, fully covered plans and disallowed upgrades or renewals. A complimentary grant may override enrollment rules.
- **pilot.activity** stores student, feature and admission time. Practice counts submitted answers, company practice additionally counts company-linked questions, Studio and interviews count starts, mocks count new snapshots and Arena counts inserted execution jobs. Replays of the same job or mock do not spend another admission. Failed transactions roll back usage. Deleting a report does not restore quota. UTC weeks start Monday. All-time usage begins at this migration. Retain these receipts while using lifetime caps and review storage growth before expansion.
- Denials include enrollment_required, membership_expired, package_restricted, quota_exhausted, duration_restricted and service_unavailable. A filtered catalogue may be empty. **has_access** without a resource denotes full content access. Limited access is checked per resource or through the admission counter. The service-only interview check runs before ticket issuance and the database trigger rechecks admission at reservation.
- Membership history and saved practice records remain scoped to the student. Existing admin operations and audit triggers remain separate. No public API accepts a positive payment assertion or arbitrary self-grant.

See [the rollout, checks and changed files](PLAN_ROLLOUT.md) before deploying.

## Integrated mock admission · 21 December 2026

The new public.simulation RPC uses the existing active-account check, company access, full mock access and full access to each configured module. It charges one mock start and one use per distinct non-Arena section feature at admission. Arena consumes its existing allowance per executed job. Duplicate starts reuse the same sitting. Interview setup links reserve nothing. Existing sampled mocks remain under the original RPC. No prices or plan flags change. Review these integrated rules and intended plan availability on staging before launch.
