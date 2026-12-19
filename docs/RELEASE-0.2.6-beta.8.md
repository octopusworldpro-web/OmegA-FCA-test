# OmegA-FCA 0.2.6-beta.8 — validation and release gates

**Package version:** `0.2.6-beta.8`  
**Tag to use if approved:** `v0.2.6-beta.8`  
**Working branch:** `investigation/autoseen/logout`  
**Repository:** `octopusworldpro-web/OmegA-FCA-test`

## Candidate scope

Beta.8 carries the E2EE group Seen receipt transport correction. The bridge retains the original native group JID separately from the numeric legacy callback thread ID. E2EE AutoSeen uses the original `@g.us` JID, and the shared mark-read command preserves that JID in the MQTT `/mark_thread` payload. Direct `@msgr` normalization and legacy numeric callback IDs remain unchanged.

The candidate carries forward the Beta.7 E2EE group inbox bridge and persisted AutoSeen toggle behavior, plus the previous E2EE send/media work and documented limitations.

## Automated validation

Exact source commit `cf87f731af2a958ff3cb12909f3f0b28fde4d184` passed GitHub Actions run #1816 ([50509033576](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/50509033576)). Node.js 20 and Node.js 22 both passed build/tests, TypeScript, lint, package dry-run, security/dependency audit, and SQLite native source build.

This beta.8 metadata commit still requires its own exact-commit CI run before publication.

## Live acceptance and limitations

- Messenger-visible group Seen acceptance is not yet confirmed. Deploy the exact beta.8 artifact to an authorized test account and verify the sender sees the account's Seen state.
- CI and mocked regression tests do not prove Messenger server acceptance of the read receipt.
- GoatBot source, AutoSeen command, delayed queue and delay behavior are unchanged. Native E2EE receipts are handled by the FCA-side bridge.
- Existing E2EE outgoing/incoming media limitations documented in the changelog and compatibility contract remain.

## Publish and deploy boundary

This candidate preparation does not publish to npm, change dist-tags, create a Git tag/GitHub release, or deploy to Railway. After exact-commit CI is green, the operator can publish `@nirzon-islam/omega-fca@0.2.6-beta.8`, create tag `v0.2.6-beta.8`, deploy the intended artifact, and perform authorized live group Seen acceptance.
