# OmegA Messenger — Android APK Project

## Project goal

Build a standalone Android application named **OmegA Messenger** that provides a Messenger-style interface and uses the FCA implementation in this repository as its messaging integration layer.

The Android app must be independently installable as an APK. A GoatBot runtime is not a required part of the mobile app.

## Source and branch policy

- Repository: `octopusworldpro-web/OmegA-FCA-test`
- Working branch: `messenger`
- Base branch: `investigation/autoseen/logout`
- Do not commit Android-app work to `main` or unrelated branches.
- Preserve existing FCA behavior and source files. Do not remove or rewrite FCA implementation files as part of Android documentation work.
- Verify the repository tree and current implementation before changing or deleting existing documentation.

## Product scope

### Core application
- Native Android application with a Messenger-inspired chat-list and conversation UI.
- Manual, user-initiated Facebook authentication using a supported and secure login/session flow.
- Persistent session handling with secure local storage; never store plaintext passwords.
- Account identity and session validation feedback.
- Conversation list, message history, and individual conversation screen.

### Messaging and connectivity
- Integrate the repository's FCA login, session, MQTT/realtime, and message APIs where they are verified to work.
- Reconnect and recover sessions after network interruptions.
- Display message states only when the underlying FCA events or responses reliably confirm them.
- Handle login expiry and recoverable connection errors without silently losing user data.

### Attachments and notifications
- Plan support for image, video, and file attachments.
- Verify upload, send, receive, and download behavior independently before marking each media type supported.
- Add Android notifications with appropriate user permission handling.
- Treat E2EE and encrypted attachment support as unverified until implementation and interoperability tests prove it.

### Groups
- Display group conversations and participant information when supported by the FCA source.
- Verify group send/receive and metadata behavior before claiming full group support.

## Architecture (target)

1. **Android UI** — screens, navigation, chat list, conversation view, attachment picker, and settings.
2. **Application layer** — authentication state, conversation state, message orchestration, and notification coordination.
3. **FCA integration layer** — a narrow adapter around verified FCA APIs; keep platform-specific code out of the Android UI.
4. **Session store** — encrypted storage for supported session material and non-secret preferences.
5. **Realtime layer** — connection lifecycle, event dispatch, retry/backoff, and session recovery.
6. **Test layer** — unit, integration, and device-level tests.

Initial scaffold decision: native Kotlin Android app, Gradle Kotlin DSL, application ID `com.omega.messenger`, min SDK 26, compile/target SDK 35, and JDK 17. Product direction confirmed: the app must be self-contained on the device, with no required Railway/remote bot service. The existing FCA package is Node.js and cannot be imported directly into the Android JVM. An on-device Node.js runtime compatible with the package's Node.js >=20 requirement, plus Android-compatible native dependencies (including SQLite and Signal), must be built and validated. Do not substitute the older Node.js mobile runtime without proving compatibility. The app must not collect credentials until that integration exists.

## Security and platform constraints

- Never ask users to paste passwords into logs, diagnostics, or issue reports.
- Do not log cookies, access tokens, AppState values, or other session secrets.
- Use Android encrypted storage and restrict exported components.
- Request only permissions required by implemented features.
- Clearly communicate login failures, expired sessions, and unsupported operations.
- Confirm that the chosen Facebook login/session method is permitted and technically supported. Do not imply official Meta API access or platform approval without evidence.

## Implementation milestones

1. Inspect the existing repository, FCA entry points, dependencies, and tests.
2. Confirm the branch base and document the verified FCA capabilities and limitations.
3. Choose the Android stack and establish the application scaffold. **Initial scaffold is now present** under `android/`.
4. Implement secure login and session validation.
5. Implement the chat list and conversation UI.
6. Integrate realtime events, send/receive, reconnect, and session recovery.
7. Add and test attachments, group conversations, and notifications where supported.
8. Add automated tests and run them on supported Node.js/Android environments.
9. Build a debug APK and perform install/login/send/receive acceptance tests on a real device.
10. Prepare a signed release APK only after acceptance tests pass.

## APK build and release checklist

- [ ] Android project and Gradle configuration are present and reproducible.
- [ ] Build tools and SDK versions are recorded.
- [ ] Debug APK builds successfully.
- [ ] APK installs and launches on a supported Android device.
- [ ] Login, session persistence, logout, and expired-session recovery are tested.
- [ ] Message send and receive are tested with real accounts where permitted.
- [ ] Realtime reconnect behavior is tested.
- [ ] Each claimed attachment type is tested end to end.
- [ ] Notifications and runtime permissions are tested.
- [ ] No secrets are present in source, logs, or APK resources.
- [ ] Automated tests and build results are recorded.
- [ ] Release signing and versioning are configured.
- [ ] APK artifact checksum and release notes are recorded.

## Capability status

No feature in this document is considered implemented merely because it is listed here. Record each feature as **Planned**, **In progress**, **Verified**, or **Blocked**, and attach the relevant source path, test, or build evidence before changing its status to Verified.

## Current status

