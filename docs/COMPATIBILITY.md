# OmegA-FCA compatibility contract

This document describes OmegA-FCA's own compatibility rules. It is not derived from another FCA implementation.

## Public surface

The package provides a classic FCA-style callback API alongside Promise helpers, CommonJS and ESM entry points, TypeScript declarations, realtime listener support and namespaced client wrappers.

For exact signatures, the current source exports and `index.d.ts` are authoritative.

## Rules for changes

1. Preserve existing callback signatures, argument order and event behavior unless a breaking change is explicitly intended and versioned.
2. Keep CommonJS, ESM and TypeScript declarations synchronized.
3. Add Promise APIs without silently changing legacy callback behavior.
4. Keep ordinary FCA login independent from optional E2EE initialization.
5. Do not silently downgrade an encrypted message to plaintext after E2EE transport failure.
6. Treat definitive authentication rejection and checkpoints as stop conditions, not retryable network errors.
7. Preserve account isolation for cookies, session state and Signal storage.
8. Add regression tests for every compatibility fix.

## Evidence levels

Report a feature using the strongest evidence actually available:

- **Implemented:** source code exists.
- **Locally tested:** a focused test exercises the behavior.
- **CI validated:** the exact commit passes all required workflow jobs.
- **Live observed:** authorized runtime logs show the behavior.
- **Accepted:** the intended end-to-end operation, including the expected acknowledgement/result, succeeds in an authorized live environment.

Do not promote a feature from one evidence level to another without new evidence. In particular, a successful E2EE connection or incoming decrypt is not proof that outgoing encrypted sends are accepted.

## Release discipline

Before tagging or publishing, verify the exact branch and commit, package and lockfile versions, CI result, package dry-run and registry state. A documentation commit is not a release and does not authorize publication or deployment.


## Open issue: AutoSeen / read receipts

**Observed problem:** the bot receives messages, but the corresponding conversation is not being marked as seen/read. This is an unresolved integration issue; do not report AutoSeen as fixed or accepted.

**GoatBot behavior to preserve:** the AutoSeen command path calls the FCA method as `api.markAsRead(threadID)`. The bot-side implementation also queues received items, applies a short randomized delay, and re-checks whether AutoSeen is still enabled before calling the API. Disabling AutoSeen must cancel pending queued reads. These are bot-level behaviors and should not be moved into the generic FCA package unless the public FCA contract requires it.

**Investigation required in OmegA-FCA:**

1. Verify that `markAsRead` is attached to the public API and that its argument is the conversation/thread ID expected by the transport.
2. Trace the method through the legacy API adapter, domain implementation and HTTP/GraphQL request; confirm the request is actually sent and inspect the response/error handling.
3. Verify that incoming message events expose the same usable `threadID` that GoatBot passes to `markAsRead` (including group conversations).
4. Add focused regression tests for direct and group thread IDs, callback/Promise behavior, and transport/API failures.
5. Validate with an authorized live account that the read receipt is accepted and the conversation visibly becomes seen. A resolved local Promise or mocked request alone is not live acceptance.

### Current source trace (investigation only)

The current branch does attach `api.markAsRead` to the legacy public API. Its message-domain wrapper passes the first argument through as `threadID` and applies the outgoing-action limiter. The command then selects one of two transports:

- Page session: Mercury `change_read_status.php` with the thread ID in `ids[threadID]`.
- Non-page session: MQTT publish to `/mark_thread` with `{ threadID, mark: "read", state: true }`.

The MQTT path requires a listening MQTT client. The publish helper waits for the MQTT publish callback, but that alone is not proof that Messenger visibly accepted the read receipt. The page path checks a returned `error`; the MQTT path currently has no separate Messenger-level read acknowledgement in this command. These are source observations, not a confirmed root cause. Confirm the selected transport, actual thread ID, publish/HTTP result and live seen state before changing behavior.


## AutoSeen compatibility — confirmed GoatBot reference

**Reference source:** `nirzon-islam/OmegA-Goatbot`, branch `fca/e2ee-inbox-fix`, file `scripts/cmds/autoseen.js` (blob SHA `060b95bdd67aba012dadaea281be5e9d41581960`). The bot must remain unchanged; implement compatibility in FCA only.

### Existing bot contract (preserve as-is)

- `onChat` receives `event` and `api`; it skips missing events, `event.isE2EE`, typing (`type === "typ"`) and presence events.
- It requires `event.threadID` and `api.markAsRead`.
- It checks the persisted AutoSeen toggle before enqueueing; duplicate thread IDs are suppressed with a Set.
- A single queue worker processes threads sequentially with randomized delays (1.5–4 seconds per item and 0.8–2 seconds between queued items).
- It re-checks the ON/OFF toggle after the delay, then calls and awaits `api.markAsRead(threadID)`; failures are caught and logged. Turning AutoSeen off therefore prevents queued items from being marked read.
- Do not move this queue, delay, toggle, or E2EE-skip policy into FCA. Do not modify the bot.

### FCA source facts

- Public API exposes `markAsRead` through the messages domain; its first argument is passed through as `threadID` and the command applies the outgoing-action limiter.
- `mark-read.ts` resolves Page sessions to Mercury HTTP and non-Page sessions to MQTT.
- Page HTTP posts `ids[threadID]`, `shouldSendReadReceipt: true`, and related fields to `/ajax/mercury/change_read_status.php`.
- MQTT publishes `{ threadID, mark: "read", state: true }` to `/mark_thread` and resolves on the MQTT publish callback. That callback confirms local publish completion, not that Messenger visibly accepted the read receipt.
- Transport selection currently prefers Page HTTP whenever a Page ID exists; otherwise it requires an initialized MQTT client.

### Unresolved behavior and serial investigation

The user reports messages are received but conversations do not become Seen. Root cause is not yet confirmed. Investigate and fix in FCA only, in this order:

1. Verify actual incoming event `threadID` values against the exact IDs passed by unchanged GoatBot AutoSeen, for direct and group conversations.
2. Verify the active session type and selected transport (Page HTTP versus MQTT) for the affected account.
3. Verify MQTT connection readiness and publish result, or inspect Mercury HTTP response and login/error handling.
4. Add focused tests for correct threadID forwarding, transport selection, callback/Promise semantics and failure propagation.
5. Validate the read receipt with an authorized live account; local mocks and MQTT publish callbacks are not proof of visible Seen state.

**E2EE distinction:** GoatBot explicitly skips `event.isE2EE` events. The AutoSeen issue must first be tested with ordinary non-E2EE message events. Do not treat the E2EE skip as an FCA regression or change bot behavior. E2EE AutoSeen would require a separate explicit product decision.

### Serial fix report — step 1: MQTT offline guard

**Scope:** FCA only. The GoatBot repository and its AutoSeen implementation remain untouched.

- `publishRealtimeMessage` now accepts an opt-in `requireConnected` flag. When enabled, a client whose explicit `connected` state is `false` is rejected before calling MQTT `publish`.
- The MQTT transport used by `markAsRead` enables this guard. This prevents a read receipt from being silently queued against a known-offline MQTT client during a disconnect/reconnect window.
- Existing generic MQTT publishing behavior is unchanged because the new flag defaults to `false`.
- MQTT publish callback errors continue to propagate through the `markAsRead` Promise result and legacy callback.
- Focused regression coverage was added to `test/auto-receipts.test.cjs` for an offline client (no publish call), a connected client (exact `threadID` and payload), and a publish callback error.
- The `createMarkReadCommand` factory is exported from the package entry point so the regression test exercises the real command implementation rather than a copied test stub.

**Evidence boundary:** this guard only detects an explicit `connected === false` state. It does not prove Messenger accepted the read receipt; a successful MQTT publish callback is still only local publish completion. Live Seen acceptance remains unverified.

**Validation status:** source and test changes are committed; CI/test results are pending verification. No deployment, release, or live-account acceptance is claimed.

**Next serial step:** verify the live MQTT state and broker/server response for a normal non-E2EE message, then investigate event thread IDs and any Messenger-level acknowledgement if Seen still does not change. Keep the bot unchanged.


### Serial fix report — step 1a: CI callback assertion correction

**CI evidence:** GitHub Actions run `50278476943` for commit `58acf03cc8f3edb515ec8a20b58763ca2652a678` ran the build successfully on Node 20 and Node 22, then failed in `test/auto-receipts.test.cjs:145`. The connected MQTT publish callback uses Node-style success semantics: `callback(null)` is normalized by `ensureNodeCallback` and invoked as `cb()`, so the callback's error argument is `undefined`, not `null`. The command's Promise still correctly resolves to `null`.

**Change:** corrected only the connected-path callback assertion to expect `undefined`. The Promise result assertion remains `null`; production source and GoatBot files are unchanged.

**Commit:** `6f50cc6a3a22959f9bcea3669d0c47d72069a0c7`.

**Validation:** the prior CI failure is explained by a test expectation mismatch. The corrected commit's CI has not yet been verified; do not claim the workflow passes until its run is checked.

### Serial fix report — step 1b: parser-level direct/group AutoSeen regression coverage

**Scope:** FCA tests and compatibility documentation only. No GoatBot files or behavior changed.

- Added regression cases that feed raw `NewMessage` MQTT delta payloads through the exported real `createParseDelta` parser.
- Covers direct-message `threadKey.otherUserFbId` and group-message `threadKey.threadFbId`, including the `id:` prefix normalization.
- Verifies both the emitted event's `threadID` and the exact `markAsRead(threadID, true)` call made by automatic receipt dispatch.
- This closes the prior test gap where receipt dispatch was tested only with synthetic, already-normalized events.

**Commit:** `b90cdaabd7c501cd9f81c0e94bd1364fe34af199`.

**Validation:** CI for this parser-level regression is pending; do not claim the test or full workflow passes until the run is inspected. Static source mapping is consistent with the tested direct/group paths, but this alone does not prove Messenger accepted a read receipt or identify a live-account failure cause.

**Live test:** intentionally deferred until all source investigation, fixes, regression coverage, documentation, and CI checks are complete, as requested.


### Serial fix report — step 1c: parser test export correction

**CI evidence:** GitHub Actions run `50282300909` (Node 20 and Node 22) built successfully, then both jobs failed at `test/auto-receipts.test.cjs:123` with `TypeError: parseDelta is not a function`. The package entry point exposes the parser as the named `createParseDelta` export; the test incorrectly attempted to read it from the CommonJS `default` property.

**Change:** changed only the regression test import to destructure the named `createParseDelta` export. No FCA runtime behavior or GoatBot files were changed.

**Commit:** `fccf764a6197142458aa12d1924b29e864f7092f`.

**Validation:** corrected test commit CI is pending inspection. Do not claim parser coverage or the workflow passes until the exact run is green.


