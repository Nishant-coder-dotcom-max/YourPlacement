# Coding Arena test report · 19 December 2026

Windows checks used Node 26.13.1, PGlite and Chrome. Real execution used Ubuntu 24.04.5 LTS on WSL2, Docker 29.1.3, runsc release-20261214.0 and native Linux Node 22.22.0. No hosted operations.

| Check | Observed |
| --- | --- |
| npm run lint | Passed |
| npm run typecheck | Passed, strict TypeScript |
| npm run build | Passed, separate editor and grammar chunks |
| npm test | 14 passed on Windows, 3 Linux-only tests skipped there and run in WSL |
| npm run test:e2e | 1 browser suite passed with intercepted backend requests |
| Linux Arena | 5 passed, 0 failed, 0 skipped in 901.78 seconds |
| Legacy JavaScript sandbox | 2 passed, 0 failed, 0 skipped in 8.58 seconds |
| Runtime versions verified in the sandbox | GCC and G++ 14.2.0, OpenJDK and javac 21.0.12.1, CPython 3.13.5, Node.js 22.22.0 |
| Starter expectations | 88 public and private cases independently checked across 15 problems |
| Production asset spot check | No matches for four distinctive seed titles |

Database coverage includes clean migrations and legacy upgrades, read-only SQL execution, admin-only drafts and publication policy, transactional duplicate rollback, revision edits, archive, delete protection, submission ownership, suspension, private schema denial, draft isolation, one-time progress, run and custom restrictions, lease expiry, stale completion and duplicate request handling. During testing the history language column needed SQL qualification. The corrected query passed.

Browser coverage includes authentication forms, AI interview and mock assessment regressions, Arena offline messaging, company links, lazy editor rendering and viewport checks at 375 and 1440 pixels, duplicate detection and CSV preview. These tests do not verify live OAuth, Gemini, Supabase, deployment role grants, or real worker completion. Full live admin CRUD, draft persistence, role and round mapping, worker restart and load checks remain staging gates.

## Real Linux acceptance

All 75 references passed, 15 each in C, C++, Java, Python and JavaScript. Each language ran all 88 cases for 440 graded reference cases. Progress logging contains language, ordinal, title and status. The separate targeted JavaScript test also passed.

The even-length JavaScript reference originally returned undefined for a fractional array index. A four-element CRLF input without a final newline reproduced the problem inside runsc. Math.floor now selects the lower middle element. The targeted rerun passed this example and all six median seed cases. Input parsing, expected outputs and comparison rules were unchanged. Previously imported copies require separate admin review before revalidation.

Every language passed wrong-answer, intentional hidden failure, custom input, compilation or syntax error, runtime error, timeout, excessive output and memory-pressure checks. The memory test accepts a kernel OOM verdict or an explicit language allocation exception. Hidden failures returned only the public row and aggregate counts. A separate sentinel test confirmed hidden stdout and diagnostics were discarded. This covers the local grader and database fixture, not every deployed network path.

A live Docker and cgroup inspection showed runsc, network none, unprivileged mode, read-only root, all capabilities dropped, no-new-privileges, half a CPU, 512 MiB, zero swap, 64 PIDs, an 8 MiB file limit and 48 MiB tmpfs. The runtime probe checked non-root execution, no Docker socket, no external interfaces and failed root writes. Under process pressure runsc stopped the sandbox before Bash could print a fork error. The revised probe requires an actual kernel denial in that container's pids.events with pids.max set to 64. An arbitrary runtime error cannot pass it.

The legacy startup probe failed when Docker's additional init process could not exec timeout. The legacy path now runs timeout directly as supervisor and retains its 128 MiB, 32 PID and CPU restrictions. Arena retains Docker init. Both legacy tests passed using the same digest-pinned image. No new containers remained after the suite. Two previously exited containers were left untouched.

## Evidence and repeatability

The Linux workspace is `~/placement-arena-test.BwFOIV`. The full run wrote `acceptance-progress.log` and created `.arena-accepted` with mode 0600 after all five Arena checks passed. The legacy suite ran first and its success was required by the shell command chain. The worker's image, registry and acceptance-key comparisons were independently repeated successfully.

- Image `sha256:b05829d2432896a36de9917ce4a992e527ab326a3fe6b9764a60249162b0521e`
- Acceptance key `61d29344118c48ba0088399f621315fee36979791153411aedc970783485a16d`

To repeat on this WSL host with the same verified files and image, run the following in Ubuntu. The first command after image selection runs the targeted regression. A full run replaces the existing receipt.

```bash
set -euo pipefail
cd ~/placement-arena-test.BwFOIV
export PATH="$HOME/.nvm/versions/node/v22.22.0/bin:$PATH"
unset TEST_NATIVE_POSTGRES_URL
export ARENA_IMAGE="$(docker inspect --format '{{.Id}}' placement-arena:local)"
TEST_ARENA=1 node --test --test-name-pattern=JavaScript.lower tests/arena.test.mjs
CODING_IMAGE="placement-arena@$ARENA_IMAGE" TEST_CODING_SANDBOX=1 node --test tests/coding-sandbox.test.mjs
TEST_ARENA=1 node --test --test-reporter=tap tests/arena.test.mjs | tee acceptance-progress.log
```

Keep the receipt local. Repeat [acceptance](CODING_ARENA_DEPLOYMENT.md) on the actual deployment host. No worker connected to a hosted database and execution remains disabled pending staging review.

## Workspace regression · 2026-12-19

- Windows lint, strict TypeScript and production build passed. The Node suite passed 15 tests with 3 Linux-only skips. The local PGlite checks cover migration upgrades, grants, ownership, lease rejection and repeat acceptance with a single credit.
- Chrome exercised published problems, all five language selections, CodeMirror edits, draft upserts and reloads, quota enforcement, history isolation, source review and previous/next navigation. The test database was disposable. Auth and the Supabase HTTP transport used fixtures.
- The student browser run with `TEST_STUDENT_BROWSER=1` passed in 132 seconds. The harness used the receipt-checked WSL Docker/runsc grader for JavaScript public samples, custom input, wrong answer, compiler failure, runtime failure, timeout and accepted submission. The main worker daemon and a hosted connection were outside this run. The separate full-mode attempt completed ten real admin validation jobs before exposing a malformed newline in the custom test source. That fixture was corrected before the successful student run.
- No changes to the sandbox, image, registry, seed data or receipt-bound tests. The previous 75-reference, 440-case acceptance remains the baseline. No receipt was regenerated.
- The worker reports public case wall time including compilation. It has no cancellation operation, separate evaluating stage, peak memory measurement or partial case report on infrastructure exceptions. The UI omits those measurements.
- The final simulated Chrome suite passed in 69 seconds, including 375, 768 and 1440 pixel layout checks, disabled student execution, stale worker heartbeat, queue capacity, validation job denial and the rolling quota.
