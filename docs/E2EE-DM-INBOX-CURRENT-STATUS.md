## Beta.10 diagnostic candidate — Messenger PreKey IQ response visibility (2026-11-29)

- Added privacy-safe diagnostics in `src/domains/e2ee/messenger-peer-directory.ts` for missing required `user` or `key` nodes in Messenger PreKey IQ responses.
- The error now reports which required node is missing and a sanitized node-tag shape. It does not log identity-key bytes, signed-prekey material, signatures, ciphertext, or binary payload contents.
- Added regression tests for a response missing `user` and a response missing `key`; optional one-time PreKey behavior remains unchanged.
- CI passed for diagnostic commits `fbc26b92a2af2ae73f71b58166db509723e5ec50` and `e911165c148523760298a117db047370137bc559` in run [46258652712](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46258652712). The beta.10 metadata commit still requires its own CI run.
- This candidate provides observability only. It does not claim the live Messenger missing-PreKey issue is fixed. npm publication, Railway deployment, and live diagnostic capture are pending.

---

## Beta.10 candidate — optional One-Time PreKey response parser fix (2026-11-29)

- Live Railway diagnostics captured the Messenger IQ response shape `iq[list[user[registration,type,identity,skey]]]`, lacking the entire `key` node/container.
- Source inspection found the parser rejected a missing `keyRoot` before bundle construction even though one-time PreKey itself was optional downstream.
- Updated `fetchPreKeyBundle()` to require the user, registration, identity and signed PreKey but treat the One-Time PreKey node/container as optional. Missing container yields `preKey: undefined`; required signed-prekey checks remain strict.
- Added regression coverage for a valid signed-prekey response with no One-Time PreKey container.
- CI passed for commit `ecc9568aa38c8a565cc9a1d514914855a901676a` in run [46261091631](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46261091631).
- Live Messenger outgoing reply acceptance is still pending; no publication or deployment is claimed.

## Beta.10 diagnostic candidate — sanitized Messenger PreKey response diagnostics (2026-11-29)

- Corrected the libsignal v0.70.0 argument order for `processPreKeyBundle`, `signalEncrypt`, `signalDecrypt`, and `signalDecryptPreKey`. The extra local `ProtocolAddress` had shifted the store arguments and caused the native `getSession` callback error `failed to downcast any to function`.
- Corrected `IdentityKeyStoreAdapter.saveIdentity` to return the boolean expected by libsignal; made `getExistingSessions` tolerate absent session records.
- Added a real two-runtime libsignal round-trip covering PreKey session establishment, encrypted DM delivery/decryption, encrypted reply, and reply decryption.
- Diagnostic commits `fbc26b92a2af2ae73f71b58166db509723e5ec50` and `e911165c148523760298a117db047370137bc559` passed OmegA-FCA CI run [46258652712](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46258652712). The beta.10 metadata/documentation commit will receive its own CI validation.
- Beta.10 is a diagnostic release candidate only. It has not been published or deployed. Railway must run this build and capture a real Messenger PreKey IQ response before the missing-bundle cause can be identified. Live outgoing encrypted-reply acceptance remains pending.

## Source fix — libsignal 0.70 direct-message API argument alignment (2026-11-29)