### Serial investigation — step 2: session transport selection

**CI validation for prior parser correction:** workflow run `50282682332` for commit `48fafbe7212832c718be4836d331f802bf7096d9` completed successfully. Both Node 20 and Node 22 jobs passed.

**Source findings:** `resolveMarkAsReadTransport` selects Page HTTP whenever `pageID` is present in global or local options; otherwise it selects MQTT when a client with a publish method exists, and throws if neither capability is available. The selected Page HTTP request includes `ids[threadID]` and `shouldSendReadReceipt: true`. The MQTT request publishes `{ threadID, mark: "read", state: true }` to `/mark_thread`. The legacy API attaches this command to `api.markAsRead`, and the message-domain limiter returns/awaits the wrapped Promise.

**Important boundary:** source inspection does not reveal a confirmed wrong transport or thread-ID conversion. The MQTT publish callback is only local MQTT publish completion; the current command has no Messenger-level acknowledgement proving visible Seen state. No runtime root cause is claimed.

**Regression coverage added:** tests now exercise the real capability resolver for Page HTTP selection, MQTT fallback, and the no-listener error. Test-only commit: `4f0199dbedacd2b034576fc32fd7d76bbbfa034b`.

**Next:** inspect the exact CI result for this new test, then finish any remaining source-level validation. Live test remains deferred until all CI and code work is complete. GoatBot remains unchanged.


### Serial fix report — E2EE direct-text startup readiness

**Source finding:** `sendDirectText()` waited for Noise reconnection but did not await the service's constructor-started `ready` promise. The other outgoing E2EE paths already await `ready` before their send work. A direct text request could therefore begin peer/device discovery while startup was still sending initial presence/session frames and restoring pending messages.

**Change:** `sendDirectText()` now awaits `this.ready` before the existing connection guard. The existing connection/reconnect behavior and message format are unchanged.

**Regression test:** added a delayed-startup socket fixture. It holds the startup presence frame, calls `sendDirectText()` immediately, asserts peer/device discovery has not started, then releases startup and verifies the send proceeds.

**Evidence boundary:** this proves the startup-ordering contract in the mocked service. It does not prove Messenger accepted an outgoing E2EE message or establish that this was the live account's only failure cause. No live test, deployment, or release is claimed.

### Serial investigation — step 2a: MQTT read-receipt acknowledgement boundary

**Source findings:**

- The affected session configuration has no `pageID`, so the current resolver selects the MQTT path for this session.
- `markAsRead(threadID, true)` publishes `{ threadID, mark: "read", state: true }` to `/mark_thread`. This publish requires an active MQTT connection.
- The MQTT publish callback reports local MQTT publish completion/QoS acknowledgement. It is not evidence that Messenger applied the read state or that the conversation visibly changed to Seen.
- The incoming MQTT handler processes `/t_ms` deltas (including parsed read-receipt events) and `/ls_resp` task responses. The inspected source does not establish a dedicated Messenger-level response correlation/acknowledgement for the outgoing `/mark_thread` command.
- Automatic receipt dispatch remains best-effort: when `autoMarkRead` is enabled, incoming message handling calls `api.markAsRead(threadID, true)`; failures are logged without blocking event delivery.
- `markAsSeen()` and `markAsReadAll()` are separate commands and must not be conflated with this per-thread `markAsRead()` path.

**Conclusion:** no confirmed source-level root cause has been identified. Direct/group thread-ID parser coverage and transport-selection coverage exist, but they do not demonstrate live Messenger acceptance. Do not add a speculative acknowledgement wait or invent an ACK protocol without protocol evidence.

