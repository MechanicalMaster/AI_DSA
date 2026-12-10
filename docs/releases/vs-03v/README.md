# VS-03V · Natural borrower voice

## Audit

The borrower portal's earlier voice control uses MediaRecorder to upload a completed turn to OpenAI's transcription endpoint. The browser reads questions using speech synthesis. Guided funding accepts one typed or transcribed answer per checkpoint and stores it in the case workflow history. Declaring a funding request still requires a saved business profile and borrower attestation.

The staff lead demo already has a WebRTC call adapter and a trusted WebSocket control channel. Its existing prompt, controller and consent remain specific to lead qualification. Borrower Realtime uses the same provider connection primitive and separate case-scoped tool handling. It reads the existing readiness ledger and writes to the existing funding checkpoint.

We chose the OpenAI Realtime WebRTC unified interface because it fits the current provider configuration, supports automatic turn detection and interruption, and lets CreditOS keep provider credentials and tool execution on the server. GPT-Live also supports WebRTC, interruptions, captions, and server tools. Its `/v1/live/sessions` endpoint and Responses delegation model use different tool and control events. Reusing the existing Realtime adapter lets CreditOS keep its borrower workflow contracts and validate transport behavior independently. [WebRTC and GPT-Live protocols](https://developers.openai.com/api/docs/guides/voice-webrtc?voice-api=realtime) · [Server-side controls](https://developers.openai.com/api/docs/guides/voice-server-controls)

## Rollout contract

The feature uses `BORROWER_REALTIME_VOICE` alongside the existing UX-02, DIY, and Release 02A flags. This layer uses the existing application, verified borrower session, release consent history, and versioned funding checkpoint. It adds no database migration. The current single Next.js process keeps active media control in memory. An interrupted server session can be replaced from the same persisted application. Audio and conversational captions are not stored by CreditOS. Provider processing is disclosed before capture.

## Verification

- The production build, existing 73 browser regressions, three UX-02 browser checks, and three VS-03V browser checks passed in isolated replay, alongside 79 unit tests. The new checks exercise the consent and case boundary, persisted batch drafts, permission denial, UI state transitions, dynamic cards, and capture control.
- Separately, isolated desktop Chrome connected to the live OpenAI Realtime service using synthetic microphone audio. The provider detected turn completion and interruptions, returned audio and captions, and called CreditOS tools from the established session. Its first English funding turn drafted inventory, ₹30 lakh and no cash-credit facility. The same conversation understood a Hindi follow-up, switched to a text request, opened the document card, and returned to voice. A Hinglish correction changed the persisted draft to ₹40 lakh without finalizing it.
- A five-minute session with a consenting human test borrower and physical Android Chrome and iOS Safari checks remain pending. In the recorded synthetic run, one response started 1,726 ms after the reported end of speech. The browser received the interruption and buffer-clear events within the same millisecond. These are application event timings. Device and acoustic latency require physical testing.

## Public rollout

On 10 December 2026, the owner authorized enabling VS-03V on the public demo while physical-device acceptance was pending. The web service now runs build commit `17ebef1`. The public voice asset matched the deployed build, and the Realtime endpoint rejected unauthenticated access. The existing case and borrower sessions were preserved. This release applied no migrations. The worker continued running during the web restart.