- Railway production logs for deployment `1b4441e7-6388-41f7-8172-4cafd14e2f5f` showed `NOISE_MESSAGE_RECEIVED` followed by `getSession` callback failure: `failed to downcast any to function`.
- Root cause confirmed by comparing FCA calls with upstream `signalapp/libsignal` tag `v0.70.0`, `node/ts/index.ts`: `processPreKeyBundle`, `signalEncrypt`, `signalDecrypt`, and `signalDecryptPreKey` do not accept a local `ProtocolAddress` argument. FCA passed one anyway, shifting the native store parameters; the remote ProtocolAddress was valid, but the native call received the local address where the SessionStore belonged.
- `src/domains/e2ee/direct-messages.ts` now calls all four APIs with the documented v0.70.0 argument order. Local identity is supplied through the IdentityKeyStore; it is not a positional argument to these operations.
- `SessionStoreAdapter.getExistingSessions` now omits missing records, matching the upstream contract for a list of existing sessions rather than throwing when a requested address has no session.
- `IdentityKeyStoreAdapter.saveIdentity` now returns the boolean required by libsignal v0.70.0; the previous code referenced a nonexistent `signal.IdentityChange` enum and threw during PreKey session setup.
- `test/e2ee-runtime-real.test.cjs` now exercises an actual two-runtime libsignal PreKey session, encrypted first DM, inbound decrypt, encrypted reply, and reply decrypt. This extends beyond the previous startup-only real-libsignal check.
- EryXen FCA was reviewed as the legacy MQTT/FCA compatibility reference; it does not provide the Signal v0.70 native-store API. The authoritative E2EE call signatures are therefore the upstream libsignal v0.70.0 source.
- CI passed for commit `a67dae5cbb8e750ed820b55b5efb476fff0dbcab` on Node 20 and Node 22, including full tests, TypeScript check, lint, and package dry run ([run 46252373409](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46252373409)). The source fix is still unpublished and not deployed to Railway. Live Messenger DM acceptance remains pending; do not claim the production inbox is fixed until the new package is deployed and a real DM produces exactly one encrypted reply.

## Beta.8 diagnostic candidate — processing exception visibility (2026-11-29)

- The current branch adds sanitized exception diagnostics for `E2EE_NODE_PROCESSING_FAILED`: exception name and safe message are included in the stage label.
- Redaction masks long numeric identifiers and long base64-like sequences before logging.
- A regression test covers the diagnostic formatting/redaction behavior.
- This is observability work, not a confirmed functional DM fix. The actual runtime exception must be read from a deployed build before choosing a protocol/decryption correction.
- Beta.8 metadata is prepared from the current branch. CI and package dry-run are pending; no npm publish or Railway deployment has been performed.
- Live acceptance remains pending: a real authorized Messenger DM must reach the FCA callback and produce exactly one encrypted reply.

# E2EE Direct Message Inbox — Current Investigation

## Source audit update — Direct DM is coupled to optional group APIs (2026-11-29)

This update records a fresh source-level audit of the current FCA fix branch. It does **not** assert that these exact messages were emitted by the currently deployed Railway process: the connected Railway account currently lacks viewer permission, so deployment metadata and live logs are unavailable.

### Confirmed source defect A: prekey upload triggers group initialization

In `src/domains/e2ee/prekey-publisher.ts`, `publishFacebookPreKeys` creates `uploadRuntime` using `{ ...runtime, preKeys: pendingPreKeys }`. The `SignalE2EERuntime.groups` property is a lazy getter. JavaScript object spread evaluates enumerable getters, so prekey publication can initialize the Sender-Key group layer even though the prekey IQ builder consumes only `registrationId`, `identityKey`, `signedPreKey`, and `preKeys`. The group getter therefore creates an unrelated failure path before `sendIQ` can send the prekey upload. The fix is to construct an explicit minimal upload object without reading `groups`.

### Confirmed source defect B: Messenger service eagerly reads group runtime

In `src/domains/e2ee/messenger-e2ee-service.ts`, the constructor eagerly calls `createSignalGroupKeyManager({ groups: options.runtime.groups, ... })` and `createSignalEncryptedGroupMedia(options.runtime.groups)`. This evaluates the same lazy getter before Direct DM service startup. The installed package is pinned to `@signalapp/libsignal-client@0.70.0`; upstream `node/ts/index.ts` for tag `v0.70.0` does not export the legacy `GroupSessionBuilder` or `SenderKeyName` names expected by FCA's current group adapter. Direct DM uses the separate `runtime.directMessages` API and should not require those group exports.

### Implementation status — code committed; source CI reported passing

