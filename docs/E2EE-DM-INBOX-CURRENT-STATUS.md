# E2EE Direct Message Inbox — Current Investigation

**Status:** CAT response parser updated on a dedicated fix branch; downstream live DM stages remain unverified  
**Reviewed:** 2026-11-28  
**Fix branch:** `fix/e2ee-cat-response-normalization`  
**Base branch:** `investigation/e2ee-dm-inbox`  
**Base commit:** `cadb6fe3b1d37c385865ccf862611fe71025f965`  
**Deployed GoatBot branch:** `test/e2ee-inbox-0.2.4-beta`  
**Observed package:** `@nirzon-islam/omega-fca@0.2.4-beta.1`

## Runtime blocker

The latest inspected Railway deployment reached local E2EE identity bootstrap, then failed during Messenger CAT acquisition with `Messenger CAT request returned an unsupported response body`. The native Messenger Inbox transport was consequently unavailable. The earlier Signal-store `EISDIR` issue was not the current observed blocker.

## Source diagnosis

The previous CAT parser accepted raw JSON text and string wrappers but rejected an already-parsed GraphQL object. The login adapter also discarded the outer HTTP response metadata by returning `response.data ?? response.body ?? response`.

## Changes on this fix branch

- CAT parsing now accepts raw JSON text (including anti-JSON prefix), Buffer payloads, plain parsed GraphQL envelopes, and Axios-style HTTP response objects containing parsed or textual data.
- The login adapter now preserves the HTTP response envelope for the parser.
- CAT errors include only safe response metadata: response type, HTTP status, content type, and non-sensitive top-level key names. They do not include CAT, cookies, tokens, raw response bodies, GraphQL error messages, or message content.
- CAT tests cover raw text, parsed GraphQL objects, Axios parsed/text response bodies, GraphQL errors, malformed JSON, missing CAT, unsupported body, and missing fb_dtsg.

These are source changes and deterministic fixture tests only. They do not prove that Facebook's live response matches a particular shape or that CAT acquisition now succeeds against Facebook.

## Validation status

The changes are committed to the dedicated fix branch. GitHub Actions run [46153968813](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/46153968813) passed on Node.js 20 and 22: dependency/security audit, build and full tests (including CAT fixtures), TypeScript, lint, and package dry-run. This is automated fixture/CI evidence only; live Facebook CAT and Inbox acceptance remain unverified.

## Remaining verification sequence

1. Confirm CI on Node.js 20 and 22.
2. Deploy only after separate explicit authorization; capture sanitized live CAT response metadata.
3. Verify ICDC device registration and WA device ID.
4. Verify Noise WebSocket connection, handshake, and IQ acknowledgement.
5. Verify prekey publication acknowledgement and persisted state.
6. Verify inbound Noise message, recipient matching, Signal decrypt, and FCA callback.
7. Verify GoatBot command execution and exactly one encrypted `sendDirectText` reply.
8. Complete authorized live Messenger DM acceptance and normal MQTT regression checks.

Do not claim DM is working until the final live acceptance succeeds.

## GoatBot and security notes

The inspected GoatBot test branch contains E2EE-aware event handling and encrypted reply routing. Its runtime callback/command/reply stages remain unverified because the native Inbox transport fails before receiving events.

A previous review also identified session-cookie material and credential-like values in tracked GoatBot test-branch files. Treat any live values as exposed: revoke the Facebook session, rotate affected OAuth/Pastebin/database credentials, move secrets to Railway environment variables, and purge secret-bearing Git history. This fix branch does not change GoatBot or rotate credentials.

## Scope boundary

No npm version/dist-tag, GitHub release, Railway deployment, GoatBot branch, or production configuration is changed by this work. The original investigation branch remains unchanged; all implementation work is isolated to this fix branch.
