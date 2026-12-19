# OmegA-FCA 0.2.6-beta.7 — validation and release gates

**Package version:** `0.2.6-beta.7`  
**Working branch:** `investigation/autoseen/logout`  
**Repository:** `octopusworldpro-web/OmegA-FCA-test`

## Candidate scope

Beta.7 carries the E2EE group inbox bridge and AutoSeen dispatch fix. Supported native E2EE group events are normalized and delivered to the legacy FCA callback path. The FCA listener applies the existing persisted GoatBot AutoSeen ON/OFF state; malformed or invalid state fails closed. The GoatBot repository, command, cache file and delayed queue are not modified.

The candidate also carries forward beta.6 E2EE outgoing media routing and stream-chunk normalization.

## Automated validation

The exact source/test head `1c1ff17ea5d6ea9fed689add6a31964315b01559` passed GitHub Actions run [50506190095](https://github.com/octopusworldpro-web/OmegA-FCA-test/actions/runs/50506190095). Node.js 20 and Node.js 22 both passed build/tests, TypeScript, lint, package dry-run, security/dependency audit and SQLite native source build.

**A fresh CI run for the exact beta.7 metadata commit is mandatory.** The source/test CI run does not validate the later version and documentation changes.

## Known limitations and live acceptance

- CI and local regression tests do not prove that Messenger visibly marks a group Seen. Authorized live group Seen acceptance is still required.
- The native E2EE route does not reuse the GoatBot delayed AutoSeen queue.
- Incoming encrypted media conversion into the legacy callback attachment shape is not integrated.
- Outgoing encrypted media requires original attachment bytes; pre-uploaded plaintext attachment IDs cannot be re-encrypted.
- Reply-to-media, sticker IDs, forwarding, mentions and emoji/location metadata remain unsupported by this E2EE send route and return explicit errors without plaintext fallback.
- Live outgoing media acknowledgement and full GoatBot acceptance remain unverified.

## Publish and deploy boundary

This candidate preparation does not publish to npm, alter dist-tags, create a Git tag/GitHub release, or deploy to Railway. After the exact beta.7 commit's CI is green, review the package contents and release metadata. Create/publish the matching `v0.2.6-beta.7` release only when ready; then deploy the intended artifact and perform authorized live acceptance tests.
