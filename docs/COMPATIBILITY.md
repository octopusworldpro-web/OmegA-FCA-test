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