- Branch `messenger` was recreated from `investigation/autoseen/logout`.
- This document defines the Android APK project scope.
- Native Android scaffold created under `android/` (Kotlin, Gradle Kotlin DSL).
- Initial Messenger-inspired chat home UI added (header, search presentation, story row, conversation placeholders and bottom navigation). These are presentation placeholders only; they are not connected to Facebook or live chat data.
- User confirmed the target architecture: FCA/runtime and app functionality must be embedded in the APK; no external Railway service should be required.
- GitHub Actions workflow `.github/workflows/android-apk.yml` added to build a debug APK and upload it as a 14-day artifact.
- Existing FCA CI workflow updated to include branch `messenger` for regression checks.
- Android CI run #3 succeeded and uploaded `omega-messenger-debug-apk`; debug APK build is verified by GitHub Actions. Device installation and live account acceptance remain untested.
- Embedded Node.js 24 JNI runtime bootstrap and emulator smoke are now present as an integration spike; the candidate runtime is a third-party pre-release and CI verification is pending. Facebook login, production FCA adapter, encrypted session store, live MQTT, chat history, send/receive, attachments, and real-device acceptance are not implemented yet.

## Repository and CI audit — 2026-12-19

- The FCA package metadata declares Node.js `>=20.0.0` and includes native-sensitive dependencies `@signalapp/libsignal-client` and `sqlite3`, as well as MQTT and HTTP transport packages. The public FCA entry point exports login, session validation, MQTT/realtime, message, thread, attachment, and E2EE APIs. These exports establish source-level capabilities, not Android runtime compatibility.
- The Android app currently contains only a native Kotlin presentation shell. The search control is non-interactive, and the displayed conversations/stories are hard-coded UI placeholders. No account data is loaded and no messages are sent or received.
- Android CI run #2 failed in `android-actions/setup-android@v3`: its setup attempted `sdkmanager tools`, and the runner reported `Warning: Failed to find package 'tools'`. Gradle and APK compilation were skipped; no artifact was produced.
- Commit `21d95cb4fa82407ec0db9db59510df8947c953d5` removes that obsolete setup action and configures the runner's preinstalled Android SDK command-line tools directly. Android CI run #3 was queued after this fix; its result must be checked before declaring the workflow repaired.
- FCA CI run #1813 completed successfully after the documentation audit commit. This verifies the repository's FCA CI suite for that commit, not Android runtime compatibility.
- A Node.js 24.22.1-0 mobile runtime candidate and JNI startup spike have been added. This is a third-party pre-release candidate, not production-verified. The runtime smoke must pass on an emulator and physical device. SQLite/Sequelize and Signal Node-addon compatibility remain separate blockers; do not collect login credentials or advertise live messaging until these dependencies and the security boundary are implemented and tested. See `docs/ANDROID-RUNTIME-COMPATIBILITY.md`.

## Embedded runtime integration spike — 2026-12-20

- Added a JNI bridge that starts Node on a dedicated background thread; it does not run Node on the Android UI thread.
- Added a Node bootstrap health server bound to loopback and a private status file. It reports runtime versions and built-in SQLite availability without exposing account credentials or cookies.
- Android CI now downloads the full Node.js 24.22.1-0 mobile archive, verifies its SHA-256, packages `arm64-v8a` and `x86_64` libraries, builds with NDK 27.3, and attempts an API 35 emulator boot smoke.
- This mobile runtime is a third-party pre-release candidate. It is not accepted as a production dependency until provenance/security review and device validation.
- SQLite/Sequelize compatibility, Signal E2EE integration, FCA-to-Kotlin bridge, login, realtime messaging, media, notifications, and release signing remain incomplete.
- Detailed compatibility findings and the exact smoke contract: [ANDROID-RUNTIME-COMPATIBILITY.md](ANDROID-RUNTIME-COMPATIBILITY.md).

## Verified implementation state

| Area | State | Evidence |
|---|---|---|
| Android project scaffold | Present | `android/app/build.gradle.kts`, `AndroidManifest.xml` |
| Messenger-inspired chat home | Presentation only | `MainActivity.kt`; hard-coded placeholders |
| FCA API source | Present in repository | `src/index.ts` exports auth, MQTT, messages, threads, attachments and E2EE APIs |
| On-device Node.js >=20 runtime | In progress; CI pending | Node 24.22.1-0 candidate, JNI bridge and emulator smoke workflow; `docs/ANDROID-RUNTIME-COMPATIBILITY.md` |
| Android SQLite / Sequelize and Signal integration | Blocked / not implemented | `node:sqlite` does not directly replace Sequelize's `sqlite3` driver; Signal Node addon has no published Android binary. See runtime compatibility audit. |
| Facebook login and secure session store | Not implemented | No login UI or encrypted session integration |
| Live chat, receipts, attachments, groups, notifications | Not implemented in Android app | No app-to-FCA adapter or end-to-end tests |
| Debug APK | CI build verified | Android CI run #3 succeeded; APK SHA-256 `c009a0f86e40e397ac2e24599d5a06815ae0b5290e81f70d06eb9d7c0d384cdc` |
