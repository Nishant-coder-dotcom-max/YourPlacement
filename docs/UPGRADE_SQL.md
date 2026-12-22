# YourPlacement SQL Editor runbook · 22 December 2026

**Two pending SQL migrations.** The owner supplied both read-only result rows. No hosted DDL, writes, resets, passwords, receipts or ledger edits were performed here. Keep live rollout on hold until a restored staging copy passes and the owner authorizes the target. The frontend expects the new role columns, simulation RPC and grading phase support.

## What the inventory established

The standard migration table was absent (`recorded_versions = null`). Manual SQL deployment is consistent with the result. No individual version has a verified ledger entry. A missing ledger does not mean an empty database. The first 26 markers were true, including the legacy practice function now in pilot. The baseline public enrollment and Arena dispatcher body fingerprints matched local CRLF text and the legacy validation fingerprint matched. These are drift checks only. Presence cannot prove every old policy or function is byte-identical.

No evidence of partial installation of the two pending changes. Both new tables, eight columns and five functions were absent. Baseline signatures after removing CR matched the native fixture. Both private schemas denied authenticated usage. Both judge roles had all five elevation flags false. The runner boundary check passed. No active duplicate plans or pending jobs at measurement time. Do not replay old files, manually fabricate ledger rows or use an unbaselined CLI push. Record SQL Editor applications and exact file hashes in the operator change log. Reconcile a future CLI baseline separately against a schema diff and restore test.

## Before executing any DDL

1. Confirm project identity, maintenance window, unexposed pilot and arena schemas and current server credentials. Drain attempts and jobs. Pause admissions, billing integrations, relay cleanup and changes to problem revisions. Save a consistent database backup including data, schema, grants and role memberships, plus separate storage/object backups and Auth configuration. Test restoration to an isolated staging project. Disable outbound mail and external services there.
2. In **SQL Editor** open and execute the full [upgrade_inventory.sql](../supabase/verification/upgrade_inventory.sql) then [upgrade_preflight.sql](../supabase/verification/upgrade_preflight.sql). Both are SELECT-only. Compare to the owner baseline below. Inspect [arena_verify.sql](../supabase/verification/arena_verify.sql) and verify the approved runner memberships separately on staging. Do not share private rows, keys, code or hidden tests.
3. Expect 16 companies, 9 roles, 27 stages, 0 existing YourPlacement practice paths, 4 profiles, 8 enrollments, 2 memberships, 146 questions, 20 practice attempts, 2 assessment results and 3 coding submissions on the unchanged copy. The approved titles Lower dispatch median, Reserve battery, Balanced cargo and Distinct window were each published with 1 public and 5 hidden cases. Confirm that grading and reference review on the intended image still pass. Any missing prerequisite, changed signature, duplicate, ambiguous partial deployment or nonzero job count requires investigation before proceeding.
4. Baseline terms signature `99609b245f5b43a798e5e06c798ee54c`, Arena signature `334a33a201ed4a4320e9a654f39e2b3d`. The changed historical assessment builder in Git added input kind and corrected import privileges and variable names. Do not replay it. Smoke-test import, admin authorization and assessed question formats on the restored project before relying on the legacy RPCs. If they diverge prepare a targeted forward patch.

## Exact pending order on the verified copy

Run each entire file separately. Stop on an error. Each migration has its own transaction.

1. [20261221010000_simulations.sql](../supabase/migrations/20261221010000_simulations.sql) depends on the company and question schema, admin roles, Arena private dispatcher, judge role, curriculum, pilot quota helpers and plan enrollment. Adds role evidence and stage mapping fields, RLS-protected private templates and attempts, admin validation/reporting and the authenticated simulation RPC. Adds a lease-checked judge-only phase RPC and replaces the public Arena wrapper while retaining plan admission. Creates **published practice paths** for eligible companies at application time. Review existing name collisions, practice labeling and topic links first. This unapplied file includes the 22 December seed and validation corrections.
2. [20261222010000_enrollment_clock.sql](../supabase/migrations/20261222010000_enrollment_clock.sql) depends on 20261220070000 and its existing per-student lock. Changes the private active-term lookup to wall time so an earlier transaction waiting for a lock sees a newly committed pass. Preserves the signature, prices, memberships and enrollment history. No student execute grant. No cleanup of old duplicates.

## Verification and recovery