- [x] Prekey publisher now builds the upload object from explicit registration/identity/signed-prekey/prekey fields; no runtime spread can evaluate `groups`.
- [x] Added a regression fixture proving prekey upload and IQ acknowledgement work when the lazy `groups` getter throws.
- [x] Messenger group Sender-Key and group-media engines are now lazy; constructor and Direct DM startup do not initialize them.
- [x] Group-membership snapshot refresh is deferred until first group use; Direct DM startup does not inspect group state, even when persisted snapshots exist.
- [x] Group-only operations resolve group support on demand and report an explicit unsupported-capability error.
- [x] Unsupported group distribution metadata is isolated so it does not discard a valid direct application payload in the same transport.
- [x] Added Direct DM send/receive coverage with a throwing group getter and a persisted group snapshot, plus a group-only error assertion.
- [x] Extended the real installed-libsignal test to construct and await `MessengerE2EEService` before explicitly confirming the installed build's group adapter is unavailable.
- [x] Maintainer confirmed that source commit `43d8ee0712b8f07fc8f22fd1ce1f749108b5c034` passed CI. The connector did not independently retrieve the run record; beta.7 metadata changes require a fresh CI run.
- [ ] Restore Railway viewer access and complete live Messenger acceptance. No live DM success is claimed.

**Branch:** `investigation/e2ee-noise-protocol-init-fix`. The latest ref must be read before validation because additional code/test/documentation commits are being added incrementally. No GoatBot files, Railway service settings/deployment, npm package, or persisted identity/store data were changed.

### Validation and release boundary

The source commit is reported CI-passing by the maintainer. The beta.7 metadata candidate still requires its own CI and package dry-run before publishing. Do not claim live Inbox acceptance: it still requires an authorized real Messenger DM to reach the FCA callback and produce exactly one encrypted reply.

## Operational update — Beta.6 published; Railway access blocked (2026-11-29)

**Current verified package state:** `@nirzon-islam/omega-fca@0.2.4-beta.6` was published successfully to npm with the `beta` dist-tag by GitHub Actions run [46237125962](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46237125962). The publish job completed lint, typecheck, build, full test command, package-content verification, and npm publish successfully. This proves package publication and deterministic CI only; it does not prove the package is installed on Railway or that Messenger DM works.

**Current Railway inspection limitation:** On 2026-11-29, the connected Railway account returned `You don't have the required role (viewer) on this resource` when reading the known project/service. Therefore the current deployment ID, deployed branch/commit, installed npm version, runtime logs, and current failure stage could not be re-verified in this session. Older Railway observations below are historical and must not be presented as the current Beta.6 runtime state.

**Additional CI log anomaly to investigate:** The Beta.6 publish job's test output contains `Uncaught exception (attempting to continue): Invalid list size tag: 76` while the overall test command and job still exit successfully. This is not yet tied to the live DM failure. Identify which parser/test emits it, turn it into a deterministic failing regression test if it represents malformed Messenger binary input, and do not suppress it as harmless without tracing its source.

### Current diagnosis and required fix sequence

1. **Confirm deployed artifact first.** Read Railway deployment metadata and startup logs to verify the service is actually running `@nirzon-islam/omega-fca@0.2.4-beta.6`. If not, resolve deployment/package pinning before diagnosing runtime behavior.
2. **Persistent identity/store pairing.** Verify the account's `identity.json` and `signal.store` are both present and correspond to the same encryption key. The earlier inspected service had no persistent volume, so deployment replacement could lose container-local state. Attach persistent storage only after inspecting and preserving existing data; never mount over `/data/e2ee` blindly, and never delete/reset the encrypted store as a diagnostic shortcut.
3. **CAT acquisition.** Beta source parser accepts raw text, Buffer, parsed GraphQL payload, and Axios-like response envelopes. Capture only sanitized status/content-type/response-shape metadata (never CAT, cookies, tokens, or raw body) and verify CAT extraction succeeds.
4. **ICDC registration.** Confirm both fetch and register requests receive the canonical base64 CAT bytes and inspect safe HTTP status/redirect metadata. The historical HTTP 414 issue was addressed in source, but live success must be verified.
5. **Noise XX handshake.** Beta.6 contains the 32-byte protocol-name initialization correction and independent-peer regression fixture. Confirm live WebSocket handshake and server certificate validation succeed.
6. **Prekey publication.** Verify server acknowledgement and persisted prekey state.
7. **Inbound message pipeline.** Verify encrypted frame receipt, binary envelope parsing, recipient/device match, Signal decrypt, and normalized FCA inbox event.
8. **GoatBot dispatch and encrypted reply.** Without changing GoatBot files, verify the existing listener callback reaches its command handler and that one encrypted direct reply is sent successfully.

