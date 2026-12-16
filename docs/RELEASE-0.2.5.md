# OmegA-FCA 0.2.5 — Stable Release Preparation

**Branch:** `investigation/autoseen/logout`  
**Candidate version:** `0.2.5`  
**Preparation status:** metadata and documentation staged; branch-tip CI and live acceptance still required.

## Included source candidate

This release candidate carries forward the beta.4 source changes:

- Isolate the CookieJar for each FCA login attempt and export `createCookieJar()`.
- Keep transient sequence-bootstrap transport failures on the reconnect path rather than classifying them as definitive authentication rejection.
- Centralize definitive Facebook authentication-failure classification across MQTT, sequence bootstrap, and guarded HTTP handling.
- Stop stale session snapshot/retry work after definitive authentication rejection.
- Preserve safe MQTT force-cycle gating during initial synchronization and reconnect.
- Keep the Node.js 20/22 compatibility backport for node-gyp 12 with tar 8.0.5.

No new runtime/source-code behavior is introduced by this stable metadata preparation.

## Automated validation evidence

The beta.4 source candidate passed GitHub Actions run [49746107589](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/49746107589) on Node.js 20 and 22, including dependency installation, compatibility backport, build, full test suite, TypeScript, lint, npm package dry-run, the configured `npm audit --audit-level=high` gate, and forced SQLite native source rebuild.

**Required before publication:** the new stable-version commit must complete a fresh branch-tip CI run on both Node.js 20 and 22. A prior beta CI run is not a substitute for validating the stable metadata commit.

The configured audit threshold reports high/critical findings; passing it does not mean there are no low/moderate advisories.

## Outstanding live acceptance

These items are not established by unit tests or CI:

- Authorized Facebook login and session persistence.
- Sustained MQTT connection and reconnect/recovery behavior.
- OmegA-GoatBot runtime compatibility/acceptance.
- A 24-hour authorized Staging stability soak.
- Review of runtime logs for unexpected logout, stale session retries, or authentication misclassification.

Do not describe the package as production-verified until these checks have evidence.

## Publish boundary and operator sequence

1. Review the stable-version diff and wait for the fresh Node.js 20/22 branch-tip CI run to pass.
2. Complete and record the authorized Staging/live acceptance checks above.
3. Confirm the exact npm registry state and package contents immediately before publication.
4. When the operator explicitly approves publication, create the `v0.2.5` tag. **The repository's publish workflow is configured to run on matching version-tag pushes and can publish to npm automatically.**
5. Verify the npm version and `latest` dist-tag after the workflow succeeds; then create the GitHub release if desired.

This preparation commit does not create a tag or GitHub release, publish to npm, change npm dist-tags, deploy to Railway, or modify GoatBot source.
