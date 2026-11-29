## Stable 0.2.4 release preparation — 2026-11-29

- Package and lockfile metadata are synchronized to 0.2.4 for the stable release candidate.
- Latest source/log-cleanup commit 2db81d57b5b0d103815580604416bf972a22856f passed GitHub Actions run [46263716024](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46263716024) on Node.js 20 and 22. Both jobs passed dependency/security audit, build/full tests, TypeScript, lint, and package dry-run.
- The logger suppresses only the successful E2EE_TRANSPORT_DECODED, FCA_INBOX_CALLBACK_INVOKED, and E2EE_MESSAGE_EMITTED stages. Warnings, errors, and other diagnostics remain visible.
- Live incoming E2EE Inbox DM success was confirmed in Railway logs: `NOISE_MESSAGE_RECEIVED` → `E2EE_DECRYPT_SUCCEEDED` → `E2EE_TRANSPORT_DECODED` → `FCA_INBOX_CALLBACK_INVOKED` → `E2EE_MESSAGE_EMITTED`. This verifies live inbound decrypt and FCA event delivery; it must not be described as wholly unverified.
- Outgoing encrypted reply was a separate failing path in the captured run. The optional One-Time PreKey parser fix has regression-test and CI coverage, but live outgoing reply acceptance after that fix remains unverified. CI alone does not establish that separate live behavior.
- DM typing-indicator behavior is deferred and remains a separate known issue.
- No Railway deployment, npm publication, identity/store reset, or credential operation is included in this preparation.

## Beta.11 candidate — optional One-Time PreKey node fix (2026-11-29)

- Live response shape lacked the entire `key` container while including `user` and signed-prekey metadata. Parser previously rejected that response prematurely.
- `fetchPreKeyBundle()` now accepts missing optional One-Time PreKey container; required registration, identity and signed-prekey validation remains in place.
- Regression fixture covers no one-time key container; CI passed for commit `ecc9568aa38c8a565cc9a1d514914855a901676a` run [46261091631](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46261091631).
- Live incoming E2EE Inbox DM was already confirmed in Railway logs (decrypt succeeded and the FCA Inbox callback/event emission completed). The outgoing encrypted reply remained unverified at this beta.11 candidate stage until a post-fix live Messenger acceptance test.

## Beta.11 diagnostic candidate — Messenger PreKey IQ response visibility (2026-11-29)

- Added privacy-safe diagnostics for missing required `user` or `key` nodes in Messenger PreKey IQ responses.
- Diagnostics report the missing node and sanitized response node-tag shape only; cryptographic key material, signatures, ciphertext, and binary payload contents are not logged.
- Added regression tests for missing-`user` and missing-`key` response shapes. Existing optional one-time PreKey behavior and session/message logic are unchanged.
- Diagnostic implementation and regression-test commits `fbc26b92a2af2ae73f71b58166db509723e5ec50` and `e911165c148523760298a117db047370137bc559` passed CI run [46258652712](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46258652712). The beta.11 metadata commit requires its own CI validation.
- This is an observability candidate, not a confirmed fix for live Messenger outgoing E2EE replies. Publication, Railway deployment, and live response capture remain pending.

---

## Beta.9 candidate — libsignal direct-message processing fix (2026-11-29)

- Corrected the libsignal v0.70.0 argument order for `processPreKeyBundle`, `signalEncrypt`, `signalDecrypt`, and `signalDecryptPreKey`. The extra local `ProtocolAddress` had shifted the store arguments and caused the native `getSession` callback error `failed to downcast any to function`.
- Corrected `IdentityKeyStoreAdapter.saveIdentity` to return the boolean expected by libsignal; made `getExistingSessions` tolerate absent session records.
- Added a real two-runtime libsignal round-trip covering PreKey session establishment, encrypted DM delivery/decryption, encrypted reply, and reply decryption.
- Source commit `a67dae5cbb8e750ed820b55b5efb476fff0dbcab` passed Node.js 20/22 CI run [46252373409](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46252373409). The preceding beta.8 documentation baseline passed Node.js 20/22 CI run [46252463576](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46252463576); that run does not include the beta.9 metadata changes. CI for the final beta.9 metadata commit is still pending/unverified.
- Beta.9 is a release candidate only. It has not been published or deployed. Railway live Inbox acceptance is still required to prove real Messenger inbound DM and encrypted reply behavior.

## Source fix — libsignal 0.70 direct-message API argument alignment (2026-11-29)

