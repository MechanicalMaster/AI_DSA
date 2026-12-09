# Guided funding voice verification

The guided funding questions use the existing browser recording and transcription adapter when `DIY_CONVERSATION` and `DIY_VOICE` are enabled. The borrower can hear the question in English or Hindi, stop playback, record, discard the recording, or type an answer. The transcript and parsed suggestion are shown for review. Saving the draft and confirming the funding declaration remain explicit actions.

The server checks the verified borrower session, application version, current question, and checkpoint before processing audio and again before returning the result. It logs a per-recording permission in the existing consent history, using the current borrower session, and retains neither the raw recording nor the unconfirmed transcript. It retains the existing size, duration and request limits. Standalone numeric lakh and crore amounts are converted with decimal arithmetic. Ambiguous utterances remain available for the borrower to correct by typing.

This increment uses bounded turn recordings. Streaming transcription, broader conversational context, and real participant/device acceptance remain open. Both flags stay off on the demo. Rollback can use the flags or the previous application build. No migration is required.

TypeScript, production build, 67 unit tests, and six focused borrower browser tests passed. The browser suite covered denied microphone permission with typed continuation and a stale question created while a provider response was in flight. An initial browser test found that a legacy review status had changed. The established status prefix was restored, and the focused suite passed on rerun.

A live provider smoke used two synthetic system voices and no borrower data. The Hindi sample transcribed as “तीस लाख रुपये” and normalized to INR 3,000,000. The English sample returned mixed-script “थirty लाख रुपये” and required manual input. Those two requests took about 0.8 and 1.9 seconds respectively. This records provider behavior for synthesized clips only.

The full regression with both guided flags on passed. Evidence is in `.private/release/2026-12-09T04-46-20.361Z/report.json`.