- Execute [upgrade_postflight.sql](../supabase/verification/upgrade_postflight.sql), [simulations_verify.sql](../supabase/verification/simulations_verify.sql), then repeat [upgrade_preflight.sql](../supabase/verification/upgrade_preflight.sql) and [upgrade_inventory.sql](../supabase/verification/upgrade_inventory.sql). The simulations check only inspects privileges and validates data. It must complete without an exception.
- On this unchanged catalogue expect 17 published templates, 16 covered companies, zero missing companies, unresolved bindings and new sittings, two private RLS tables, and all three postflight booleans true. Expect 16 new practice roles and 76 new stages (25 and 103 overall), 5 simulation functions, 8 new columns, all markers true and the preservation counters unchanged. New terms signature `6f1c1906df1bd86ca44db0d6d36aaff1`, Arena `7cc4629eedb909ca964b103f5e31c2e6`. The ledger can remain absent. Compare row-level backups privately as well as counts. Check 31 linked topic stages and 3 group placeholders against actual staging content.
- Test the Data API using two synthetic students and an admin. Check direct denied reads, revocation, signup, Google, checkout disabled, an enrollment race, grading and reconnect, plus the administrator review workflow. Validate PostgREST reload and origin and WebSocket forwarding. Then deploy the accepted worker, relay and client in this order only after approval. Repeat checks in the approved target window.
- A failed transaction rolls back. If still open issue `ROLLBACK` before reviewing the error. Re-inventory before any retry, particularly if only step 1 committed. After commit stop new admissions, let accepted jobs settle, revert to compatible clients and prepare a tested forward correction. Keep the corrected membership clock. Preserve snapshots, grants, responses, problem IDs and new history. Archive affected versions after draining. Never drop schemas or overwrite user data to revert the UI. Restore to a separate instance for reconciliation if needed.

## Complete local file sequence

This is a dependency inventory, **not a replay list**. The legacy chain supplies auth, learning, content, role, review and company dependencies. The interview pilot and Arena chain precede curriculum, Studio, access, integrations, management, test payments and plan enrollment. Superseded functions may have moved schemas. No CSV or seed file belongs in SQL Editor.

|Order|File|Decision|
|---|---|---|
|1|[20261115110000_create_profiles.sql](../supabase/migrations/20261115110000_create_profiles.sql)|Baseline marker present|
|2|[20261115120000_create_student_dashboard.sql](../supabase/migrations/20261115120000_create_student_dashboard.sql)|Baseline marker present|
|3|[20261115130000_create_batch_management.sql](../supabase/migrations/20261115130000_create_batch_management.sql)|Baseline marker present|
|4|[20261115140000_create_secure_question_practice.sql](../supabase/migrations/20261115140000_create_secure_question_practice.sql)|Baseline marker present|
|5|[20261115160000_restore_practice_attempts.sql](../supabase/migrations/20261115160000_restore_practice_attempts.sql)|Baseline marker present|
|6|[20261115170000_restore_non_coding_practice_attempts.sql](../supabase/migrations/20261115170000_restore_non_coding_practice_attempts.sql)|Baseline marker present|
|7|[20261115180000_admin_and_data_integrity.sql](../supabase/migrations/20261115180000_admin_and_data_integrity.sql)|Baseline marker present|
|8|[20261115190000_mock_assessments.sql](../supabase/migrations/20261115190000_mock_assessments.sql)|Baseline marker present|
|9|[20261115200000_practice_active_account.sql](../supabase/migrations/20261115200000_practice_active_account.sql)|Baseline marker present|
|10|[20261115210000_profile_and_progress.sql](../supabase/migrations/20261115210000_profile_and_progress.sql)|Baseline marker present|
|11|[20261115220000_coding_worker.sql](../supabase/migrations/20261115220000_coding_worker.sql)|Baseline marker present|
|12|[20261115230000_batch_practice_reviews.sql](../supabase/migrations/20261115230000_batch_practice_reviews.sql)|Baseline marker present|
|13|[20261115240000_assessment_builder.sql](../supabase/migrations/20261115240000_assessment_builder.sql)|Baseline marker present|
|14|[20261115250000_company_preparation.sql](../supabase/migrations/20261115250000_company_preparation.sql)|Baseline marker present|
|15|[20261218010000_interview_pilot.sql](../supabase/migrations/20261218010000_interview_pilot.sql)|Baseline marker present|
|16|[20261219010000_arena.sql](../supabase/migrations/20261219010000_arena.sql)|Baseline marker present|
|17|[20261219020000_arena_reference_validation.sql](../supabase/migrations/20261219020000_arena_reference_validation.sql)|Baseline marker present|
|18|[20261219030000_arena_settings_where.sql](../supabase/migrations/20261219030000_arena_settings_where.sql)|Baseline marker present|
|19|[20261219040000_arena_workspace.sql](../supabase/migrations/20261219040000_arena_workspace.sql)|Baseline marker present|
|20|[20261220010000_curriculum.sql](../supabase/migrations/20261220010000_curriculum.sql)|Baseline marker present|
|21|[20261220020000_studio.sql](../supabase/migrations/20261220020000_studio.sql)|Baseline marker present|
|22|[20261220030000_access.sql](../supabase/migrations/20261220030000_access.sql)|Baseline marker present|
|23|[20261220040000_integrations.sql](../supabase/migrations/20261220040000_integrations.sql)|Baseline marker present|
|24|[20261220050000_management.sql](../supabase/migrations/20261220050000_management.sql)|Baseline marker present|
|25|[20261220060000_payments.sql](../supabase/migrations/20261220060000_payments.sql)|Baseline marker present|
|26|[20261220070000_plan_enrollment.sql](../supabase/migrations/20261220070000_plan_enrollment.sql)|Baseline marker present|
|27|[20261221010000_simulations.sql](../supabase/migrations/20261221010000_simulations.sql)|Pending, apply first|
|28|[20261222010000_enrollment_clock.sql](../supabase/migrations/20261222010000_enrollment_clock.sql)|Pending, apply second|