**Acceptance:** One authorized real Messenger DM must be received by the bot and produce exactly one encrypted reply. CI green, npm publication, Railway deployment success, group MQTT activity, or local fixtures alone are insufficient.

**Scope:** FCA repository only. No GoatBot source/config edits, no Railway deployment/restart, no credential reset, and no data deletion were performed in this update.

---


**Status:** Beta.6 published; Beta.7 candidate prepared; candidate CI and live Messenger acceptance pending; Railway viewer permission unavailable during latest inspection  
**Reviewed:** 2026-11-29  
**Fix branch:** `investigation/e2ee-noise-protocol-init-fix` (validation branch; based on prior FCA E2EE work)  
**Base branch:** `investigation/e2ee-dm-inbox`  
**Base commit:** `cadb6fe3b1d37c385865ccf862611fe71025f965`  
**Deployed GoatBot branch:** `test/e2ee-inbox-0.2.4-beta`  
**Last historically observed deployed package:** `@nirzon-islam/omega-fca@0.2.4-beta.4` (not verified as current after Beta.6 publication)  
**Current source branch:** `investigation/e2ee-noise-protocol-init-fix` (Direct DM startup decoupled from optional group APIs; Beta.7 metadata candidate prepared, not published)


## Latest Railway failure and confirmed Noise initialization defect (2026-11-29)

Latest inspected Railway deployment:
- Deployment: `b08789f4-0617-45e4-bc8c-5ff3c85bad58`
- Service branch: `fca/e2ee-inbox-fix`
- Service commit: `5bf647bb622b9eeb9270af849470a9f26ee8b859`
- Installed package: `@nirzon-islam/omega-fca v0.2.4-beta.5`
- Facebook AppState/account identity validation passed and GoatBot created the local E2EE identity.
- E2EE then failed at `Messenger Noise WebSocket connection` with Node AES-GCM error `Unsupported state or unable to authenticate data`. Ordinary MQTT remained active; Messenger Inbox did not become ready.
- DNS resolved both `reg-e2ee.facebook.com` and `web-chat-e2ee.facebook.com`; this is not evidence of a DNS failure.

### Root cause found in FCA source

`src/domains/e2ee/messenger-noise.ts` initialized the Noise handshake hash by always computing SHA-256 over the protocol name. That is incorrect for this exact pattern: `Noise_XX_25519_AESGCM_SHA256\0\0\0\0` is exactly 32 bytes, and Noise requires a 32-byte protocol name to be used directly as the initial hash (only names of other lengths are hashed).

The reference Whatsmeow implementation confirms this rule: `NoiseHandshake.Start` uses the pattern bytes directly when their length is 32, otherwise SHA-256 hashes them; it then authenticates the WA connection header before the client ephemeral key. FCA's implementation hashed the 32-byte name first. That changes the transcript hash/AES-GCM AAD, so the server's encrypted static-key authentication fails at the first handshake decrypt. This matches the live error.

The previous offline handshake test did not catch this because it instantiated FCA's own `MessengerNoiseHandshakeState` for the simulated server. Both sides therefore shared the same incorrect initialization and falsely agreed.

### FCA-only correction prepared

- Correct Noise initialization: use the exact 32-byte protocol name as initial `handshakeHash` and `chainingKey`, then mix the WA header.
- Replace the test's simulated server state with an independent reference Noise XX state that follows the protocol initialization rule. The full fixture then exercises server static-key decrypt, certificate-payload decrypt, client finish, and transport key agreement across independent states.
- No GoatBot files, branch, config, or deployment are changed by this FCA patch.
- GitHub Actions CI run [46235363285](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46235363285) passed on Node.js 20 and 22, including dependency audit, build/full tests (with the independent-peer Noise regression fixture), TypeScript, lint, and npm pack dry-run.
- This is not yet a live acceptance claim. A later user-controlled beta publish/deploy is still required before testing a real Messenger DM.

## Beta.6 release candidate (2026-11-29)

Package version: `0.2.4-beta.6` (published to npm dist-tag: `beta`).

