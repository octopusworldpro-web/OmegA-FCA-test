# OmegA-FCA

An unofficial Node.js Facebook Messenger client with an FCA-style compatibility API, designed for the OmegA Bot ecosystem.

> **Current source snapshot:** `@nirzon-islam/omega-fca@0.2.6-beta.15`  
> **Working branch:** `investigation/independent-architecture`  
> **Runtime:** Node.js 20 or newer  
> **License:** AGPL-3.0-or-later

This is a beta package. A successful build or automated test run does not prove that Facebook will accept a session, private API request, MQTT connection, or Messenger E2EE operation. Use only accounts and sessions you own or are authorized to operate.

## Installation

```bash
npm install @nirzon-islam/omega-fca
```

For local development:

```bash
git clone https://github.com/octopusworldpro-web/OmegA-FCA-test.git
cd OmegA-FCA-test
npm ci
npm run build
```

## Quick start

### Classic FCA callback API

```js
const login = require("@nirzon-islam/omega-fca");

login(
  { appState: require("./appstate.json") },
  { listenEvents: true, autoReconnect: true },
  (error, api) => {
    if (error) {
      console.error("Login failed:", error.message);
      return;
    }

    api.listenMqtt((listenError, event) => {
      if (listenError) {
        console.error("Listener error:", listenError.message);
        return;
      }

      if (event?.type === "message") {
        console.log("Message event received");
      }
    });
  }
);
```

### Promise API

```js
const { loginAsync } = require("@nirzon-islam/omega-fca");

const context = await loginAsync({
  appState: require("./appstate.json")
});

const api = context.api;
```

Keep session files outside version control. Never print cookies or AppState values.

## Capability areas

- Session-based authentication and validation.
- Classic FCA callback API and Promise-based login.
- MQTT listener, reconnect handling, middleware and outgoing-action scheduling.
- Message, thread, group, user and account operations.
- Humanizer middleware with configurable delay and cooldown.
- Optional Signal-based E2EE runtime and native Messenger transport integration.
- CommonJS, ESM and TypeScript declaration entry points.

A method being present in the package does not guarantee that the corresponding private Facebook endpoint is currently available or accepted.

## E2EE status and limits

E2EE is optional and separate from ordinary FCA login. The E2EE bootstrap loads `@signalapp/libsignal-client` from the installed FCA package context, creates account-isolated local state, and initializes the Signal runtime. E2EE initialization errors must not prevent ordinary FCA login from succeeding.

The source includes Messenger Noise transport, peer/device handling, encrypted direct and group messaging, Inbox event bridging, and media-related paths. Recorded runtime evidence has shown incoming encrypted messages successfully decrypted. Outgoing send acceptance must be checked against the latest authorized live run; a prior Noise WebSocket disconnect was observed, so source tests alone are not enough to declare outgoing E2EE verified.

Do not disable E2EE merely to hide a transport failure, and do not silently fall back to plaintext for an E2EE message.

## Security and session handling

- Facebook checkpoints and security challenges are stop conditions; the account owner must resolve them.
- Do not bypass challenges or retry credentials indefinitely.
- Keep account sessions and E2EE storage isolated.
- Do not commit `appstate.json`, `account.txt`, cookies, passwords, 2FA seeds, API keys, or populated configuration files.
- Keep runtime secrets out of logs and issue reports.
- Treat network failures, authentication rejection, and session expiry as distinct conditions.

## Development and validation

The exact scripts are defined in `package.json`:

```bash
npm ci
npm test
npm run lint
npm run typecheck
npm run build
npm pack --dry-run
```

CI validates the exact commit on its configured Node.js matrix. Always inspect the workflow result for the commit being reviewed; do not reuse an earlier run as evidence for a newer commit. Local tests and CI do not replace authorized Facebook/Messenger integration testing.

## Documentation

- [Documentation index](docs/README.md)
- [API and compatibility](docs/API.md)
- [Architecture and E2EE boundaries](docs/ARCHITECTURE.md)
- [Authentication and sessions](docs/AUTHENTICATION.md)
- [Humanizer configuration](docs/HUMANIZER-CONFIG.md)
- [Project-owned compatibility contract](docs/COMPATIBILITY.md)
- [0.2.6-beta.8 validation and release gates](docs/RELEASE-0.2.6-beta.8.md)
- [Historical logout investigation](docs/LOGOUT-INVESTIGATION.md)
- [Changelog](CHANGELOG.md)
- [Security policy](SECURITY.md)

## Project status

The current package metadata is beta.15. Publication, GitHub release creation, npm dist-tag changes, and Railway deployment are separate operations and must not be inferred from a documentation update or a successful CI run. Check the exact repository branch, commit, workflow, registry state and deployment before reporting any of those actions complete.