- Railway deployment `1b4441e7-6388-41f7-8172-4cafd14e2f5f` logs showed `NOISE_MESSAGE_RECEIVED` then `getSession` callback failure `failed to downcast any to function`.
- Confirmed root cause: FCA passed an extra local `ProtocolAddress` to upstream libsignal v0.70.0 functions `processPreKeyBundle`, `signalEncrypt`, `signalDecrypt`, and `signalDecryptPreKey`. Their documented signatures do not accept that argument. The extra value shifted the store arguments, causing the native bridge to invoke the wrong object as SessionStore.
- Corrected argument order in `src/domains/e2ee/direct-messages.ts`; fixed `getExistingSessions` to return only records that exist.
- Corrected `IdentityKeyStoreAdapter.saveIdentity` to return the boolean required by libsignal v0.70.0 instead of referencing a nonexistent `IdentityChange` enum.
- Added a real two-runtime libsignal integration test covering PreKey establishment, encrypted first message, inbound decryption, encrypted reply, and reply decryption.
- CI passed on Node 20 and Node 22 for commit `a67dae5cbb8e750ed820b55b5efb476fff0dbcab`, including full tests, TypeScript, lint, and package dry run ([run 46252373409](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46252373409)). Publication, Railway redeployment, and live Messenger acceptance remain pending; this is not yet a verified production fix.

## Beta.8 diagnostic candidate — 2026-11-29

- Added sanitized `E2EE_NODE_PROCESSING_FAILED` exception-name/message visibility with numeric-ID and base64-like payload redaction.
- Diagnostic coverage is included in the current branch; this helps identify the exact failing processing stage but does not prove the DM protocol path is fixed.
- Beta.8 metadata is prepared; fresh CI, package dry-run, npm publication, Railway deployment, and live DM acceptance are all pending.

# OmegA-FCA E2EE — Current Status

## Source audit — Direct DM startup blockers (2026-11-29)

A source-level audit of the FCA fix branch identified two independent group-API coupling defects that can prevent the Messenger Direct DM path from starting. This is a code diagnosis, not a current Railway log observation: Railway viewer access is unavailable, so the deployed package and live failure stage remain unverified.

1. **Prekey publisher evaluates the lazy group getter.** `publishFacebookPreKeys` builds its upload runtime with object spread (`{ ...runtime, preKeys: pendingPreKeys }`). The runtime exposes `groups` as a lazy getter; spreading the runtime evaluates it. The prekey IQ builder needs only registration ID, identity key, signed prekey, pending prekeys, and no group sender-key implementation. Change to an explicit projection and add a regression fixture whose `groups` getter throws.
2. **Messenger service eagerly constructs group engines.** `MessengerE2EEService` constructor accesses `runtime.groups` to create Sender-Key and group-media engines before Direct DM can start. The installed `@signalapp/libsignal-client@0.70.0` does not export the legacy `GroupSessionBuilder` and `SenderKeyName` APIs expected by the current group adapter. Make group facilities lazy/optional; Direct DM startup and direct send/receive must not touch the group getter. Existing persisted group snapshots must not make startup fail. Group-only operations should return a clear unsupported-capability error when no compatible adapter is available.

### Implementation status — source CI reported passing; release candidate validation pending

- [x] Prekey upload uses an explicit projection and no longer evaluates the lazy `groups` getter.
- [x] Messenger group Sender-Key/group-media engines initialize only on group use.
- [x] Group membership snapshot refresh is deferred until the first group operation, so Direct DM startup does not inspect stored group state.
- [x] Unsupported group distribution metadata does not discard a valid direct application payload.
- [x] Regression tests cover prekey upload with a throwing group getter, direct send/receive with unavailable group APIs and stored group snapshots, and startup with the installed libsignal package.
- [x] Maintainer confirmed CI passed for source commit `43d8ee0712b8f07fc8f22fd1ce1f749108b5c034`; the CI run record was not independently visible through the connector.
- [ ] Beta.7 version/lockfile metadata candidate must pass its own CI and package dry-run before publishing.
- [ ] Live Messenger acceptance remains pending; Railway viewer permission must be restored before deployment/runtime inspection.

**Safety boundary:** FCA branch only. No GoatBot source/config change, no Railway deploy/restart, no npm publish, no identity/store reset, and no credential operation is included in this fix task. Live acceptance remains blocked until Railway access is restored and a real Messenger DM produces exactly one encrypted reply.


**Current Inbox runtime:** NOT VERIFIED after Beta.6 publication; live status unknown because Railway viewer permission is unavailable  
**Latest published package:** `@nirzon-islam/omega-fca@0.2.4-beta.6` (npm beta dist-tag; Beta.7 candidate is not published; current Railway install not verified)  
**Current investigation:** [E2EE-DM-INBOX-CURRENT-STATUS.md](E2EE-DM-INBOX-CURRENT-STATUS.md)  
**Implementation history and offline-scope evidence:** [E2EE-ROADMAP.md](E2EE-ROADMAP.md)

## Latest operational state (2026-11-29)

- `@nirzon-islam/omega-fca@0.2.4-beta.6` published successfully to npm `beta` in GitHub Actions run [46237125962](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46237125962).
- The publish job passed lint, typecheck, build, full tests, package verification, and npm publication. Its test log also printed `Invalid list size tag: 76` as an uncaught exception while continuing; trace this separately.
- Railway service inspection currently fails with `You don't have the required role (viewer) on this resource`. Therefore no current deployed version, runtime error, or live DM result is asserted.
- Required next action: restore Railway viewer access, inspect current deploy logs, then verify CAT → ICDC → Noise → prekey ack → inbound decrypt → FCA callback → GoatBot dispatch → encrypted reply.
- Do not claim DM success until one real authorized Messenger DM produces exactly one encrypted reply.

