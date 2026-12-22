# OmegA Messenger — Cumulative Beta What's New

This file is the running record of user-visible changes made after the latest verified Stable release. It is the source for the next Stable release's What's New notes.

## Release baseline

- Latest verified Stable: **0.1.4**
- Stable tag: `v0.1.4`
- Stable release manifest: [latest-stable.json](https://github.com/nirzon-islam/OmegA-Messenger-Releases/blob/main/latest-stable.json)
- Next planned Beta: **0.1.5-beta.448** (planned, not yet published)

### Included in Stable 0.1.4

These notes are already part of the Stable 0.1.4 manifest and are recorded here only to document the baseline. Do not duplicate them as pending changes for the next Stable release.

- Replaced the legacy update progress dialog with a Messenger-style download panel.
- Added a confirmed Cancel action that stops the active APK download; Hide keeps the download running.

## Pending changes for the next Stable release

### Beta work after Stable 0.1.4

- **[FIX] Unsent-message history preservation:** Keep the last locally cached original message content when an unsend event is reconciled with refreshed conversation history. Preserve available text, attachments, reply context, and reactions instead of replacing them with the generic unsent placeholder.
- **[FIX] Placeholder-safe merge:** Do not mistake an existing “This message was unsent” or “This message was deleted” placeholder for original message content during reconciliation.
- **[FIX] Single-conversation Seen receipt:** Send the read receipt after the selected conversation's message history loads successfully; verify the bridge response, record failures in the app debug log, retry transient failures up to two times, and stop retrying when the user leaves that conversation.
- **[IMPROVEMENT] Messenger-style message pop-ups:** Raise background incoming-message notifications to Android high importance so supported devices can show heads-up alerts, while keeping the existing inline Quick Reply action.
- **[UI] Premium app-wide buttons:** Refresh the shared action-button style with refined graphite surfaces in dark mode and blue-accent surfaces in light mode, plus cleaner spacing, rounded geometry, subtle borders, and restrained elevation. Existing button actions and special destructive-button colors remain unchanged.

## Maintenance rules

1. After every Beta code update, append its user-visible changes here under a new dated or versioned entry. Do not overwrite earlier Beta entries.
2. Keep the changes concise and user-facing; omit internal implementation details unless they explain a user-visible fix.
3. Include only changes actually committed to the Android `messenger` branch. Do not claim an item is built, tested, or released without evidence.
4. Keep all pending entries until a Stable release is published and its `latest-stable.json` manifest is verified.
5. When Stable is published, move the accumulated pending entries into the Stable release notes, update the baseline at the top, and start a fresh pending section for changes after that Stable release.
6. Beta release notes may contain only the changes for that Beta update; this cumulative file must retain the full set of changes waiting for Stable.
