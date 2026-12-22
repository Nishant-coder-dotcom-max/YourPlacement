# Adult interview pilot

Current as of 22 December. Use [interview checks](AI_INTERVIEW_TEST_REPORT.md) and [pilot requirements](AI_INTERVIEW_SETUP.md). Text fallback guards, coding review prompts and microphone state corrections passed local tests. Native speech adherence and real feedback quality require an authorized unbilled pilot.
1. Added 20261218010000_interview_pilot.sql, server-only Gemini adapter and authenticated Node relay with expiring single-use tickets, quotas and short retention. Disabled by default. No deployment.
2. Dashboard entry, company path selectors, browser worker (PDF/DOCX skill labels only) and consent implemented.
3. Added bounded text conversation and optional browser dictation and synthesis.
4. Added Gemini Live SDK relay, PCM worklet, interruption, mute and push-to-talk. Real provider access pending.
5. Added evidence validation, history, deletion, downloads and admin controls. See AI_INTERVIEW_SETUP.md for prerequisites.

6. Local verification completed with synthetic audio and mocked services. See AI_INTERVIEW_TEST_REPORT.md and AI_INTERVIEW_SETUP.md. The owner reported the preceding stabilization rollout complete. No hosted changes made in this work.

## Resume here
Run the documented staging checks after approval and project-specific Free verification. Keep the pilot disabled until the adult-only access and data restrictions are satisfied. The Node relay requires an existing host. No paid fallback.

Scope still open from the larger brief includes automatic reconnect, full-screen focus and waveform, deeper non-identifying resume intelligence, question-level retrieval beyond mapped topic labels, tailored practice links, analytics trends, per-company rubrics and instructions, and per-student overrides. A disconnected session stops and keeps available transcript history. Company selection and topic labels come from published content. No private question data is transmitted.