### Included fix
- Corrects Noise XX initialization for the 32-byte Messenger protocol name: use the protocol-name bytes directly as the initial handshake hash/chaining key, then mix the WA connection header.
- Replaces the old self-referential simulated-server handshake test with an independent Noise XX peer fixture, so a matching bug on both test sides cannot mask protocol initialization errors.

### Validation
- Beta.6 package build, lint, typecheck, full test command, package verification, and npm publication completed successfully in publish workflow [46237125962](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46237125962).
- The publish log contains a non-fatal `Invalid list size tag: 76` uncaught-exception diagnostic during tests; its origin still needs tracing.
- Railway deployment and live Messenger acceptance could not be checked after publication because the connected Railway account lacks viewer permission.
- Live Facebook Messenger Noise handshake, inbound E2EE DM, and encrypted reply are still unverified. This candidate must not be described as a confirmed live fix.

### Publishing
- Tag: `v0.2.4-beta.6`
- GitHub Actions publish workflow [46237125962](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46237125962) successfully published the package and synchronized npm `beta` to `0.2.4-beta.6`.
- Railway deployment was not triggered or verified by this update.

## Beta.5 candidate scope (2026-11-29)

Package `0.2.4-beta.5` is published to npm with the `beta` dist-tag. GitHub Actions run `46230577887` passed on Node 20 and 22 (build, full tests, typecheck, lint, audit, and package dry-run); publish run `46230577869` succeeded and confirms `beta` points to `0.2.4-beta.5`. The package makes the next live run actionable: login errors identify the exact initialization stage, and Signal-store authentication failures are sanitized. It does **not** yet contain a proven repair for the underlying key mismatch/corruption. Deploy this exact package to the existing GoatBot test branch and capture the full stage-labelled error before changing persistent state.

## Latest live blocker: Signal store authentication / storage persistence (2026-11-29)

Latest inspected Railway deployment:
- Deployment: `08051450-e7be-4c43-b62f-33b74e647d54`
- GoatBot branch: `test/e2ee-inbox-0.2.4-beta`
- Runtime package: `@nirzon-islam/omega-fca v0.2.4-beta.4`
- Runtime sequence:
  ```
  APPSTATE structure and account identity validated.
  [E2EE] event=identity.created
  E2EE initialization skipped; normal FCA remains available:
    Unsupported state or unable to authenticate data
  FCA initialization status: failed
  Native Messenger Inbox transport is unavailable; ordinary MQTT remains active
  ```

Railway service configuration was inspected directly. It has **no attached persistent volumes**. The runtime reports project root `/`; GoatBot's default storage root therefore resolves to `/data/e2ee`. Device identity and Signal store are currently kept in container-local storage, with no configured Railway volume guaranteeing persistence across deployments.

### Cross-repository source trace

GoatBot `bot/login/e2eeIdentity.js`:
- Creates or reuses `/data/e2ee/<facebook-account-id>/identity.json`.
- Stores a 32-byte random encryption key in that identity file and returns it as a Buffer.
- Passes the account directory and key to FCA through `bot/login/fcaProvider.js`.

FCA `src/domains/e2ee/signal-key-store.ts`:
- Resolves a directory storage path to `<directory>/signal.store`.
- Reads the encrypted envelope and derives an AES-256-GCM key from the supplied key.
- The observed error is thrown when authenticated decryption fails. It indicates key mismatch or encrypted-file integrity/corruption; the runtime logs alone do not distinguish those cases.

FCA `src/domains/e2ee/bootstrap.ts` also creates internal hashed-account metadata under its default `OMEGA_FCA_DATA_DIR`/data path, but the explicit GoatBot `storagePath`, `encryptionKey`, and `localDeviceId` overrides are passed into the bootstrap. The actual Signal store path remains the GoatBot account directory.

### Source changes made after beta.4

- GoatBot now refuses to generate a replacement `identity.json` when `signal.store` exists but its matching identity file is missing. This is a fail-safe: it preserves encrypted data rather than silently creating an unrelated key.
- Added a GoatBot regression test proving the orphaned `signal.store` remains unchanged and no replacement identity is created.
- FCA now reports a sanitized, explicit Signal-store authentication error identifying key mismatch or encrypted-file corruption without exposing keys or ciphertext.
- FCA login integration now labels the failing initialization stage (Signal bootstrap, Signal runtime/store, CAT acquisition, ICDC registration, Noise connection, prekey publication, or Inbox service startup) in the fail-open error. This is needed because the deployed beta.4 log omitted the stage and the orphan-store guard did not trigger in the follow-up deployment.