## Implementation progress — Direct DM group API decoupling (2026-11-29)

The FCA fix branch now contains targeted code and regression-test changes for the two source-level blockers described above: explicit prekey upload projection, lazy group Sender-Key/group-media construction, group snapshot refresh deferred until first group use, and Direct DM preservation when unsupported group metadata accompanies a direct payload. Regression coverage has been added for a throwing lazy group getter, direct send/receive, existing group snapshots, and service startup with the installed libsignal package. The maintainer reports CI passed for source commit `43d8ee0`; beta.7 metadata validation remains separate.

**Source CI is reported passing by the maintainer.** The beta.7 metadata candidate still requires its own CI/package dry-run. No new beta has been published, and no Railway deployment has been triggered. Railway viewer access remains unavailable, so live Messenger status is unknown. See [the detailed DM investigation](E2EE-DM-INBOX-CURRENT-STATUS.md) for the exact tests and acceptance criteria.

## Important distinction

The four-step E2EE roadmap records offline source, integration, fixture, and CI implementation scope. Those checks do not prove live Facebook/Messenger interoperability. Historical Railway deployments failed during Messenger Inbox initialization. Beta.6 is now published, but the current Railway deployment and its failure stage cannot be checked with the connected account (viewer role missing).

## Latest live evidence (2026-11-28)

- Railway deployment `011818ae-3dc6-4920-aea1-d032460c1078` completed with status `SUCCESS`.
- GoatBot test branch loaded `@nirzon-islam/omega-fca@0.2.4-beta.1`.
- Local E2EE identity bootstrap completes.
- CAT acquisition fails with `Messenger CAT request returned an unsupported response body`.
- FCA reports initialization failed and native Messenger Inbox transport unavailable.
- No live Noise ingress, recipient match, decrypt, FCA Inbox callback, GoatBot command, or encrypted reply stage was observed.

## Current blocker

The login adapter can pass an already-parsed HTTP response object to a CAT parser that currently accepts text/string wrappers only. This is a high-confidence code-path mismatch consistent with the runtime error. The exact live response type/status/content type has not yet been captured, so the diagnosis must remain qualified until safe diagnostics confirm it.

## Next actions

1. Normalize CAT response parsing for supported string and parsed GraphQL-object responses.
2. Add regression tests for valid, malformed, missing-CAT, and GraphQL-error cases.
3. Add privacy-safe response diagnostics; never log CAT, cookies, tokens, or raw bodies.
4. Re-test device registration, Noise handshake, prekey acknowledgement, incoming decrypt, FCA callback, GoatBot command, and one encrypted reply in sequence.
5. Perform authorized live Messenger DM acceptance and confirm exactly one encrypted reply.
6. Complete the separate credential revocation/rotation and repository secret cleanup described in the current Inbox investigation.

## Acceptance rule

Do not label Messenger E2EE DM as working or production-ready based only on package installation, deployment success, E2EE local identity readiness, group MQTT traffic, source tests, or CI. Completion requires a real authorized Inbox DM to reach GoatBot and receive exactly one encrypted reply.

Historical details are retained in [E2EE-ROADMAP.md](E2EE-ROADMAP.md). The current operational findings are maintained only in [E2EE-DM-INBOX-CURRENT-STATUS.md](E2EE-DM-INBOX-CURRENT-STATUS.md).


## 2026-11-29 DM inbox failure trace update

Railway deployment `8e694c2b-7dfb-4225-856b-d8a13571e5b4` confirms GoatBot installed FCA `0.2.4-beta.7` and initialized the native Messenger Signal transport. Repeated inbound DMs reached `NOISE_MESSAGE_RECEIVED` but then emitted `E2EE_NODE_PROCESSING_FAILED`; the logs did not show recipient-match or decrypt-success milestones. Source inspection places sender-JID parsing and local recipient matching before Signal decrypt, so the precise failing operation remains unconfirmed.

FCA-only diagnostic instrumentation was added in commits `05df4e302285ba52464784ab521f54572cf478b9` and `9055a6d6a4da7ccad7057e4362756f779804b0f1`. It adds a redacted error summary to the failure-stage diagnostic and a regression fixture for identifier redaction. Documentation update commit: `46fc921e896d0cc855f9416818cca78772faf67d`.

CI for the latest commit is not yet verified. This is diagnostic instrumentation, not a confirmed runtime fix; it has not been published or deployed. Preserve all existing Signal identity/store data. No GoatBot source/config or Railway deployment was changed.


Diagnostic follow-up: identifier redaction was tightened to use an explicit numeric-run matcher, and the test assertion was simplified to a literal substring check. Commits: `e70310191bc76cba34a938a457420b6016bfdc31` and `cfec65d4a899c7ce29f8f1abcc29a89994db756d`. CI remains unverified; no package publish or Railway deploy has occurred.
