# OmegA-FCA Provenance and Security Review

Review date: 2026-12-29  
Review branch: `investigation/independent-architecture`  
Base requested by maintainer: `investigation/autoseen/logout`

## Scope and evidence

This is an evidence-based review of the checked-out OmegA-FCA branch and the publicly documented upstream project. It is **not** a declaration that the entire project has been clean-room rewritten, nor a byte-for-byte source comparison.

The repository's `NOTICE` explicitly states that OmegA-FCA contains source derived from Dongdev FCA project version 4.0.2 and that the applicable Apache-2.0 notices are retained for that component. Keep that notice and the upstream license/copyright notices while any derived material remains.

Upstream references:
- Repository: https://github.com/dongp06/fca-unofficial
- Upstream README: https://github.com/dongp06/fca-unofficial/blob/main/README.md
- Upstream history includes the v4.0.0 TypeScript rewrite and v4.0.1–4.0.2 compatibility fixes: https://github.com/dongp06/fca-unofficial/commits/main. GitHub marks this repository archived (May 9, 2026); the GitHub API content endpoint currently responds with a repository-moved redirect, so a complete exact v4.0.2 source snapshot could not be retrieved through the connected repository interface.

## OmegA-FCA branch facts inspected

- Package: `@nirzon-islam/omega-fca`, version `0.2.6-beta.15`.
- TypeScript source is built with tsup; Node.js engine requirement is >=20.
- The package declares AGPL-3.0-or-later and separately retains upstream/third-party notices in `NOTICE`.
- The package includes extensive compatibility, authentication, reconnect, API-parity, E2EE and messaging tests in its test script.
- The source tree includes OmegA-specific authentication/configuration, session validation/backup, MQTT integration, compatibility facades, remote client and E2EE integration. Their presence alone does not establish independent authorship of every line.

## Authentication and credential-flow review

### Current OmegA default behavior

In `src/core/config.ts`, the defaults inspected on this branch are:
- `autoLogin: false`
- `apiServer: ""`
- update checking and automatic installation disabled
- remote control disabled with an empty URL

In `src/core/auth-helpers.ts`, external credential login refuses to proceed unless an API base URL is explicitly configured. It requires HTTPS, rejects embedded URL credentials, and disables redirects for the request. This is materially safer than silently forwarding credentials to a hard-coded third-party host.

### Required follow-up

- `src/core/login-helper.impl.ts` originally contained stale Vietnamese JSDoc describing `https://minhdong.site` as the default API endpoint. This review corrected that comment to state that a trusted HTTPS endpoint is optional and disabled unless explicitly configured. The runtime implementation continues to delegate to the guarded `createAuthCore` path.
- Keep external credential login opt-in. Do not add a default third-party endpoint.
- Review any user-supplied API endpoint as a trusted credential processor; HTTPS alone does not make the operator trustworthy.
- Added `test/external-auth-provider-security.test.cjs` and wired it into `npm test`. It covers the no-endpoint no-request guarantee, HTTP and embedded-credential rejection, redirect refusal, 2FA/password log redaction, legacy Dongdev host removal, updater package migration, and preservation of explicit operator-controlled HTTPS configuration. This suite is committed but has not yet been executed in a verified CI run.
- Ensure passwords, raw 2FA seeds, cookies and access tokens are never logged.

## Remote client and updater

- `src/remote/remoteClient.ts` returns without connecting unless remote control is enabled and a URL is configured. The hello payload contains user ID, region and package version; a configured bearer token is sent in the WebSocket handshake. This review now requires WSS for public endpoints and rejects embedded URL credentials. Unauthenticated loopback WS (`localhost`, `127.0.0.1`, `::1`) remains available for local development; token-authenticated loopback WS is rejected. The inbound protocol only emits `remoteStop`, `remoteBroadcast`, and `remoteMessage` events; it does not directly execute API commands in this module.
- `src/core/update-check.ts` defaults update checking and installation to false. If enabled, installation invokes npm through `execFile`; keep it disabled by default and do not add mutable fallback Git URLs or implicit self-updates.

## Reference implementation boundary

The EryXen FCA reference located during this review (`akashxback/fca-eryxenx`) describes itself as a fork of `@dongdev/fca-unofficial` v3.0.31 and credits DongDev as the original author. Its package metadata and README confirm that lineage. It is therefore useful as a behavioral/API compatibility reference (consistent with the project workflow), but it is **not** a clean-room or independent-origin source to copy from. Reference: https://github.com/akashxback/fca-eryxenx

## Upstream security advisory

OSV record MAL-2026-21845 / GHSA-9x74-jqxc-vx35 reports malicious credential-forwarding behavior in affected `@dongdev/fca-unofficial` releases, including 4.0.2. The advisory describes email, password and optional Base32 2FA seed being sent to an author-operated API endpoint in affected upstream code. This is an upstream package finding; it must **not** be represented as proof that the current OmegA branch has the same default behavior. The OmegA config and auth guard inspected above differ in the relevant default/guard behavior.

Advisory: https://osv.dev/vulnerability/MAL-2026-21845  
Related GHSA: https://github.com/advisories/GHSA-9x74-jqxc-vx35

## Provenance and architecture conclusion

1. The existing `NOTICE` acknowledges a derived Dongdev 4.0.2 component. Attribution must remain until a documented, evidence-backed replacement removes the relevant derived material.
2. OmegA-specific integrations and features are visible in the current architecture, but this review did not establish line-level authorship for the complete source tree.
3. A true clean-room replacement requires a complete file inventory, exact upstream v4.0.2 source snapshot, file-by-file provenance mapping, API/behavior contract tests, and independent implementations reviewed against those contracts.
4. Do not rename symbols, rearrange files, strip comments/notices, or cosmetically alter code to defeat similarity checks. Those actions do not create independent authorship and can damage compliance.
5. Preserve FCA compatibility, login/session behavior, MQTT, E2EE, and existing tests during any future replacement. Replace only files confirmed as derived, in small reviewable stages, and retain license obligations for any remaining upstream-derived material.

## Verification status

- Branch and package metadata inspected.
- NOTICE and relevant authentication/configuration/remote/updater files inspected.
- Public upstream repository and advisory located.
- Corrected the stale external-login endpoint comment in `src/core/login-helper.impl.ts`.
- Added an external credential-provider and remote-transport security regression suite and included it in `npm test`.
- Remote-control transport now rejects public plaintext WebSockets and URL-embedded credentials; WSS is required except unauthenticated loopback development sockets.
- Synchronized README branch/package-version metadata for this work branch.
- The branch is based directly on `investigation/autoseen/logout` with no divergence behind that base; its changes include the audit, README/security documentation updates, authentication comment correction, package test-script update, WSS remote-control hardening, and regression tests.
- No full clean-room replacement was performed. The exact Dongdev v4.0.2 source snapshot could not be retrieved via the connected GitHub interface, and EryXen is itself a Dongdev-derived fork. A full source-to-source provenance matrix and independent replacement therefore remain unverified.
- No successful build, typecheck, lint, full test, or package dry-run result has yet been verified for the latest commit. Do not report the suite as passing.
