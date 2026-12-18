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

**Reference limitation:** the AutoSeen source was located in `nirzon-islam/OmegA-Goatbot` at commit `8c29850d9328a1fe89e4c4154eed4085078bfc43`. The specifically requested `fca-migration-cleanup` branch was not found in that repository during this check, so its full implementation has not yet been compared. Do not infer missing FCA behavior or make a code change until that branch and the current `markAsRead` implementation are verified.


### Current source trace (investigation only)

The current branch does attach `api.markAsRead` to the legacy public API. Its message-domain wrapper passes the first argument through as `threadID` and applies the outgoing-action limiter. The command then selects one of two transports:

- Page session: Mercury `change_read_status.php` with the thread ID in `ids[threadID]`.
- Non-page session: MQTT publish to `/mark_thread` with `{ threadID, mark: "read", state: true }`.

The MQTT path requires a listening MQTT client. The publish helper waits for the MQTT publish callback, but that alone is not proof that Messenger visibly accepted the read receipt. The page path checks a returned `error`; the MQTT path currently has no separate Messenger-level read acknowledgement in this command. These are source observations, not a confirmed root cause. Confirm the selected transport, actual thread ID, publish/HTTP result and live seen state before changing behavior.