These source changes are committed on the existing test/fix branches. `0.2.4-beta.5` passed CI and was published to npm `beta`. This is a diagnostic release, not a claim that the live decrypt failure is fixed. A fresh Railway acceptance run is still pending.

### Storage migration / data safety

A Railway volume is required for reliable persistence. Do not mount it blindly over `/data/e2ee`, because a mount hides the current container path. Inspect and preserve any current identity/store files before migration. If the matching identity key is missing, an encrypted Signal store cannot be recovered from ciphertext alone. No store deletion, overwrite, or automatic reset was performed.

### Current acceptance status

The live Inbox is **not working**. Beta.4 reaches login but fails before CAT/ICDC, Noise, prekey publication, inbound decrypt, callback dispatch, or encrypted reply. The latest blocker is earlier in initialization than those protocol stages. Do not run another live acceptance claim until the store/key pairing and persistent storage are addressed and CI passes.

## Previous live blocker

The latest inspected Railway deployment reached local E2EE identity bootstrap, then failed during Messenger CAT acquisition with `Messenger CAT request returned an unsupported response body`. The native Messenger Inbox transport was consequently unavailable. The earlier Signal-store `EISDIR` issue was not the current observed blocker.

## Latest live blocker: ICDC HTTP 414 (2026-11-29)

Railway deployment `171aec2f-d90a-4086-a207-9d55a6d36c26` completed successfully and verified `OmegA-FCA beta tag: 0.2.4-beta.2; installed: 0.2.4-beta.2`. Facebook login and local Signal identity creation succeeded, but native Inbox initialization stopped at:

```
Facebook E2EE fb_icdc_fetch failed: HTTP 414
```

The failure is in the ICDC device-registration request, not the CAT GraphQL parser. Source inspection found that the same opaque CAT token was serialized inconsistently: `fb_icdc_fetch` decoded CAT bytes as UTF-8 while `fb_register_v2` sent base64. Invalid UTF-8 bytes can expand into replacement characters and corrupt/inflate the form field.

The beta.3 implementation, carried forward unchanged into beta.4, sends the canonical base64 CAT representation to both ICDC endpoints. The registration regression fixture uses non-UTF-8 token bytes to prove the encoding stays unchanged, and asserts that HTTP 414 diagnostics redact query strings and redirect tokens. ICDC HTTP failures now expose only safe metadata (response origin/path, redirect flag, body byte length, form field names, and sanitized Location origin/path); query strings, response bodies, cookies, and CAT values are excluded.

**This is not yet a live-confirmed fix.** Run fresh CI for beta.4, publish/deploy beta.4 to the GoatBot test branch, and verify that ICDC fetch/register succeeds before investigating Noise, prekeys, inbound decrypt, callback, and encrypted reply. If HTTP 414 remains, the sanitized response metadata will show whether Facebook redirected the POST or rejected the endpoint request itself.

## Source diagnosis and CAT fix

The previous CAT parser accepted raw JSON text and string wrappers but rejected an already-parsed GraphQL object. The login adapter also discarded the outer HTTP response metadata by returning `response.data ?? response.body ?? response`.

The fix branch now:
- Accepts raw JSON text (including anti-JSON prefix), Buffer payloads, plain parsed GraphQL envelopes, and Axios-style HTTP response objects containing parsed or textual data.
- Preserves the HTTP response envelope in the authenticated FCA login adapter.
- Reports only safe CAT failure metadata: response type, HTTP status, content type, and non-sensitive top-level key names. It does not expose CAT, cookies, tokens, raw response bodies, GraphQL error messages, or message content.
- Tests raw text, parsed GraphQL objects, Axios parsed/text response bodies, GraphQL errors, malformed JSON, missing CAT, unsupported bodies, and missing fb_dtsg.

## FCA integration wiring audit

The source audit confirmed these code paths are connected (not just exported as standalone helpers):

