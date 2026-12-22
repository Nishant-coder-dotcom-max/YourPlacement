# Interview pilot verification · 2026-12-18

## 22 December · local evidence

Ten interview tests passed, including exact text introduction, synthetic five-minute deadline, memory, seven Mixed focus areas, unsupported coding verdict rejection, static review prompt, evidence filtering and reconnect. Chrome exercised PDF and DOCX processing with fictional data, invalid files, hold-to-talk, microphone loss and track cleanup. The configured preflight passed. The real relay listener used a loopback Auth/database stub for the origin and missing-token checks. No live Gemini conversation or provider entitlement verification. See [engineering report](ENGINEERING_REPORT.md).

Local only. No hosted SQL, real Gemini session, production deploy or paid service.

| Check | Result |
|---|---|
| npm run lint, npm run typecheck, npm run build | Passed |
| npm test | 10 passed, one Linux gVisor acceptance test skipped. Coding execution remains disabled. |
| npm run test:e2e | Passed in Chrome against a dedicated Vite test build. Mocked Auth, Supabase, relay and synthetic microphone. |
| PGlite | Clean migrations and legacy upgrade, role isolation, student reservation denial, owner history deletion, cross-user denial, capacity and quota after deletion passed. |
| Interview unit tests | Consent, contact filtering, prior-turn input, quote validation, quota lockout, bidirectional PCM framing, interruption, close, transcript and installed SDK request serialization passed with fixtures. |
| Browser pilot | Protected route, denied microphone, synthetic audio through worklet, mute, track release, resume-free voice, DOCX keyword extraction excluding email, mobile width, text messages, incomplete session. Authentication and mock assessment regressions passed in the same scenario. |

Initial checks caught a PDF type mismatch, worker format warning, rapid first reply rejection and selector encoding issue. Corrected and reran. Disk exhaustion and allocation failures interrupted early browser runs. Used temporary directories on D and an isolated production-format fixture to avoid live dependency optimization. C had no free space at the last check. No user files were removed.

## Required staging acceptance

1. Follow AI_INTERVIEW_SETUP.md. Use two approved adult fixture accounts and a separate administrator. Verify role, round and topic context, deletion, suspended account denial, settings audits, capacity and daily counts through real PostgREST and the relay.
2. Verify local PDF and DOCX extraction with synthetic files, invalid or oversize inputs and browser network inspection. Confirm no raw file upload. Test browser speech permission, unsupported browsers and optional resume removal.
3. Test a real unbilled model session. Confirm the SDK model responses and quotas, voice setup, actual audible response, both transcript directions, barge-in, pause, hold-to-talk, multilingual behavior, expiration and permission revocation. Test loss of network and verify saved history. There is no transparent session resumption.
4. Complete two substantive answers in each mode. Verify adaptive relevance, literal evidence, score calculation, downloadable report, transcript restoration, retention and provider failure behavior. Never deliberately exhaust the shared provider quota. Use simulated failures.
5. Review provider terms, privacy safeguards and deployment limits before any release. Live audio quality, provider access, actual evaluation quality, staging database integration and billing status remain unverified.