**Validation:** branch HEAD `30f7b08a0fb4c1b698bee71f9cc11854c2b565e0` has GitHub Actions run `50285213229` (#1747) completed successfully; both Node 20 and Node 22 jobs passed. This is CI evidence for the exact commit, not live acceptance.

**Live test:** not performed. Messenger-visible Seen state remains unverified and is still deferred until the remaining source investigation, safe regression review, documentation and CI work are complete. No deployment or release is claimed.

**Next serial step:** review existing tests and the receive-side receipt parsing to identify a narrowly scoped, protocol-grounded regression test for the acknowledgement boundary. Do not change production code or GoatBot behavior based on an assumed server response.

### Serial investigation — step 2b: safe regression coverage review

**Reviewed:** `test/auto-receipts.test.cjs`, `src/transport/realtime/connect-mqtt.ts`, `src/domains/messages/commands/mark-read.ts`, `mark-seen.ts` and `mark-read-all.ts`.

**Coverage already present:** automatic receipt dispatch; direct and group `NewMessage` thread-ID parsing and forwarding; Page HTTP versus MQTT transport selection; missing-listener rejection; known-offline MQTT rejection; exact connected `/mark_thread` topic/payload/QoS; and MQTT publish-error propagation through Promise and callback.

**Review outcome:** no additional production or test change is justified for a Messenger-level acknowledgement yet. The inspected listener handles incoming `/t_ms` deltas and generic `/ls_resp` task responses, but the current source does not show a documented `/mark_thread` acknowledgement shape or correlation identifier. A test that fabricates such a response would encode an unsupported protocol assumption and could create false confidence.

**Next evidence needed:** an authorized live trace or reliable protocol fixture showing the actual server response (if any) associated with `/mark_thread`, correlated to the request. Until then, keep the current tests, do not claim visible Seen acceptance, and do not add speculative ACK handling. Live validation remains deferred.



## Serial completion plan — full source audit before beta

**User direction:** finish the remaining FCA source work first; only after source fixes, regression coverage, documentation and CI are complete should a beta package be prepared and live acceptance testing begin. No beta release or live test is authorized as the next step.

**Working scope:** repository `octopusworldpro-web/OmegA-FCA-test`, branch `investigation/autoseen/logout`. Keep all work in this FCA repository. Do not modify GoatBot or switch repositories/branches.

**Audit order:**

1. Reconcile every previously reported error against the current branch's source, tests, commit history and CI evidence. Treat unverified chat-reported error strings as investigation leads, not confirmed defects.
2. For each confirmed item, record the exact symptom, source path, reproducible condition, current status and evidence. Separate fixed, CI-validated, unresolved and unverified items.
3. Investigate confirmed defects serially; before each production-code change, report the exact file/scope and obtain approval. Preserve existing public API and runtime behavior outside the approved fix.
4. Add focused regression coverage for each approved fix and run the relevant tests.
5. Update this document after each serial task with the change, commit, tests and exact evidence boundary.
6. Run the complete test suite and verify CI on the final source commit, including Node 20 and Node 22.
7. Only after all source work and CI are complete, perform package/lockfile/version/release validation and prepare a beta.
8. Perform authorized live acceptance tests after the beta is prepared. Do not treat local tests, a successful publish callback, or incoming-message success as proof of end-to-end acceptance.

**Initial audit status:** started. The candidate messages previously mentioned in chat (including `userInfo is not iterable`, reaction parameter errors, GraphQL `message_thread` response errors, database group-write errors, AppState key/config warnings, MQTT reconnect warnings and Noise WebSocket closure) have not yet been individually re-established against this branch in this audit. They must not be marked open or fixed until source/log/test evidence is found. AutoSeen remains unresolved under the investigation report above.

**Release gate:** no beta publication, deployment, or live acceptance test until the audit/fixes, documentation and required CI are complete.


### Serial investigation — full audit pass 1: error-string reconciliation

**Scope:** read-only source audit. No FCA runtime source, tests, package metadata, lockfiles or GoatBot files changed.

**Confirmed source locations:**

- `src/domains/messages/commands/set-message-reaction.ts` validates `reaction`, `messageID` and effective `threadID`, and emits `Missing required parameters (reaction, messageID, threadID)` if any is absent. `index.d.ts` also requires `threadID`. This is a confirmed validation path, not yet a confirmed defect; exact failing call arguments are needed to distinguish caller misuse from an overload/compatibility mismatch.
- `src/domains/threads/queries/get-thread-info.ts` throws `No message_thread in GraphQL response` when `data.message_thread` is absent. `get-thread-history.ts` has a separate invalid batched-response guard. The guards are confirmed, but the upstream response that triggered them is unavailable, so root cause remains unresolved.
- `parse-delta.ts`, `get-user-info.ts` and `users/shared.ts` were inspected for `userInfo is not iterable`; no matching throw or direct iteration of a `userInfo` value was found in those checked paths. This remains unverified pending a stack trace.
- `database/userData.ts`, `threadData.ts` and `database/helpers.ts` were inspected for the group database-write message. The exact message and a group model were not found in these files. Do not attribute it to FCA without the stack trace and owning source path.
- `core/config.ts` preserves unknown config keys through its merge, and `index.d.ts` includes `logLevel` in public options. The earlier shorthand claim that `notes`/`logLevel` are unsupported is not established.
- `utils/cookies.ts` handles AppState cookie extraction/persistence but does not establish an AppState encryption-key failure.
- `connect-mqtt.ts` contains reconnect scheduling and lifecycle handling. A reconnect/force-cycle warning alone is not proof of a defect; no matching runtime log was available.
- `messenger-noise-socket.ts` raises `Messenger Noise WebSocket closed` when the underlying socket closes. This reports transport closure, not its cause; the triggering live trace is needed.

**Audit outcome:** no production-code change is justified by this pass alone. The reaction and GraphQL messages map to source guards; the other reported messages remain unverified or lack enough evidence to assign an FCA root cause. Treat them as investigation leads, not confirmed defects.

**Next serial step:** inspect remaining public API wrappers, database model wiring and focused tests around user/thread info and reactions. Before any production-code edit, report the exact scope and obtain approval. AutoSeen remains separately unresolved as recorded above.


### Serial investigation — full audit pass 2: thread/user info and database wiring

**Reviewed:** `src/database/models/index.ts`, `src/database/models/thread.ts`, `src/database/models/user.ts`, `src/database/threadData.ts`, `src/database/userData.ts`, `src/domains/threads/queries/get-thread-info.ts`, `src/domains/users/queries/get-user-info.ts`, `src/domains/users/queries/get-user-info-v2.ts`, `src/domains/users/shared.ts` and `src/domains/realtime/parse-delta.ts`.

**Findings:**

- The FCA database registry currently attaches only `User` and `Thread` models. Group conversations are represented by their thread ID in the `Thread` model; there is no separate `Group` model in the reviewed model registry.
- `getThreadInfo` builds `userInfo` from `message_thread.all_participants.edges` using an array map. The reviewed formatter does not iterate over a `userInfo` property supplied by an external caller. The reported `userInfo is not iterable` therefore remains unlocated in these FCA paths.
- `getThreadInfo` persists fetched thread information as `{ data: info }` keyed by `threadID`; the Thread model stores `data` as JSON text. No group-specific database write path or matching “Groups with id … cannot be written” message appears in the reviewed FCA model/wrapper files.
- `getUserInfo` accepts a single string/number or an array and normalizes the input into an array before fetching. The V2 helper follows the same single-or-array input shape. No `userInfo` iterable operation was found in these query implementations.
- The public `setMessageReaction` declaration requires a `threadID`; the implementation rejects a missing effective thread ID before creating its MQTT request. This is consistent with the public signature and is not a confirmed implementation bug by itself.
- `getThreadInfo` explicitly rejects GraphQL `errors` and missing `message_thread`, while its batch caller logs per-entry formatting failures and continues. The missing-field error still needs the actual failed response to determine whether the response shape changed, the request failed, or the entry was not successful.

**Audit outcome:** the previously reported group database message and `userInfo is not iterable` error cannot currently be assigned to these FCA source paths. They may originate outside this package or from a different call path; do not patch FCA based only on the message text. No runtime code or tests changed in this pass.

**Next serial step:** inspect the remaining command/public facade argument forwarding and existing test coverage, then decide whether a narrowly scoped test-only or production fix is supported by evidence. Exact stack traces/response payloads are still required to diagnose the unlocated errors. Before any production edit, report the exact files and obtain approval.



### Serial investigation — full audit pass 3: public facade and command forwarding

**Reviewed:** `src/index.ts`, `src/compat/api-registry.ts`, `src/app/create-client.ts`, `src/domains/messages/index.ts`, `src/domains/messages/commands/mark-read.ts`, `src/domains/messages/commands/set-message-reaction.ts`, `src/domains/threads/index.ts`, `src/domains/users/index.ts`, `test/api-parity.test.cjs` and `test/auto-receipts.test.cjs`.

**Findings:**

- `markAsRead` is exported from the package entry point as `createMarkReadCommand`; the message domain wraps the command with the outgoing-action limiter and forwards its first argument as the thread ID.
- The compatibility facade maps the legacy `api.markAsRead` method to `client.messages.markRead`. Its fallback adapter binds the legacy method to the original API object and forwards arguments unchanged. No thread-ID rewriting or argument loss was found in these reviewed layers.
- The existing AutoSeen tests exercise automatic receipt dispatch, the actual realtime listener callback, direct/group parser thread IDs, transport selection, offline MQTT rejection, exact MQTT payload and Promise/callback error propagation. The API parity test also checks the presence of the legacy `markAsRead` method and namespaced alias.
- The reaction command supports optional/overloaded legacy arguments, but the effective `threadID` is required before the MQTT task is created. The reviewed public type and implementation both require a usable thread ID for the operation. No caller trace was available to prove the reported error is caused by the package rather than a caller omitting that argument.
- Thread and user namespace factories expose the expected query methods. No additional public-facade path was found that iterates over an externally supplied `userInfo` value.

**Audit outcome:** no confirmed public-facade argument-forwarding defect was found in the reviewed paths. No production or test change is justified from the available evidence. AutoSeen remains unresolved at the Messenger-acceptance boundary; the MQTT publish callback is not proof of visible Seen state.

**Validation boundary:** this pass was source/test inspection only; it did not execute the test suite. The earlier audit-pass-2 documentation commit `632aa99ff6b5837cf6f11dd60259ea2481e7e51c` has no push workflow run returned by the commit-run lookup, so CI for that commit is not confirmed by this check.

**Next required evidence:** obtain the exact runtime stack trace and relevant GraphQL/MQTT response for the unlocated `userInfo is not iterable`, group database-write, and `message_thread` errors. For AutoSeen, obtain an authorized trace of the affected normal non-E2EE message showing incoming thread ID, active transport, MQTT publish result and any correlated server-side receipt response. Do not fabricate response shapes or patch unrelated source without evidence.

**Approval gate:** no production-code or test-file modification is made in this pass. If a reproducible defect is established, present the exact source/test file scope and obtain approval before changing it.



### Serial investigation — full audit pass 4: test and release gates

**Reviewed:** `package.json` and `.github/workflows/ci.yml`.

**Findings:**

- The configured `npm test` script builds the package and runs FCA, login/session, API parity, AutoSeen, reconnect, and E2EE test programs.
- CI is configured for Node.js 20 and 22. Its gates are dependency installation, node-gyp/tar compatibility patch, full `npm test`, TypeScript typecheck, lint, `npm pack --dry-run`, high-severity npm audit, and SQLite native source-build verification.
- The package currently identifies itself as `0.2.6-beta.4`. No version bump or release was made during this audit.
- The inspected test script contains no clearly named focused test for the reported `userInfo is not iterable`, group database-write message, or `No message_thread` response-shape failure. Existing AutoSeen tests cover local parser/dispatch/transport behavior but cannot prove Messenger accepted the read receipt.

**Audit outcome:** the test and release gates are defined, but they have not all been executed for the current audited head. A prior successful Node 20/22 run does not substitute for CI on the latest commit. No production code, tests, package version, lockfile, or release artifact changed in this pass.

**Blocking evidence:** exact runtime stack traces/call sites are still needed for the unlocated user-info and group database errors; the raw failed GraphQL response is needed for the missing `message_thread` case; an authorized correlated server response or observed Messenger Seen state is needed to close AutoSeen.

**Release decision:** Beta remains blocked until confirmed defects are fixed, the full configured CI matrix passes on the final source commit, package validation succeeds, and the user authorizes release/live acceptance testing.



### Serial investigation — full audit pass 5: remaining Railway error traces

**Reviewed against the current FCA branch:** `src/transport/realtime/connect-mqtt.ts`, `src/transport/realtime/sync-protocol.ts`, `src/domains/threads/queries/get-thread-info.ts`, `src/transport/http/graphql.ts`, `src/domains/messages/commands/set-message-reaction.ts`, `index.d.ts`, `src/domains/messages/index.ts`, `src/compat/api-registry.ts`, and the existing MQTT/thread-info tests.

**Railway evidence previously inspected:** the Beta 4 FCA deployment logged repeated `mqtt t_ms timeout`, connection closure and reconnect attempts. It also logged `No message_thread in GraphQL response` and `setMessageReaction: Missing required parameters`. A separate `userInfo is not iterable` stack pointed to the bot-side path `database/controller/threadsData.js:290:25`, which is not part of this FCA repository.

**Findings and disposition:**

1. **MQTT /t_ms timeout — unresolved, source behavior confirmed.** The listener arms an 8-second timer after successful topic subscription and before publishing the initial sync queue. If no `/t_ms` response arrives, it ends the active client and schedules reconnect. The sync queue builder chooses `/messenger_sync_create_queue` for a fresh session and `/messenger_sync_get_diffs` when a sync token exists. The available logs establish the timeout/reconnect cycle, but do not include the broker/server response or enough request/response detail to identify why `/t_ms` is absent. Changing the timeout or sync payload without that evidence would be speculative; no source change made.
2. **GraphQL missing `message_thread` — upstream response unresolved.** The formatter intentionally throws when the per-query response has GraphQL errors or lacks `data.message_thread`; the batch caller logs the individual failure and continues with other entries. The batch loop excludes the final summary element. No raw failed GraphQL batch payload was available to determine whether the logged case was an error entry, an unexpected response shape, or a server-side query failure. No parser change made.
3. **Reaction missing parameters — API contract consistent.** The runtime command requires a non-empty `reaction`, `messageID`, and effective `threadID`; the public TypeScript declaration also requires `threadID`. The facade and message-domain wrapper inspected here bind/forward the command rather than synthesizing a missing thread ID. Without the exact caller arguments from the live stack, this is not established as an FCA implementation defect. No compatibility behavior changed.
4. **`userInfo is not iterable` / group database write — outside FCA source evidence.** The reported stack points to `database/controller/threadsData.js` in the bot, not a path in this FCA repository. The user has directed that bot files remain untouched. Do not patch FCA to mask an error owned by that external call path.

**Change summary:** no production source or test file was changed in this pass because none of the three FCA log messages has a proven incorrect implementation to patch, and the fourth stack is outside this repository. No speculative timeout increase, GraphQL response fabrication, or reaction argument fallback was introduced. This preserves the current public API and runtime behavior.

**Evidence still required:** the MQTT sync request/response around a timeout; the raw GraphQL batch response for a failed thread query; and the exact live reaction call arguments/stack. The bot-side database stack requires a separately authorized bot investigation and is not part of this FCA scope.

**Validation:** source inspection only. No test suite or CI run is claimed for this pass. No package version, lockfile, deployment, Beta release, or live test changed. Beta remains blocked pending evidence-backed fixes and final CI.

### Serial fix — supplied-session credential re-login guard

**Scope:** FCA source, session-validation regression test and this compatibility report. No GoatBot files, package versions, lockfiles, deployment or release artifacts changed.

**Source findings and changes:**

- The login helper can call the configured external credential-login API when a supplied AppState/Cookie does not yield a valid authenticated UID and autoLogin is enabled.
- That fallback can create a new Facebook session even though the caller explicitly supplied an existing session. Its server-side effect on the browser session cannot be proven from source alone, but it is an unnecessary and unsafe fallback for this login path.
- The supplied-session path now stops with a clear error instead of calling the external credential-login API. Explicit email/password login when no AppState/Cookie is supplied remains available; recovery for an internally hydrated backup is not disabled by this guard.
- Corrected a second tryAutoLoginIfNeeded call site that omitted the request CookieJar argument, and ensured the new protective error is not swallowed by the surrounding parsing catch.
- Added focused tests for allowing the no-supplied-session case and rejecting credential fallback when AppState/Cookie was supplied.

**Evidence boundary:** this prevents FCA from initiating that credential re-login fallback for supplied sessions. It does not prove that this was the only cause of the reported website logout, nor does it prove Facebook will keep every supplied session active. No live account test has been performed.

**Validation:** source/test/documentation commits are present on investigation/autoseen/logout. Full test suite and CI validation are pending; do not treat this fix as CI-validated or live-accepted until those checks complete.



### Beta 0.2.6-beta.5 candidate preparation

- Candidate version selected: `0.2.6-beta.5`; package metadata and npm lockfile root package version are aligned.
- Baseline commit before candidate metadata update: `b15b822cd812a37d80c37ba18141a72281597f30`.
- Baseline CI run `50474030852` completed successfully on Node.js 20 and 22. Both jobs passed build/tests, TypeScript, lint, package dry-run, high-severity audit and SQLite native source-build verification.
- This is a **candidate-preparation commit only**. It is not a published npm release, GitHub release, deployment or live acceptance.
- Outstanding acceptance blockers remain: AutoSeen has no authorized Messenger-visible Seen confirmation; the reported MQTT `/t_ms` timeout and GraphQL missing-`message_thread` event lack raw server response evidence; the reaction missing-parameter report lacks the exact caller arguments. The reported `userInfo is not iterable` stack belongs to the bot-side `database/controller/threadsData.js` path and is outside this FCA repository.
- The versioned candidate must pass a fresh full CI run after these metadata changes. Do not publish or claim the unresolved runtime behaviors fixed based on this candidate preparation.

## Railway staging follow-up — E2EE send, Seen and thread lookup

**Scope of this report:** read-only correlation of the latest Railway staging logs with the current FCA source on `investigation/autoseen/logout`. Railway is running the GoatBot staging service with FCA installed as an npm dependency. The bot repository is not the FCA source repository; no GoatBot files are to be changed.

### Runtime symptoms to close

1. **Encrypted reply send rejected:** Railway reports `This E2EE reply contains unsupported media or metadata; plaintext fallback is disabled`.
2. **Incoming E2EE message not marked Seen:** Railway confirms E2EE decrypt succeeds, but the user reports the conversation does not become Seen.
3. **Thread lookup fails:** Railway reports `No message_thread in GraphQL response`.
4. **Receive path is alive:** Railway logs include MQTT `/t_ms` receive activity and `E2EE_DECRYPT_SUCCEEDED`; these are receive/decrypt evidence only, not proof of reply send or Seen acceptance.

### Confirmed source causes / boundaries

- `src/domains/e2ee/send-routing.ts` accepts a string or object with a string `body`, but rejects any non-empty `attachment`, `sticker`, `emoji`, `location`, `forwardAttachmentIds` or `mentions` field with the exact Railway error. The router currently has a text-only E2EE transport. It must not silently send an E2EE thread's content through plaintext MQTT. The fix must preserve encryption and either correctly normalize supported text-only metadata or return a precise unsupported-feature error for genuinely unsupported media.
- `src/domains/e2ee/messenger-e2ee-service.ts` sends an outgoing direct text stanza and awaits its stanza ACK. Incoming stanza processing emits the decrypted message to the E2EE inbox bridge and sends a delivery `ack`; the inspected path does not itself mark the conversation as read.
- `src/domains/realtime/listener.ts` explicitly excludes every event with `isE2EE` from `dispatchAutomaticReceipts`. The E2EE bridge emits `isE2EE: true`, so these messages bypass FCA's configured automatic read-receipt dispatcher. This is a confirmed FCA-side exclusion in addition to the unchanged GoatBot AutoSeen handler's E2EE skip policy. A fix must not falsely label delivery ACK as read/Seen. The FCA read path must use the existing `markAsRead(threadID, true)` contract only when the relevant AutoSeen/autoMarkRead setting authorizes it, and must be verified against the actual Messenger response/visible state.
- `src/domains/threads/queries/get-thread-info.ts` throws the reported error when a batch entry has no `data.message_thread`. The batch formatter logs and skips that entry. The exact failed GraphQL response body was not present in the Railway log evidence reviewed, so the upstream cause (GraphQL error, server response shape, or batch-index/sentinel mismatch) remains unresolved. Do not synthesize a thread object or silently treat an error response as a valid empty thread.

### Fix and verification checklist

- [ ] Trace the exact live `sendMessage` input object from the legacy API wrapper to `createE2EESendMessageRouter`; add regression tests for ordinary text, harmless text metadata, unsupported media, callback and Promise behavior. Keep plaintext fallback disabled.
- [ ] Route authorized E2EE incoming direct-message events through FCA's existing automatic read-receipt dispatch when `autoMarkRead` is enabled, without blocking inbox delivery or changing GoatBot source. Confirm this does not send receipts when the option is disabled. Preserve the distinction between delivery ACK and read receipt.
- [ ] Verify whether the bot's existing AutoSeen command intentionally skips `isE2EE` events; do not alter the bot. If FCA autoMarkRead is not enabled in the deployed configuration, document the configuration dependency rather than claiming the bot's AutoSeen command covers E2EE.
- [ ] Add focused tests proving E2EE direct-message read receipt dispatch forwards the exact normalized thread ID and invokes `api.markAsRead(threadID, true)` only when enabled. Test direct-message only; current bridge intentionally rejects group payloads.
- [ ] Capture and safely log the GraphQL batch response structure (redacting cookies, tokens and message content); test actual response shapes and batch sentinel handling. Fix only a demonstrated parser/index issue. Preserve the explicit error path for GraphQL failures and missing thread data.
- [ ] Run focused tests, full `npm test`, typecheck, lint, package dry-run and Node 20/22 CI on the final commit.
- [ ] After source and CI are complete, inspect the exact npm package version installed in Railway, publish the approved beta, deploy, then perform authorized live send and Messenger-visible Seen acceptance tests.

### Evidence status

- **Confirmed:** E2EE decrypt success; outgoing E2EE router's metadata rejection condition; listener's explicit E2EE automatic-receipt exclusion; GraphQL missing-field guard.
- **Not yet confirmed:** exact runtime send input fields that trigger the rejection; whether the deployed `autoMarkRead` option is enabled; whether Messenger accepts the outgoing read receipt; raw GraphQL batch response and whether its parser index is wrong; exact FCA npm version installed in Railway.
- **Not claimed:** any fix, CI pass on the current head, npm publication, deployment, or live acceptance. This section records the work to complete, not completed fixes.
### Serial fix report — E2EE text metadata and automatic read receipts

**Source changes:**

- `src/domains/e2ee/send-routing.ts`: empty/no-op metadata values (empty object/array/string, null and false) no longer cause a text-only E2EE reply to be rejected. Meaningful attachment, sticker, emoji, location, forwarding or mention payloads remain unsupported by the current text-only transport. Encrypted-thread plaintext fallback remains disabled.
- `src/domains/realtime/listener.ts`: E2EE direct-message events now enter FCA's configured automatic receipt dispatcher. When `autoMarkRead` is enabled, FCA calls the existing `markAsRead(threadID, true)` path. E2EE delivery receipts are not duplicated through the ordinary MQTT delivery command because the native E2EE stanza already receives its protocol delivery ACK. When `autoMarkRead` is disabled, no read receipt is sent.
- GoatBot source and its AutoSeen command were not changed. Its separate command-level E2EE skip remains outside this FCA repository; this FCA fix covers the package-level `autoMarkRead` option only. Deployment configuration must enable that option for this path to run.

**Regression coverage added:**

- `test/e2ee-send-routing.test.cjs`: empty `mentions` object, null attachment and empty emoji metadata are accepted with a text body; existing tests continue to require meaningful media/metadata to fail without plaintext fallback.
- `test/auto-receipts.test.cjs`: an E2EE inbox event with automatic read enabled forwards its normalized direct thread ID to `markAsRead(threadID, true)` and does not send a duplicate MQTT delivery receipt.

**Commits:**

- `63baa9203bdadab99d2a2bcf3c849d9db4211af9` — dispatch configured E2EE read receipts.
- `0c588cccdf0003b2c3ac1dee2484fcda548fae8c` — ignore empty/no-op metadata in E2EE text replies.
- `420c373158dd67b5f7d2964d58770542908663ea` — E2EE send-router regression coverage.
- `7c5f550f964ac2c524f7f3e0bfcbcba813788939` — E2EE automatic read-receipt regression coverage.

**Still unresolved:**

- The exact Railway send input object was not captured, so the newly covered empty-metadata case is a likely safe compatibility fix, not proof that it explains every rejected reply. Meaningful media/mentions still require a dedicated encrypted transport implementation and must not be silently discarded.
- The read-receipt path is now invoked for FCA `autoMarkRead`, but Messenger-visible Seen acceptance still requires an authorized live test. The deployed `autoMarkRead` setting has not yet been verified. The unchanged GoatBot AutoSeen command continues to skip `isE2EE` events.
- GraphQL `No message_thread in GraphQL response` remains unresolved until the raw, redacted batch response is available. No speculative response fabrication or batch-index change was made.

**Validation:** source and regression-test commits are present. Focused tests and the full Node 20/22 CI workflow have not yet been verified for this head. No npm publish, deployment or live acceptance is claimed.
### Serial fix report — GraphQL batch response indexing hardening

**Change:** `src/domains/threads/queries/get-thread-info.ts` no longer assumes the final array element is always a summary/sentinel. It extracts only named query entries matching `oN` keys, so valid query results are processed whether the server includes a trailing summary object or not. Summary/non-query entries and malformed array members are ignored. Per-entry failures now log the query key plus response/data key names (not raw response values, cookies or tokens) to make the next upstream failure diagnosable.

**Regression coverage:** added `test/get-thread-info-batch.test.cjs` for responses with no summary, with a trailing summary, malformed members, and a non-array response. Added the test to the package's `npm test` script.

**Commits:**
- `4ed04894135e3078e2d4f94bb72b8aa0771cc4cb` — batch entry extraction and safe response-shape diagnostics.
- `5bcf2e02530d4761e7b9225d9398b2065e8e3a86` — regression test.
- `404f874ae12ae877c93cb43c259e20f2f3ddfecd` — include the regression test in `npm test`.
- `2a00f110874e843b7e18dd1b3b6b0d1c266e2a41` — correct the query-key matcher to the intended `oN` pattern.

**Evidence boundary:** this removes a fragile assumption about a trailing summary entry, but the original Railway raw GraphQL response is still unavailable. If Messenger actually returns GraphQL errors or omits `data.message_thread` for a query, the guard will continue to report that failure instead of fabricating a thread. The original upstream cause is therefore not yet confirmed as fully resolved.

**Validation:** regression test and full CI are pending for the latest source head. No npm release, deployment or live test is claimed.


### Reference FCA compatibility — E2EE read-thread normalization

**Reference reviewed:** `alaminnna/al-fca` (`2.1.1`), `src/messaging/markAsRead.js` at blob `e03af699e41cb9e9c829bbb6f16a620302aee581`. AL-FCA explicitly converts Messenger E2EE JIDs to their numeric conversation ID before sending a read receipt.

**OmegA-FCA change:** `markAsRead` now accepts numeric thread IDs as before and also normalizes numeric Messenger JIDs (`123.0@msgr`, legacy `123:69@msgr`, and `123@g.us`) to the numeric conversation ID before either Page HTTP or MQTT transport. Non-matching IDs are preserved unchanged. No GoatBot code or queue behavior was changed.

**Regression coverage:** MQTT payload assertions cover direct E2EE JID, group E2EE JID, and legacy colon JID forms. Page HTTP JID normalization and live Messenger-visible Seen acceptance remain to be validated separately.

**Status:** source and focused regression test committed; test/CI execution pending. No Beta release, deployment, or live acceptance is claimed.


### CI verification — read-receipt normalization commits

**Verified from GitHub Actions (2026-12-19):**

- Run #1775, commit `7a2210fac9ddffb62289bad1d4360296a95a19b5`: cancelled.
- Run #1776, commit `1ec1753e929b624cf3ccb1b044790fab2a7ef75d`: cancelled.
- Run #1777, commit `e214e76608398c41368a484dc6964c6bf8cf4110`: successful. Both Node.js 20 and Node.js 22 jobs completed successfully, including Build and test, TypeScript check, lint, package dry run, security/dependency audit, and SQLite native source build.

The successful #1777 run is on the branch head containing the preceding read-receipt source and regression-test commits, so it validates those changes together. The two earlier cancelled runs are not test failures; the final successful run is the validation evidence. This does not replace live Messenger Seen acceptance or npm release validation.

Workflow run: https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/50485319753


### Additional reference comparison — E2EE event IDs and read timing

**AL-FCA source reviewed:** commit `736d1762c020907ef0698dbf29f1a070171f5a3b`.

- `e2ee/fme/events.js` preserves the Messenger `chatJid` on the native E2EE event.
- `e2ee/core/bridge.js` maps `chatJid` (or `threadId`) into the legacy event's thread ID. Its tests include an E2EE thread JID ending in `:69@msgr`.
- `src/messaging/markAsRead.js` converts an `@msgr` JID to its numeric prefix before the Page HTTP or MQTT read request.
- The ordinary MQTT `markDelivery` helper invokes `markAsRead` after the delivery callback succeeds when `autoMarkRead` is enabled. This code path alone does not establish that AL-FCA automatically dispatches read receipts for every native E2EE bridge event.

**OmegA-FCA boundary:** the current inbox bridge intentionally accepts direct E2EE messages only; it rejects group payloads. Direct E2EE events are routed through the configured FCA automatic read-receipt dispatcher, and `markAsRead` now normalizes supported Messenger JIDs before transport. Group E2EE inbox bridging is not claimed complete. Do not broaden it without verified group event identity, participant semantics, and regression coverage.

**Evidence boundary:** reference source comparison and local regression coverage do not prove Messenger visibly marks a conversation Seen. That still requires authorized live acceptance after all code/CI work.


### CI verification — final documentation/reference audit commit

- Commit: `cd27617dee9bc868ea9d1f2f45978c42f7d0319d`.
- GitHub Actions run #1779: `50485967002`, completed successfully.
- Node.js 20 and Node.js 22 jobs both passed Build and test, TypeScript check, lint, package dry run, security/dependency audit, and SQLite native source build.
- This validates the documented reference comparison and the complete source/test tree present at that commit. It does not establish live Messenger-visible Seen acceptance or resolve unrelated runtime errors that require server traces.

Workflow: https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/50485967002


### E2EE AutoSeen integration boundary — confirmed source finding

**Current FCA source behavior:**

- `src/core/auth.ts` sets `DEFAULT_LOGIN_OPTIONS.autoMarkRead` to `false`.
- `src/domains/realtime/listener.ts` routes decrypted native E2EE direct-message events through the same callback as ordinary messages. For E2EE events it suppresses the duplicate MQTT delivery receipt, but it dispatches `api.markAsRead(threadID, true)` only when FCA's `ctx.globalOptions.autoMarkRead` is enabled.
- `src/domains/realtime/e2ee-inbox-bridge.ts` currently bridges direct messages only; native group events are deliberately excluded.
- `test/auto-receipts.test.cjs` verifies that with FCA `autoMarkRead: true`, an E2EE direct-message event dispatches one read call using the normalized numeric thread ID and does not dispatch a duplicate delivery receipt. The test does not prove the server accepts the receipt.

**Integration blocker:** GoatBot's AutoSeen toggle is a separate bot-side setting and the inspected GoatBot AutoSeen handler skips `event.isE2EE`. The FCA package cannot observe that toggle's current enabled/disabled state from its existing login options. Enabling FCA `autoMarkRead` unconditionally would mark E2EE messages read even when the user's bot AutoSeen toggle is off, changing expected user behavior. Do not do that. No GoatBot file was changed.

**Conclusion:** the FCA-side E2EE read-receipt dispatch is implemented and locally/CI tested when explicitly enabled. It is not yet wired to the bot's AutoSeen toggle. Preserving the bot unchanged means the toggle synchronization remains blocked unless an existing supported FCA option/configuration is supplied by the bot or an authorized interface is established. Messenger-visible Seen acceptance is still unverified.


## Authoritative status correction — 2026-12-19

This section supersedes older statements above that describe the current read-receipt regression test or full CI as pending.

### Latest verified CI

- Commit: `320009f7f3675e869657c9f4e992ca158e183561`.
- GitHub Actions run #1781: `50486497006`, completed successfully.
- Node.js 20 and Node.js 22 jobs both passed every configured step: dependency install, compatibility backport, `npm test`, TypeScript check, lint, package dry run, high-severity dependency audit, and SQLite native source build.
- This verifies the source and tests at the above commit. Workflow: https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/50486497006

### Current read-receipt / AutoSeen status

- **Implemented and CI validated:** Page HTTP/MQTT read transport selection, thread-ID forwarding, direct/group ordinary MQTT parser coverage, known-offline MQTT guard, publish failure propagation, E2EE direct-message bridge read dispatch when FCA `autoMarkRead` is enabled, and numeric Messenger JID normalization.
- **Not live accepted:** no authorized test has yet demonstrated that Messenger visibly changes the conversation to Seen. MQTT publish completion is not server-side read-state confirmation.
- **Known integration blocker:** GoatBot's AutoSeen handler skips `event.isE2EE`; its persisted ON/OFF state is not exposed to FCA by the existing API contract. FCA's `autoMarkRead` is a login option defaulting to false. Turning it on unconditionally would violate the bot's OFF setting. The bot remains untouched by project instruction.
- **Consequence:** FCA's E2EE receipt dispatch can be enabled explicitly by an FCA consumer, but it is not synchronized with the unchanged GoatBot AutoSeen toggle. This cannot honestly be marked fully integrated without an existing supported bot-to-FCA configuration path or an approved GoatBot integration change.
- **Scope boundary:** the inspected branch has not been proven to complete every item in the 29-step project roadmap. Do not label the whole FCA project complete based solely on this read-receipt CI run.

### Remaining acceptance gates

1. Obtain a supported AutoSeen toggle-to-FCA option path while preserving OFF semantics and the no-GoatBot-change constraint; otherwise record this as an external integration blocker.
2. Run authorized live non-E2EE and E2EE Seen acceptance and verify the visible Messenger state.
3. Reconcile other historical runtime leads (MQTT `/t_ms` timeout, GraphQL `message_thread` response, reaction missing-parameter error) against fresh logs before claiming them fixed or reproducible.
4. Complete the remaining roadmap audits/tests and package/release checks before Beta preparation.

No GoatBot file, deployment, npm release, or live account test was performed as part of this documentation update.


### GoatBot AutoSeen toggle bridge — FCA-only integration

**Reference verified:** `nirzon-islam/OmegA-Goatbot`, branch `fca/e2ee-inbox-fix`, file `scripts/cmds/autoseen.js`, blob `060b95bdd67aba012dadaea281be5e9d41581960`.

**FCA implementation:** the realtime listener now checks the existing GoatBot state file at `<process.cwd()>/scripts/cmds/cache/autoseen.json` for native E2EE messages. The persisted `status` value gates FCA's E2EE read receipt on every incoming E2EE message, so an ON/OFF change is picked up without restarting the listener. If the file is absent, FCA preserves its explicit `autoMarkRead` login-option behavior; if the file exists but cannot be read or parsed, the integration fails closed (OFF). Ordinary MQTT receipt behavior is unchanged.

**Scope preserved:** no GoatBot source, command, queue, delay, or cache file was modified. The E2EE delivery ACK remains distinct from the read/Seen receipt. This bridge controls receipt dispatch only; Messenger-visible Seen acceptance still requires live account verification. The bot's delayed AutoSeen queue is not reused for native E2EE events because the bot handler explicitly skips those events.

**Regression coverage:** `test/auto-receipts.test.cjs` now exercises the actual listener with a temporary GoatBot-style root: persisted OFF suppresses E2EE read receipts even when FCA's static option is true; changing the file to ON enables one normalized read receipt.

**Validation boundary:** source and regression test are committed below; a fresh CI run and live Messenger Seen acceptance are still required. No npm publication, deployment, or live account test is claimed.


### E2EE outgoing media attachment routing — source implementation

**Reference and existing engine:** AL-FCA's E2EE bridge exposes `sendMedia` for image, video, audio/voice, document/file, and sticker-as-image. OmegA-FCA already contains its native Messenger media encryption/upload implementation in `src/domains/e2ee/messenger-media.ts` and `MessengerE2EEService.sendDirectMedia()`; the missing connection was the public legacy `sendMessage()` router.

**Changes on `investigation/autoseen/logout`:**

- `src/domains/e2ee/send-routing.ts` now routes attachments for an E2EE Inbox DM through the native Messenger `sendDirectMedia` transport instead of rejecting all media.
- Buffer, Uint8Array, Buffer-JSON, and readable-stream attachments are converted to bytes before encryption/upload.
- Media type is inferred from MIME type or filename for image, video, audio, and document/file. Filename, MIME type, dimensions, duration, voice/PTT flag, and first-attachment caption are forwarded to the Messenger media encoder.
- Multiple attachments are sent sequentially; the returned message ID is the final acknowledged media stanza ID.
- `src/app/attach-legacy-api.ts` connects the public FCA API router to the existing `api.e2ee.sendDirectMedia` method.
- Ordinary non-E2EE messages retain the existing legacy path. E2EE failures never fall back to plaintext MQTT.

**Explicit limitations (not claimed complete):**

- Pre-uploaded plaintext attachment IDs cannot be re-encrypted; the caller must provide original media bytes.
- Reply-to-media, stickers by sticker ID, emoji/location metadata, forwarding, and mentions remain unsupported by this E2EE send route and return an explicit error rather than silently dropping metadata or sending plaintext.
- This report covers outgoing E2EE media sends. Incoming encrypted media attachment resolution into the legacy callback attachment shape, plus live Messenger media acceptance, remain separate verification work.

**Regression coverage:** `test/e2ee-send-routing.test.cjs` covers legacy-path preservation, encrypted text, Buffer/stream media input, caption/MIME/filename propagation, multiple attachments, explicit unsupported-input errors, callback behavior, and no plaintext fallback.

**Commits:**
- `e343d925776ba42a32b494c4cc722a083e300a0d` — route E2EE media through encrypted Messenger transport.
- `f94261f239b4c2c71080bb5ae3b3f28d7069e90b` — connect media sender to legacy FCA API.
- `c545b15222a1376748a3fcb13cdb99f02ae2e069` — add media routing regression coverage.

**Validation boundary:** GitHub Actions for the final source/test head is pending. No npm publication, deployment, or live Messenger media acceptance is claimed.


### CI failure correction — E2EE media stream chunk typing

**CI evidence:** GitHub Actions run #1789 (`50490691450`) failed on both Node.js 20 and Node.js 22 during the `npm test` build step. TypeScript declaration generation reported TS2352 at `src/domains/e2ee/send-routing.ts`: a stream chunk typed as `string | Uint8Array` was directly cast to `Uint8Array`. The regular CJS/ESM bundles built, but the declaration build failed, so later checks were skipped.

**Fix:** added a shared stream-chunk normalizer that explicitly handles Buffer, string, Uint8Array and ArrayBuffer chunks, and throws a clear TypeError for unsupported chunk types. Both async-iterable and event-emitter stream paths use the same normalizer. This removes the unsafe cast and makes accepted stream chunk types explicit.

**Commit:** `84c4a2381ea870f37fc759011ec8001a9b7d7401`.

**Validation:** the source correction is committed. A fresh Node.js 20/22 CI run is required before claiming the red check is cleared; no Beta release, npm publication, deployment or live media acceptance is claimed.


## Beta.6 candidate report — 2026-12-19

- Package candidate: `0.2.6-beta.6`; working branch: `investigation/autoseen/logout`.
- Legacy FCA direct E2EE sends now route attachment bytes through the existing Messenger media encryption/upload service. Supported byte sources are Buffer, Uint8Array, Buffer JSON and readable streams; stream chunks are normalized from Buffer, string, Uint8Array or ArrayBuffer.
- Regression tests cover legacy text-path preservation, media routing, attachment metadata, multiple attachments, unsupported payload errors, callback behavior and prevention of plaintext fallback.
- The AutoSeen bridge remains FCA-only; the GoatBot source is not modified. Persisted toggle integration and local tests are not proof of visible Messenger Seen acceptance.
- CI run `50491391399` passed on Node.js 20 and 22 for predecessor commit `2b56550bdd86b004873d5c6508a33666941a7fac`. Beta.6 metadata/documentation commits still require a fresh exact-commit CI run.
- Incoming encrypted media callback attachment conversion is not complete. Original bytes are required for outgoing encrypted media; pre-uploaded plaintext IDs cannot be re-encrypted. Reply-to-media, sticker IDs, forwarding, mentions, and emoji/location metadata are not supported by this send route and fail explicitly. No plaintext fallback is used.
- Live Messenger outgoing-media acknowledgement, visible Seen acceptance, and full GoatBot acceptance remain pending. No npm publish, tag, GitHub release, or Railway deployment is claimed.


### AutoSeen persisted-toggle validation

- Tightened the GoatBot persisted AutoSeen reader: only an explicit JSON boolean `status: true` enables the bridge; explicit false disables it; null, arrays, primitives, missing/non-boolean status and malformed JSON fail closed. A missing file still leaves the FCA login option in control.
- Added regression cases for null, missing status, string status, array, primitive and malformed JSON to prevent accidental Seen receipts from ambiguous state.
- This is source/test coverage only; it does not establish visible Seen acceptance in Messenger.

### E2EE group AutoSeen bridge — source fix

**Reference reviewed:** `nirzon-islam/OmegA-Goatbot`, branch `fca/e2ee-inbox-fix`, `scripts/cmds/autoseen.js`, blob `060b95bdd67aba012dadaea281be5e9d41581960`. The command's `onChat` handler skips native E2EE events, so E2EE receipts must be dispatched by the FCA listener while respecting the same persisted `cache/autoseen.json` ON/OFF switch. The existing delayed queue in the bot remains unchanged and is not reused for native E2EE events.

**Confirmed gap:** OmegA-FCA's native E2EE inbox bridge rejected every `isGroup: true` message before callback dispatch. As a result, group E2EE messages never reached the FCA AutoSeen receipt dispatcher, even though the decrypted inbox diagnostics could show message receipt/decryption.

**Change on `investigation/autoseen/logout`:**
- The E2EE bridge now normalizes supported direct and group message thread IDs and forwards the group flag in the legacy FCA message event.
- Group sender identity is retained when available; a group event with a valid message ID and group thread ID can still be dispatched when sender ID is absent.
- The existing realtime listener applies the persisted AutoSeen ON/OFF toggle to group E2EE events and calls FCA `markAsRead(threadID, true)`; explicit OFF and invalid-toggle fail-closed behavior remain unchanged.
- Existing ordinary MQTT receipt handling and the GoatBot source/queue are unchanged.

**Regression coverage:** `test/e2ee-inbox-bridge.test.cjs` covers group normalization and callback delivery; `test/auto-receipts.test.cjs` covers the normalized group read-receipt call through the real listener.

**Validation boundary:** source and tests are committed. CI for this exact head and live Messenger-visible group Seen acceptance remain pending. A completed `markAsRead` transport call is not proof that Messenger visibly updated the group Seen state. No GoatBot source change, npm publish, deployment, or live account test was performed.



## Beta.7 candidate report — 2026-12-19

- Package candidate: `0.2.6-beta.7`; working branch: `investigation/autoseen/logout`.
- Beta.7 carries the E2EE group inbox bridge fix: supported group events now reach the FCA callback path with normalized thread ID and group identity; the existing direct-message path is retained.
- The FCA listener applies the GoatBot persisted AutoSeen ON/OFF state to E2EE group events. Explicit OFF and malformed/invalid toggle states do not dispatch a read receipt. The GoatBot command, source and delayed queue were not changed; native E2EE events do not reuse the bot's delayed queue.
- Regression coverage: `test/e2ee-inbox-bridge.test.cjs` checks group normalization and callback delivery; `test/auto-receipts.test.cjs` checks the real listener's normalized group read-receipt dispatch.
- Exact source/test head `1c1ff17ea5d6ea9fed689add6a31964315b01559` passed GitHub Actions run #1806 (`50506190095`) on Node.js 20 and 22. Both jobs passed build/tests, TypeScript, lint, package dry-run, security/dependency audit and SQLite native source build.
- The beta.7 version/lockfile/documentation metadata commit must receive a fresh CI run before publication. CI success does not prove Messenger-visible group Seen acceptance; that remains a live acceptance test.
- Carry-forward E2EE outgoing media limits remain: original bytes are required; pre-uploaded plaintext attachment IDs cannot be re-encrypted; incoming encrypted media callback conversion is not integrated; reply-to-media, sticker IDs, forwarding, mentions and emoji/location metadata remain unsupported by this send route and fail explicitly without plaintext fallback.
- Live outgoing-media acknowledgement, visible group Seen state and full GoatBot acceptance remain unverified.
- No npm publication, dist-tag change, Git tag/GitHub release, Railway deployment or GoatBot source change is included in beta.7 preparation.


### E2EE group Seen receipt transport parity — source correction

- Confirmed against AL-FCA `alaminnna/al-fca` `src/messaging/markAsRead.js`: direct `@msgr` JIDs are reduced to the numeric thread prefix, while group `@g.us` JIDs are preserved unchanged in the `/mark_thread` payload.
- OmegA-FCA's E2EE bridge continues exposing the numeric `threadID` to legacy callbacks and thread-cache consumers, but now retains the original E2EE JID separately as `e2eeThreadID` for read-receipt dispatch.
- Automatic E2EE read receipts use that original JID. The shared `markAsRead` normalizer strips `@msgr` only and no longer strips group `@g.us`, matching the AL-FCA transport contract without changing ordinary numeric group IDs or direct E2EE normalization.
- Regression tests assert that E2EE group AutoSeen dispatches `markAsRead("9876543210@g.us", true)` and that MQTT publishes the unchanged group JID. Existing direct E2EE receipts continue to use the numeric ID.
- Validation boundary: source parity and regression tests are not proof of Messenger-visible Seen. A fresh CI run and live group Seen acceptance are required. No release or deployment is included.


## Authoritative correction — E2EE group Seen receipt transport — 2026-12-19

This section supersedes the earlier E2EE group thread-ID normalization description above.

- The legacy FCA callback continues to receive the numeric group `threadID` for compatibility.
- The native E2EE bridge separately retains the original group JID (for example, `9876543210@g.us`) as `e2eeThreadID`.
- The E2EE automatic read-receipt dispatcher uses that original JID when calling `api.markAsRead`. The shared read command now strips `@msgr` for direct JIDs but preserves `@g.us` group JIDs in the `/mark_thread` payload, matching the reviewed AL-FCA `markAsRead` behavior.
- Regression tests verify the original group JID is passed to the receipt API and preserved in the MQTT payload. Direct E2EE normalization and numeric legacy callback IDs remain unchanged.
- Exact source commit `cf87f731af2a958ff3cb12909f3f0b28fde4d184` passed GitHub Actions run #1816 (`50509033576`) on Node.js 20 and 22, including build/tests, TypeScript, lint, package dry-run, security/dependency audit, and SQLite native source build.
- **Evidence boundary:** this is source and CI validation only. Messenger-visible Seen still requires authorized live acceptance; a successful local MQTT publish is not proof of server-side read state.
- No GoatBot source, command, queue, or delay was changed. No release or deployment is performed by this report.


## AutoSeen diagnostic logging — 2026-12-19

- Added structured runtime markers for decrypted E2EE inbox delivery, including direct/group classification and original native thread JID (message body and message ID are not logged).
- Added AutoSeen decision markers showing whether the GoatBot persisted toggle or FCA option controlled the decision, the resolved enabled state, and group/direct context.
- Added receipt dispatch and completion markers, including the thread JID, resolved/rejected result, and actionable error text. Missing thread IDs and unavailable read APIs are logged as explicit skip reasons.
- These markers distinguish: no E2EE inbox event, callback dispatch failure, AutoSeen disabled, missing `markAsRead`, receipt promise rejection, and a resolved FCA transport call. A resolved call confirms the client transport callback completed; it does not independently prove Messenger displayed Seen.
- Live confirmation requires a new inbound group message while this diagnostic build is deployed, then review of the corresponding `E2EE_INBOX_RECEIVED`, `AUTOSEEN_DECISION`, `AUTOSEEN_DISPATCH`, and `AUTOSEEN_RESULT` lines.


## Beta.9 candidate report — 2026-12-19

- Package candidate prepared as `0.2.6-beta.9` on `investigation/autoseen/logout`.
- Includes the existing E2EE group Seen receipt JID preservation and FCA-side persisted AutoSeen toggle bridge; no GoatBot source or command changes.
- Adds structured E2EE inbox and AutoSeen diagnostics: `E2EE_INBOX_RECEIVED`, `AUTOSEEN_DECISION`, `AUTOSEEN_DISPATCH`, `AUTOSEEN_RESULT`, and `AUTOSEEN_SKIP`. Message body/content and message ID are not logged.
- Corrects diagnostic logger typing and variable references.
- Source head `06f375bc7877d4e1c1d5adabaac9f5d59d95d155` passed Actions run `50512451094` on Node.js 20 and 22. Both jobs passed build/tests, TypeScript, lint, package dry-run, security/dependency audit, and SQLite native source build.
- Package version, lockfile, changelog, and this report are now prepared for beta.9. The exact metadata commit still needs its own fresh CI run.
- Runtime logs are needed to determine whether an E2EE event arrives, the AutoSeen toggle resolves ON, receipt dispatch occurs, and the transport resolves/rejects. A resolved transport call is not proof of Messenger-visible Seen.
- Live Messenger Seen acceptance and live Railway validation remain pending. No npm publication, dist-tag change, Git tag/GitHub release, Railway deployment, or GoatBot source change is included.


### Serial investigation — step 2c: markAsRead transport diagnostics

**Runtime evidence before change:** the latest inspected Railway deployment completed MQTT sequence initialization (`mqtt getSeqID done`) and emitted delivery receipts, but the queried log window contained no `MARK_READ`/`markAsRead` evidence and no `E2EE_INBOX_RECEIVED` marker. Older deployment logs did contain repeated MQTT broker connection-refused errors. The visible `AUTOSEEN_SKIP reason=disabled` lines came from FCA's own `autoMarkRead` option; they do not establish whether GoatBot's separate AutoSeen command called the public API.

**Change:** added low-risk diagnostics directly to the public `markAsRead` command. It now logs the normalized thread ID, requested read state, MQTT connected state, Page ID presence, selected transport, and resolved/rejected result. Transport errors are also passed to the existing FCA error logger. No message body or message content is logged. Existing Page HTTP/MQTT behavior, payloads, callback semantics, and GoatBot source are unchanged.

**Purpose:** the next runtime log can distinguish (a) GoatBot never calling `api.markAsRead`, (b) the command choosing the wrong transport, (c) MQTT being disconnected, and (d) the local publish/HTTP request failing. A resolved MQTT publish remains local transport evidence only, not proof of Messenger-visible Seen.

**Validation boundary:** source change committed; CI and live Messenger Seen acceptance must be checked separately. No release or deployment is performed here.


## Beta.10 candidate report — 2026-12-19

- Package candidate: `0.2.6-beta.10` on `investigation/autoseen/logout`.
- Adds structured diagnostics directly to public `markAsRead`: `MARK_READ_REQUEST` records the normalized thread ID, requested read state, MQTT connected state, and Page ID presence.
- `MARK_READ_RESULT` records the selected Page HTTP or MQTT transport and whether it resolved or rejected. Rejections include error information and are also sent through the existing FCA error logger.
- Existing transport behavior, payloads, callback semantics, and GoatBot source remain unchanged. Message body/content is not logged.
- The diagnostics are designed to separate a missing GoatBot API invocation from transport selection, disconnected MQTT, and local transport failure.
- A resolved local publish/HTTP operation is not proof of Messenger-visible Seen. The next acceptance step requires deploying the published candidate through the existing GoatBot runtime, sending a fresh inbound message, and inspecting both markers alongside the visible Messenger state.
- No npm publication, Git tag/GitHub release, Railway deployment, GoatBot source change, or live account acceptance is claimed by this candidate metadata.
### Serial investigation — step 2d: Facebook MQTT ACK fixed-header compatibility

**Reference comparison:** AL-FCA (`alaminnna/al-fca`, `src/mqtt/listenMqtt.js`) and independent FCA implementations carrying the same patch (including ST-FCA and Xrahat-BoT) normalize Facebook's non-standard MQTT fixed-header flags for CONNACK, PUBACK, SUBACK, UNSUBACK, and PINGRESP before passing packets to `mqtt-packet`. Our `src/transport/realtime/stream.ts` previously forwarded WebSocket payload bytes directly to the MQTT parser without this compatibility transform.

**Read-receipt API comparison:** AL-FCA and other inspected FCA implementations use the same MQTT `/mark_thread` topic and `{ threadID, mark: "read", state }` QoS 1 payload for normal user sessions. The inspected NethWs3/Nexus implementations also use the legacy `change_read_status.php` HTTP route for Page sessions. OmegA-FCA already selects its Page HTTP route when a Page ID is present and MQTT otherwise. This comparison did not identify a different read-receipt payload to substitute.

**Change:** added a frame-aware MQTT Transform to `src/transport/realtime/stream.ts`. It normalizes only the fixed-header flags for packet types whose flags must be zero, handles multiple packets per WebSocket message, buffers incomplete fixed headers/Remaining Length/body across chunks, preserves meaningful flags on other packet types, and reports malformed Remaining Length fields as stream errors. The transform is now placed between incoming WebSocket messages and the MQTT readable stream. Existing outbound write behavior, read-receipt topic/payload, callback API, E2EE routing, and GoatBot source are unchanged.

**Regression coverage:** `test/auto-receipts.test.cjs` now verifies fragmented PUBACK and SUBACK frames, multiple ACK/control frames in one chunk, and that PUBLISH/PUBREL flags are not modified.

**Evidence boundary:** this closes a concrete MQTT transport compatibility gap found by comparing AL-FCA and additional public FCA code. It does not by itself prove this was the sole cause of Messenger Seen not updating, nor does a local MQTT PUBACK prove Messenger applied the read state. Node.js 20/22 CI and a fresh live Messenger Seen acceptance test remain required. No npm publication, Git tag/release, Railway deployment, or GoatBot source change is included.


### Serial investigation — step 2d: Facebook MQTT ACK fixed-header compatibility

**Reference comparison:** AL-FCA, ST-FCA and Xrahat-BoT include an MQTT patch stream between the WebSocket input and MQTT parser. Their transform normalizes Facebook's non-standard reserved flag bits for ACK/control packet types. The inspected implementations also use the same `/mark_thread` topic and `{ threadID, mark: "read", state: true }` QoS 1 payload for ordinary user sessions; Page sessions use the legacy HTTP read-status route. No evidence justified replacing OmegA-FCA's existing read-receipt payload or transport selection.

**OmegA-FCA change:**

- Add a frame-aware transform for CONNACK, PUBACK, SUBACK, UNSUBACK and PINGRESP fixed headers.
- Buffer incomplete MQTT headers, Remaining Length fields and packet bodies across arbitrary WebSocket chunks; process multiple complete MQTT packets from one chunk.
- Preserve PUBLISH/PUBREL flags because those bits carry meaningful protocol semantics.
- Forward transform errors to the realtime stream and reject malformed Remaining Length encodings.
- Add regression tests for fragmented PUBACK bodies, fragmented SUBACK headers, multiple control frames, and preservation of PUBLISH/PUBREL flags.

**Commits:** `392852bec7d599b1af1d0412f2a4bcf282d0f7af`, `ac53f304bb451f6306ef70b3dab3b92191a79e3e`, `f6ec46f3de610692dad6171a21159102310c0022`, `b09af46b13a77e3033fa4b4787579defc63dd918`, `0558ea87f759816217b5f3b3f876ff39b9ce93f8`.

**CI evidence:** source/test head `0558ea87f759816217b5f3b3f876ff39b9ce93f8` passed GitHub Actions run `50517853195` on Node.js 20 and 22, including build/tests, TypeScript, lint, package dry-run, security/dependency audit, and SQLite native source build. The subsequent beta.11 metadata commit requires a fresh exact-commit CI run.

**Evidence boundary:** the transform fixes a verified MQTT parser compatibility gap; it does not prove Messenger server acceptance or visible Seen state. Live Messenger Seen acceptance remains pending. No GoatBot source, npm publication, tag, GitHub release or Railway deployment was changed.


### Serial investigation — step 2c: connection-scoped MQTT client GUID

**Source mismatch:** OmegA-FCA previously reused the login context clientId (Facebook HTML-derived, or a short random fallback) for both MQTT username field d and WebSocket URL parameter cid. The AL-FCA reference creates a fresh canonical UUID/GUID for each MQTT connection and uses the same value in both places.

**Change:** each listenMqtt connection attempt now generates a fresh UUID v4 and uses it consistently for MQTT username d and URL cid. The existing login/device identity fields ctx.clientId and ctx.clientID are not modified. Reconnect attempts naturally receive a new connection-scoped GUID. Added safe diagnostics for CONNACK acceptance/rejection and WebSocket close code/reason byte length; no cookie, token, account ID, URL query, GUID value or close-reason content is logged.

**Regression coverage:** added a focused test for UUID v4 format and uniqueness across connection attempts. The runtime wiring uses the generated value for both protocol locations.

**Evidence boundary:** this fixes a concrete mismatch against the inspected AL-FCA reference, and is a plausible explanation for the observed broker refusals. It is not yet a confirmed live root cause. CI and Messenger-visible Seen acceptance remain pending.

## Beta.12 candidate report — 2026-12-20

- Package candidate prepared as `0.2.6-beta.12` on `investigation/autoseen/logout`.
- Carries the connection-scoped MQTT UUID v4 correction: each MQTT connection attempt uses one fresh UUID consistently for username field `d` and WebSocket URL parameter `cid`; login-context device identity fields remain unchanged.
- Carries the frame-aware Facebook MQTT ACK/control packet compatibility transform and its fragmented/multiple-frame regression tests.
- Added a UUID format/uniqueness regression test and corrected the bundled-build test imports to use the package entry point.
- Source/test commit `a3f331b44cb32e35e179fe8479781b19ac0a799a` passed GitHub Actions run `50527695502` on Node.js 20 and 22. The Beta.12 metadata commit requires its own exact-head CI run.
- The connection GUID mismatch is a concrete source difference from the reviewed AL-FCA implementation and a plausible cause of the previously observed MQTT broker refusals, not a confirmed live root cause.
- Live MQTT stability and Messenger-visible Seen acceptance remain pending after deployment. A local publish promise resolving is not proof of server-side read state.
- No npm publication, Git tag/GitHub release, Railway deployment, or GoatBot source change is included.


## Serial investigation — AutoSeen path diagnostics across DM, group and E2EE — 2026-12-20

- GoatBot source remains unchanged. The existing connector behavior is preserved: ordinary DM/group AutoSeen remains owned by the GoatBot command queue; native E2EE events are skipped by that command and use the FCA E2EE inbox bridge, which reads the existing persisted AutoSeen toggle.
- Added `E2EE_INBOX_BRIDGE_ATTACH`, `E2EE_INBOX_BRIDGE_ATTACHED`, and `E2EE_INBOX_BRIDGE_UNAVAILABLE` markers so runtime logs distinguish an attached native inbox listener from a missing Messenger event API.
- Added safe E2EE event-stage markers for invalid payloads, callback self-listen skips, callback dispatch, and the existing decrypted inbox receive stage. No message body, message text, message ID, credentials, or encryption material is logged.
- Expanded `AUTOSEEN_DECISION` to report all incoming message paths (ordinary MQTT and native E2EE), including source toggle, enabled state, transport class, and direct/group classification. Existing dispatch/result markers continue to report the read API invocation and resolution/rejection.
- Added a regression assertion that ordinary MQTT group messages use the same AutoSeen receipt path as ordinary direct messages. Existing E2EE direct and group cases remain covered; the E2EE group test asserts exactly one read receipt and preserves the original `@g.us` JID.
- Validation boundary: these are diagnostic and source-level regression changes. They do not change GoatBot's queue/delay behavior or the `/mark_thread` payload. A resolved local publish remains insufficient proof of Messenger-visible Seen; a fresh inbound test on the deployed build is still required to correlate bridge attachment, inbox event, AutoSeen decision, dispatch, transport result, and the Messenger UI.
- No GoatBot source/lockfile edits, npm publication, Git tag/release, or Railway deployment are included.


## Beta.13 candidate report — 2026-12-20

- Package candidate: `0.2.6-beta.13` on `investigation/autoseen/logout`.
- Carries the DM/group/E2EE AutoSeen diagnostic work and the E2EE inbox callback event-type narrowing.
- The E2EE callback now accepts only `message` and `message_reply` events before reading message-specific fields, preventing the TypeScript mismatch found in the preceding CI run.
- Exact source/test head `8916eadf59e772f9cbc5a1b772c13c425ec38f83` passed GitHub Actions run `50532290832` (#1921) on Node.js 20 and 22.
- This version/lockfile/changelog/documentation metadata commit requires its own exact-head CI run before release validation.
- Live Messenger-visible Seen remains unverified. Acceptance must cover normal DM, regular group, E2EE DM, and E2EE group; local transport resolution alone is not proof of Seen.
- GoatBot source and lockfile remain unchanged. No npm publish, dist-tag update, Git tag/GitHub release, or Railway deployment is included.


### Serial investigation — MQTT region header parity — 2026-12-20

- Compared OmegA-FCA `connect-mqtt.ts` with AL-FCA `src/mqtt/listenMqtt.js`. AL-FCA sends the session region in the WebSocket `X-MSGR-Region` request header when present; OmegA-FCA previously included region in the MQTT URL but omitted this matching header.
- Added safe, validated region-header extraction and forwards `X-MSGR-Region` only for non-empty alphanumeric/hyphen region values. No cookies, session tokens, or message content are logged or changed.
- Added regression coverage for valid, empty, and header-injection region values.
- This is a concrete connection-setup parity correction. Existing live logs prove MQTT CONNACK, `/t_ms` sync responses, normal group event receipt, and QoS 1 publish callbacks on Beta 13; they do not prove Facebook applied read state. The region-header difference is not yet confirmed as the sole cause of Messenger-visible Seen failure.
- Node.js 20/22 CI and fresh live Seen acceptance remain pending. No GoatBot source, npm publication, tag/release, or Railway deployment is changed.

## MQTT WebSocket write integrity

- Batched MQTT writes are acknowledged only after every corresponding WebSocket send callback succeeds.
- WebSocket send errors are propagated to mqtt.js instead of being swallowed.
- A write attempted without an open WebSocket fails explicitly; it is never reported as successfully sent.
- Regression coverage exercises successful batched writes, asynchronous send failures, and offline writes.

## Beta.14 candidate report — 2026-12-20

- Package candidate: `0.2.6-beta.14` on `investigation/autoseen/logout`.
- Carries the MQTT WebSocket write-integrity correction: batched writes wait for all WebSocket send callbacks, asynchronous/synchronous send errors propagate to the MQTT writable stream, and writes without an open socket fail instead of being acknowledged silently.
- Regression coverage exercises successful batched writes, asynchronous send failure propagation, and writes attempted while the socket is unavailable.
- Exact Beta.14 metadata head `adbe6c08b9f59d8b36ec5e8216033d42a25af546` passed GitHub Actions run `50591807009` on Node.js 20 and 22.
- This is source, regression-test and CI validation. It does not establish that the transport defect was the sole cause of the reported Seen issue or that Messenger visibly accepted read receipts. Live acceptance for normal DM, regular group, E2EE DM and E2EE group remains pending.
- No npm publication, dist-tag change, Git tag/GitHub release, Railway deployment, or GoatBot source/lockfile change is included.

## MQTT read-receipt protocol parity follow-up — 2026-12-20

- Fresh Beta.14 Railway logs show ordinary group messages reaching the GoatBot read queue and markAsRead() publishing /mark_thread; the MQTT publish callback resolves, but that callback only confirms broker-level QoS acknowledgement and not Messenger-visible Seen.
- Compared the MQTT setup and sync queue against AL-FCA src/mqtt/listenMqtt.js. The /mark_thread topic and JSON payload already match AL-FCA exactly, so that payload was not changed.
- Corrected two concrete setup mismatches against AL-FCA: MQTT username aid is serialized as the string 219994525426954, and the initial sync queue uses sync_api_version: 10 with max_deltas_able_to_process: 1000 (rather than the divergent OmegA values).
- Completed the earlier WebSocket write-integrity correction: both single-packet _write and batched _writev now wait for WebSocket send callbacks and reject writes when the socket is unavailable. Previously only _writev had this protection; ordinary single-packet MQTT writes could still be silently acknowledged and dropped.
- Regression coverage now checks AL-FCA initial sync queue values, single and batched WebSocket success/error propagation, and rejection of offline writes.
- This is a source-level protocol-parity correction. Node.js 20/22 CI and live Messenger-visible acceptance for Inbox and Group are still required; neither a broker PUBACK nor a resolved local promise proves Seen was applied.
- GoatBot source and lockfile remain unchanged. No npm publication, tag/release, or Railway deployment is included.

## Additional MQTT handshake parity — 2026-12-20

- Removed /ls_req from the subscription list. AL-FCA subscribes to the receive topics but publishes outgoing LiveSync requests to /ls_req; subscribing to the request topic was an unnecessary divergence and could cause SUBACK rejection on a publish-only topic.
- Aligned the fallback MQTT User-Agent and Accept-Language headers with AL-FCA (the configured login User-Agent still takes precedence).
- Added a regression assertion that the MQTT subscription list matches AL-FCA and excludes /ls_req.
- These changes improve protocol parity but do not establish Messenger-visible Seen acceptance. CI and live Inbox/Group verification remain required.


## Seen diagnostic pipeline coverage — 2026-12-20

- Added stage-by-stage `SEEN_DIAG` markers for MQTT WebSocket connect/open/error, topic subscription and SUBACK validation, initial/resumed sync publishes, `/t_ms` response sequence/delta counts, inbound frame parsing, delta dispatch, and parser failures.
- Added message normalization/filter/callback stages for standard Inbox and Group events, plus E2EE inbox receipt/normalization stages.
- Added receipt evaluation, enabled/disabled/skip decisions, dispatch begin/resolved/rejected markers, selected read transport, Page HTTP request stages, and MQTT `/mark_thread` publish begin/resolved/failure markers.
- Logs contain stage names, safe thread identifiers, message category, protocol topic, counts, and error text only. Message body, message ID, cookies, tokens, encryption keys, and raw MQTT payloads are not logged.
- MQTT publish callback resolution is explicitly labeled as broker/local transport acknowledgement, not proof that Messenger displayed Seen.
- Regression tests assert receipt diagnostic evaluation and dispatch completion markers. Node.js 20/22 CI and live Inbox/Group log correlation remain required.
- No GoatBot source changes, npm publication, tag/release, or Railway deployment are included.

## Seen diagnostic build type-safety correction — 2026-12-20

- CI run 50603987505 failed during the declaration build on Node.js 20 and 22: the E2EE inbox normalizer declared its return type as the full `MqttEvent` union, then downstream diagnostic code accessed the message-only `isGroup` property. The union also includes non-message event variants such as `ReactionEvent`, which do not define `isGroup`.
- Corrected `normalizeMessengerE2EEInboxMessage` to return the precise `MessageEvent | null` type and cast the normalized message to `MessageEvent`. Its runtime payload and behavior are unchanged; the narrower type accurately represents the function's message-only output.
- Existing E2EE bridge tests cover both direct Inbox and Group normalization. Exact-commit CI validation is pending; no Seen acceptance, release, publication, or deployment is claimed.

## Beta.15 candidate report — 2026-12-20

- Package candidate: `0.2.6-beta.15` on `investigation/autoseen/logout`.
- Carries the complete Seen stage diagnostics across standard Inbox, Group, and native E2EE Inbox.
- Fixes the E2EE normalizer type mismatch by returning `MessageEvent | null`; runtime behavior and normalized payload remain unchanged.
- Source/test head `fa1a96418944baad6cf76d1d7f6b2b5fa234016a` passed GitHub Actions run `50604179069` (#1957) on Node.js 20 and 22. The Beta.15 metadata commit requires a fresh exact-head CI run.
- Live Messenger-visible Seen remains unverified; Inbox and Group acceptance must be tested after installing this candidate.
- No GoatBot source/lockfile changes, npm publication, dist-tag update, Git tag/release, or Railway deployment is included.


## GoatBot AutoSeen toggle parity — normal Inbox and Group — 2026-12-20

- Runtime logs showed ordinary MQTT `message` and `message_reply` events reaching the listener while FCA's own AutoSeen decision remained disabled, because the persisted GoatBot `scripts/cmds/cache/autoseen.json` switch was read only for native E2EE events.
- The listener now reads the existing GoatBot AutoSeen toggle for every incoming message event. When the file is present, its boolean status governs normal Inbox, Group, message_reply, and E2EE read-receipt dispatch; when absent, the existing FCA `autoMarkRead` option remains the fallback. Invalid or unreadable toggle data continues to fail closed.
- No GoatBot source or queue behavior is changed. The existing delayed GoatBot queue may still issue its own read call; the FCA path now also handles each incoming event directly when the persisted toggle is ON, preventing normal Inbox/Group from relying solely on the delayed queue.
- Added regression coverage for toggle OFF/ON across normal Inbox, message_reply, and Group events while the FCA option is false.
- Validation boundary: this source correction requires exact-head Node.js 20/22 CI and a fresh deployed Messenger acceptance test. A resolved MQTT publish remains broker-level evidence, not proof of Messenger-visible Seen.