1. Authenticated login invokes `initializeE2EEForLogin` after account identity validation, passes the authenticated cookie header, user agent, fb_dtsg, and CAT GraphQL request adapter.
2. E2EE initialization fetches CAT, performs ICDC device registration, adopts Messenger's assigned WA device ID, establishes the authenticated Noise socket, publishes prekeys with IQ acknowledgement, creates `MessengerE2EEService`, and awaits its startup.
3. The login API exposes the ready Messenger service and bound `sendDirectText` method through `api.e2ee`. E2EE initialization failure remains fail-open for ordinary FCA login.
4. `listenMqtt` attaches the native E2EE Inbox bridge to the same middleware-wrapped FCA callback used by ordinary MQTT messages. Decrypted direct messages are normalized, the sender thread is recorded for reply routing, and the bridge is detached when the listener stops.
5. The legacy `messages.send` API is wrapped by `createE2EESendMessageRouter`. Threads observed through native E2EE Inbox use `sendDirectText`; unsupported payloads fail closed rather than falling back to plaintext MQTT.

A new integration fixture, `test/e2ee-fca-integration.test.cjs`, exercises the bridge-to-FCA-callback path, thread registration, encrypted direct-text reply routing, and listener teardown together. Existing Messenger service fixtures separately cover mocked direct-message decryption, pre-listener queueing, duplicate suppression, device fanout, direct/group send, acknowledgement, and reconnect/outbox behavior.

## Legacy reaction-triggered unsend compatibility fix

A pre-release audit found a concrete FCA compatibility mismatch affecting GoatBot's configured `reactUnsend` handler:

- GoatBot calls the legacy FCA signature `api.unsendMessage(messageID, callback)` (and commonly `api.unsendMessage(messageID)`).
- The new FCA command previously required `(messageID, threadID, callback)`. With the legacy call, the callback could be mistaken for `threadID`, and the request could not be built correctly.
- Messenger's reaction delta already contains both `messageID` and `threadID`, but FCA did not retain that association for the subsequent legacy unsend call.

The fix branch now:
- Records a bounded-in-process lookup map from reacted `messageID` to its `threadID` before dispatching each `message_reaction` callback.
- Supports both legacy `unsendMessage(messageID[, callback])` and explicit `unsendMessage(messageID, threadID[, callback])` calls.
- Fails with a clear error when a legacy call has no known thread context, rather than treating a callback as a thread ID.
- Keeps the outgoing action limiter on a stable key for legacy calls.
- Adds `test/unsend-compatibility.test.cjs`, covering reaction-event mapping, callback-style legacy unsend, explicit-thread unsend, and missing-context failure.

This is deterministic source-level coverage. Facebook's live unsend acceptance still needs a live test after the package is published and deployed to the GoatBot test branch.

## Validation evidence

GitHub Actions [run 46159241260](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46159241260) passed on both Node.js 20 and 22. Both jobs passed dependency/security audit, build and full test suite (including the new FCA integration fixture), TypeScript check, lint, and npm package dry-run.

The reaction-triggered unsend compatibility regression suite and all existing tests also passed in [CI run 46162674858](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46162674858) on both Node.js 20 and 22; both jobs passed dependency/security audit, build/full tests, TypeScript, lint, and npm package dry-run.

These are source-level and deterministic fixture results. They do **not** prove that Facebook's live CAT request succeeds, that the current Facebook ICDC/Noise protocol exchange is accepted, or that a real Messenger DM reaches the bot and receives an encrypted reply.

## Remaining live acceptance sequence

1. Final beta.2 CI passed in [run 46159468597](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46159468597). Publish the candidate to npm's `beta` dist-tag, then install it on the GoatBot test branch.
2. Deploy the test branch and capture sanitized live CAT response metadata.
3. Verify ICDC device registration and the assigned WA device ID.
4. Verify Noise WebSocket connection, handshake, and IQ acknowledgement.
5. Verify prekey publication acknowledgement and persisted state.
6. Verify inbound Noise message, recipient matching, Signal decrypt, and FCA callback.
7. Verify GoatBot command execution and exactly one encrypted `sendDirectText` reply.
8. Complete live Messenger DM acceptance and normal MQTT regression checks.

