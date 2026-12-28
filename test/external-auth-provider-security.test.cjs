"use strict";

const assert = require("node:assert/strict");
const fca = require("../dist/index.js");

async function run() {
  let requests = [];
  const logs = [];
  const auth = fca.createAuthCore({
    config: { apiServer: "", apiKey: "" },
    logger: (message) => logs.push(String(message)),
    axiosBase: async (request) => {
      requests.push(request);
      return { status: 302, data: { message: "redirect rejected" } };
    }
  });

  const disabled = await auth.loginViaAPI("user@example.com", "secret-password", "BASE32SECRET");
  assert.equal(disabled.ok, false);
  assert.match(disabled.message, /disabled/i);
  assert.equal(requests.length, 0, "must not send credentials without an explicitly configured endpoint");

  const insecure = await auth.loginViaAPI(
    "user@example.com",
    "secret-password",
    null,
    "http://untrusted.example"
  );
  assert.equal(insecure.ok, false);
  assert.match(insecure.message, /HTTPS/i);
  assert.equal(requests.length, 0, "must reject plaintext HTTP before making a request");

  const embeddedCredentials = await auth.loginViaAPI(
    "user@example.com",
    "secret-password",
    null,
    "https://name:password@trusted.example"
  );
  assert.equal(embeddedCredentials.ok, false);
  assert.equal(requests.length, 0, "must reject credentials embedded in the endpoint URL");

  const redirected = await auth.loginViaAPI(
    "user@example.com",
    "secret-password",
    " BASE32 SECRET ",
    "https://trusted.example/base/"
  );
  assert.equal(redirected.ok, false);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].url, "https://trusted.example/base/api/v1/facebook/login_ios");
  assert.equal(requests[0].maxRedirects, 0, "credential POST must not follow redirects");
  assert.equal(requests[0].data.twoFactor, "BASE32SECRET");
  assert.equal(logs.some((line) => line.includes("secret-password") || line.includes("BASE32SECRET")), false,
    "logs must not contain passwords or raw 2FA seeds");

  const migrated = fca.resolveConfig({
    apiServer: "https://minhdong.site",
    autoLogin: true,
    apiKey: "legacy-key",
    checkUpdate: { packageName: "@dongdev/fca-unofficial", enabled: true, install: true }
  });
  assert.equal(migrated.apiServer, "");
  assert.equal(migrated.autoLogin, false);
  assert.equal(migrated.apiKey, "");
  assert.equal(migrated.checkUpdate.packageName, "@nirzon-islam/omega-fca");
  assert.equal(migrated.checkUpdate.enabled, false);
  assert.equal(migrated.checkUpdate.install, false);

  const safeConfig = fca.resolveConfig({
    apiServer: "https://operator-controlled.example",
    autoLogin: true,
    checkUpdate: { enabled: true, install: false }
  });
  assert.equal(safeConfig.apiServer, "https://operator-controlled.example");
  assert.equal(safeConfig.autoLogin, true, "explicit operator configuration remains supported");

  assert.equal(fca.resolveRemoteControlUrl("wss://control.example/ws", true), "wss://control.example/ws");
  assert.equal(fca.resolveRemoteControlUrl("ws://control.example/ws", true), null,
    "remote bearer tokens must never travel over public plaintext WebSockets");
  assert.equal(fca.resolveRemoteControlUrl("ws://control.example/ws", false), null,
    "public remote-control endpoints must use WSS even without a token");
  assert.equal(fca.resolveRemoteControlUrl("ws://127.0.0.1:8787/ws", false), "ws://127.0.0.1:8787/ws",
    "unauthenticated loopback WS remains available for local development");
  assert.equal(fca.resolveRemoteControlUrl("ws://localhost:8787/ws", true), null);
  assert.equal(fca.resolveRemoteControlUrl("wss://user:pass@control.example/ws", true), null);
  assert.equal(fca.resolveRemoteControlUrl("not-a-url", false), null);

  console.log("External credential provider security tests passed.");
}

run().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
