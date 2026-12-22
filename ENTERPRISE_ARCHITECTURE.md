# yourrPlacement pilot architecture

## Current enrollment boundary

The [plan-first upgrade](PLAN_ROLLOUT.md) adds version 20261220070000 on top of the six enterprise migrations. Free Launch controls quotes. A current, explicitly issued membership controls starts. The [membership guide](MEMBERSHIP_ARCHITECTURE.md) documents the matrix, quotas and preserved history. The following audit describes the earlier pilot baseline.

## Phase 1 audit and implementation plan

The checkout already contains uncommitted React, admin, company, Arena and interview work. Treat it as the baseline. The 19 December workspace dispatcher is the last local migration. Historical hosted notes disagree on applied versions. Inspect the target ledger separately before upgrading. No hosted DDL or paid services are authorized here.

1. Keep Supabase Auth, active account checks, admin roles, legacy progress and published practice RPC shapes. Extend batch-topic links and render structured prompts as text and SVG.
2. Build a separate authenticated Studio route with private snapshots, server time, persistent results and short-lived local audio. Keep Gemini out of Studio.
3. Centralize feature decisions in PostgreSQL, then enforce them at student RPCs and RLS boundaries. Keep interview consent, service limits, Arena leases and sandbox receipts independent.
4. Reuse admin resources and student navigation. Version package terms and isolate test settlement from access to real money.
5. Exercise disposable databases, browser fixtures, Linux grading where available and document remaining deployment gates.

Primary risks include legacy data changes during backfill, overbroad default public schema privileges, stale browser state, disclosing private keys through snapshots, audio retention and accidental payment activation. Stage the database before the SPA. See LAUNCH_READINESS.md for release evidence.

## Implemented boundaries

The original catalogue keeps its batch and topic primary keys. Categories belong to the batch-topic association so a shared topic can be organised differently by batch. Existing title matches are reused within their batch. New topics are appended. The legacy coding batch is objective preparation. Its old attempts stay in PostgreSQL. Keep compiler tasks in Arena. The landing page, branding, grading binaries, worker scripts, interview transport and dependency lock were left untouched in this pass.

The existing question writer accepts plain instructions or a `studio:` prefix followed by a JSON object. Supported fields include passage, code, figures (array of symbols), bars (pairs of label and positive count), table (rows with headers first), line (daily numbers), pie (shaded percentage) and diagram (triangle). The UI renders React text, tables and SVG without importing author HTML. Passage prompts can be reused in practice. The dedicated Studio supports normalised shared materials, private audio and grouped comprehension. Syntax colouring is a small keyword highlighter. The standalone compiler still loads CodeMirror on demand.

Studio and membership operations go through authenticated Supabase RPCs. Admin writes use existing role checks, RLS and audit triggers. Tables with keys and snapshots stay inaccessible to students. Private functions wrap existing scoring and enrollment logic. Preserve the public Arena API identity during updates. Future changes to the dispatcher must review the private pilot copy and the original arena schema. Do not expose pilot or arena through PostgREST.

See [Studio](COMMUNICATION_STUDIO_SETUP.md), [membership](MEMBERSHIP_ARCHITECTURE.md), [payments](PAYMENT_SETUP.md), [Arena](CODING_ARENA_ARCHITECTURE.md) and [the interview pilot](AI_INTERVIEW_SETUP.md).

## Files changed in this pass

This list excludes unrelated modifications already present at the start and ignored build artifacts. Include the original untracked dependencies when assembling a reviewed release from this checkout.

```text
package.json
src/App.tsx
src/index.css
src/components/layout/StudentNav.tsx
src/features/auth/destination.ts
src/features/Prompt.tsx
src/features/admin/AdminApp.tsx
src/features/admin/Records.tsx
src/features/admin/resources.ts
src/features/admin/StudioImport.tsx
src/features/admin/management.ts
src/features/arena/api.ts
src/features/arena/Arena.tsx
src/features/interviews/Interviews.tsx
src/features/membership/AccessNotice.tsx
src/features/membership/Payments.tsx
src/features/membership/Plans.tsx
src/features/studio/Audio.tsx
src/features/studio/feedback.ts
src/features/studio/Studio.tsx
src/pages/AssessmentsPage.tsx
src/pages/BatchDetailPage.tsx
src/pages/CompaniesPage.tsx
src/pages/TopicPage.tsx
supabase/migrations/20261220010000_curriculum.sql
supabase/migrations/20261220020000_studio.sql
supabase/migrations/20261220030000_access.sql
supabase/migrations/20261220040000_integrations.sql
supabase/migrations/20261220050000_management.sql
supabase/migrations/20261220060000_payments.sql
supabase/verification/pilot_preflight.sql
supabase/verification/pilot_verify.sql
tests/pilot-browser.test.mjs
tests/pilot-native.mjs
tests/pilot-native.sh
tests/pilot.test.mjs
tests/unit.test.mjs
workers/payments/provider.mjs
ENTERPRISE_ARCHITECTURE.md
COMMUNICATION_STUDIO_SETUP.md
MEMBERSHIP_ARCHITECTURE.md
PAYMENT_SETUP.md
LAUNCH_READINESS.md
PROJECT_STATUS.md
```