Do not claim E2EE DM is working until the real inbound DM and one encrypted reply succeed.

## GoatBot and security notes

The inspected GoatBot test branch contains E2EE-aware event handling and encrypted reply routing. Its live runtime callback/command/reply stages remain unverified because the previous deployed package failed before native Inbox transport became available.

A previous review also identified session-cookie material and credential-like values in tracked GoatBot test-branch files. Treat any live values as exposed: revoke the Facebook session, rotate affected OAuth/Pastebin/database credentials, move secrets to Railway environment variables, and purge secret-bearing Git history. This FCA fix branch does not change GoatBot or rotate credentials.

## Scope boundary

Implementation and deterministic tests remain isolated to this fix branch. Candidate package version is `0.2.4-beta.2`; the final package metadata commit passed CI run `46159468597` on Node.js 20 and 22. The package has not been published. The repository's publish workflow runs on a `v*.*.*` tag and requires the `NPM_TOKEN` repository secret; create tag `v0.2.4-beta.2` to trigger npm's `beta` dist-tag publish. No GoatBot merge, Railway deployment, or production configuration change has been made. Test-branch deployment and live acceptance remain pending.


## Latest live DM failure trace and safe diagnostics (2026-11-29)

### Railway evidence

- Deployment: `8e694c2b-7dfb-4225-856b-d8a13571e5b4`
- GoatBot branch: `fca/e2ee-inbox-fix`
- GoatBot commit: `6c3aa1e`
- Build log confirms installed package: `@nirzon-islam/omega-fca@0.2.4-beta.7`
- Runtime reaches `native Messenger Signal transport and messaging service ready`.
- For repeated inbound DMs, the observed diagnostic sequence is `NOISE_MESSAGE_RECEIVED` followed by `E2EE_NODE_PROCESSING_FAILED`.
- The log does not show `E2EE_RECIPIENT_MATCHED`, `E2EE_RECIPIENT_NOT_MATCHED`, or `E2EE_DECRYPT_SUCCEEDED` for those failures.
- Therefore the current evidence places the failure before the recorded recipient-match/decrypt milestones, but does not yet identify the throwing operation. Do not claim this is a Signal decrypt failure or a sender-JID parsing defect until the underlying exception is observed.

### FCA source trace

In `MessengerE2EEService.handleNode()`, a direct incoming message first derives `senderJid` from `participant || from`, parses it with `jidAddress()`, then scans participant recipient JIDs for the local account/device. Only after a local recipient match does it call the direct Signal decrypt operation. The currently deployed diagnostics did not reveal which of these pre-decrypt operations throws.

### Diagnostic instrumentation added

- `src/domains/e2ee/messenger-e2ee-service.ts` now includes the underlying error name and a bounded, redacted error summary in the `E2EE_NODE_PROCESSING_FAILED` diagnostic stage.
- Numeric account-like identifiers and long base64-like values are redacted; message bodies, ciphertext, cookies, and keys are not logged.
- `test/e2ee-messenger-send.test.cjs` includes a regression fixture proving that the failure diagnostic includes the reason while redacting the sender identifier.
- Source commits: `05df4e302285ba52464784ab521f54572cf478b9` (instrumentation), `9055a6d6a4da7ccad7057e4362756f779804b0f1` (test).

### Validation and next acceptance gate

- The latest diagnostic/test commit has no reported combined CI status yet; CI is pending/unverified.
- The instrumentation is source-only at this point. It has not been published to npm or deployed to Railway, and no runtime fix is claimed.
- Next: require green Node.js 20/22 CI, then prepare a new beta candidate; after user-controlled publish/deploy, capture the newly surfaced sanitized error and fix the exact failing operation.
- Do not reset or delete Signal identity/store data. No GoatBot source/config, Railway deployment, or persistent data was changed by this diagnostic update.


Diagnostic follow-up: identifier redaction was tightened to use an explicit numeric-run matcher, and the test assertion was simplified to a literal substring check. Commits: `e70310191bc76cba34a938a457420b6016bfdc31` and `cfec65d4a899c7ce29f8f1abcc29a89994db756d`. CI remains unverified; no package publish or Railway deploy has occurred.
