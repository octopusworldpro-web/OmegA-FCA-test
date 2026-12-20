"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { dispatchAutomaticReceipts, createRealtimeListener, createMarkReadCommand, buildInitialMqttSyncQueue } = require("../dist/index.js");
const { resolveMarkAsReadTransport } = require("../dist/index.js");
const { EventEmitter } = require("node:events");
const { buildProxy, createMqttPatchStream } = require("../dist/transport/realtime/stream.js");
const { topics } = require("../dist/transport/realtime/topics.js");

async function flush() {
  await new Promise((resolve) => setImmediate(resolve));
}

async function testWebSocketBatchedWriteLifecycle() {
  const sent = [];
  const proxy = buildProxy();
  proxy.setTarget({
    readyState: 1,
    send(data, callback) {
      sent.push(Buffer.from(data));
      setImmediate(() => callback(null));
    },
    close() {}
  });
  proxy.cork();
  let completed = false;
  const success = new Promise((resolve, reject) => {
    proxy.write(Buffer.from([0x10, 0x01]));
    proxy.write(Buffer.from([0x20, 0x02]), (error) => {
      if (error) reject(error);
      else { completed = true; resolve(); }
    });
    proxy.uncork();
  });
  await success;
  assert.equal(completed, true, "writev completes only after WebSocket send callbacks");
  assert.deepEqual(sent, [
    Buffer.from([0x10, 0x01]),
    Buffer.from([0x20, 0x02])
  ]);

  const expectedError = new Error("socket send failed");
  const failingProxy = buildProxy();
  failingProxy.setTarget({
    readyState: 1,
    send(_data, callback) { setImmediate(() => callback(expectedError)); },
    close() {}
  });
  failingProxy.cork();
  const failure = new Promise((resolve) => {
    failingProxy.write(Buffer.from([0x40, 0x01]));
    failingProxy.write(Buffer.from([0x50, 0x01]), (error) => resolve(error));
    failingProxy.uncork();
  });
  assert.equal(await failure, expectedError, "writev propagates WebSocket send errors");

  // Single MQTT packet writes must wait for the WebSocket callback too.
  const singleSent = [];
  const singleProxy = buildProxy();
  singleProxy.setTarget({
    readyState: 1,
    send(data, callback) {
      singleSent.push(Buffer.from(data));
      setImmediate(() => callback(null));
    },
    close() {}
  });
  let singleCompleted = false;
  await new Promise((resolve, reject) => {
    singleProxy.write(Buffer.from([0x30, 0x02, 0x00, 0x00]), (error) => {
      if (error) reject(error);
      else { singleCompleted = true; resolve(); }
    });
  });
  assert.equal(singleCompleted, true, "single writes complete after WebSocket send callback");
  assert.deepEqual(singleSent, [Buffer.from([0x30, 0x02, 0x00, 0x00])]);

  const singleFailure = new Error("single socket send failed");
  const singleFailingProxy = buildProxy();
  singleFailingProxy.setTarget({
    readyState: 1,
    send(_data, callback) { setImmediate(() => callback(singleFailure)); },
    close() {}
  });
  const singleWriteError = await new Promise((resolve) => {
    singleFailingProxy.write(Buffer.from([0x30, 0x02]), (error) => resolve(error));
  });
  assert.equal(singleWriteError, singleFailure, "single write propagates asynchronous WebSocket send errors");

  const offlineProxy = buildProxy();
  offlineProxy.on("error", () => undefined);
  const offlineError = await new Promise((resolve) => {
    offlineProxy.write(Buffer.from([0x60, 0x01]), (error) => resolve(error));
  });
  assert.match(offlineError.message, /not open/, "single writes without an open socket must not be silently acknowledged");
  console.log("MQTT WebSocket single and batched write lifecycle tests passed.");
}

async function testMqttAckPacketPatching() {
  async function transformChunks(chunks) {
    const patcher = createMqttPatchStream();
    const output = [];
    patcher.on("data", (chunk) => output.push(Buffer.from(chunk)));
    for (const chunk of chunks) patcher.write(Buffer.from(chunk));
    patcher.end();
    await new Promise((resolve, reject) => {
      patcher.once("end", resolve);
      patcher.once("error", reject);
    });
    return Buffer.concat(output);
  }

  // Facebook's non-standard PUBACK flag nibble must be normalized.
  assert.deepEqual(
    await transformChunks([[0x4f, 0x03, 0x12], [0x34, 0x56]]),
    Buffer.from([0x40, 0x03, 0x12, 0x34, 0x56]),
    "PUBACK split across WebSocket chunks is buffered and patched"
  );

  // Remaining Length itself may be split between WebSocket messages.
  assert.deepEqual(
    await transformChunks([[0x9f, 0x80], [0x00, 0x02, 0xaa, 0xbb]]),
    Buffer.from([0x90, 0x02, 0xaa, 0xbb]),
    "SUBACK with fragmented Remaining Length is patched"
  );

  // Multiple complete MQTT frames in one WebSocket message.
  assert.deepEqual(
    await transformChunks([[0x2f, 0x02, 0x00, 0x00, 0xbf, 0x00, 0xdf, 0x00]]),
    Buffer.from([0x20, 0x02, 0x00, 0x00, 0xb0, 0x00, 0xd0, 0x00]),
    "CONNACK, UNSUBACK and PINGRESP flags are normalized"
  );

  // Packet types whose flags are meaningful must not be modified.
  assert.deepEqual(
    await transformChunks([[0x3a, 0x01, 0x7b, 0x62, 0x02, 0x01, 0x02]]),
    Buffer.from([0x3a, 0x01, 0x7b, 0x62, 0x02, 0x01, 0x02]),
    "PUBLISH and PUBREL flags remain untouched"
  );

  console.log("Facebook MQTT ACK packet patch tests passed.");
}

function testAlFcaMqttProtocolParity() {
  const expectedSubscriptions = [
    "/legacy_web", "/webrtc", "/rtc_multi", "/onevc", "/br_sr", "/sr_res",
    "/t_ms", "/thread_typing", "/orca_typing_notifications", "/notify_disconnect",
    "/orca_presence", "/inbox", "/mercury", "/messaging_events",
    "/orca_message_notifications", "/pp", "/webrtc_response", "/ls_resp"
  ];
  assert.deepEqual(topics, expectedSubscriptions, "MQTT subscriptions must match AL-FCA; /ls_req is publish-only");
  const sync = buildInitialMqttSyncQueue({ userID: "123456789", lastSeqId: 42 });
  assert.equal(sync.topic, "/messenger_sync_create_queue");
  assert.deepEqual(sync.payload, {
    sync_api_version: 10,
    max_deltas_able_to_process: 1000,
    delta_batch_size: 500,
    encoding: "JSON",
    entity_fbid: "123456789",
    initial_titan_sequence_id: 42,
    device_params: null
  }, "initial sync queue must retain AL-FCA's known-compatible protocol values");

  const resumed = buildInitialMqttSyncQueue({
    userID: "123456789", lastSeqId: 43, syncToken: "resume-token"
  });
  assert.equal(resumed.topic, "/messenger_sync_get_diffs");
  assert.deepEqual(resumed.payload, {
    sync_api_version: 10,
    max_deltas_able_to_process: 1000,
    delta_batch_size: 500,
    encoding: "JSON",
    entity_fbid: "123456789",
    initial_titan_sequence_id: 43,
    device_params: null,
    last_seq_id: 43,
    sync_token: "resume-token"
  }, "resumed sync queue must retain the same AL-FCA protocol version and limits");
}

async function main() {
  testAlFcaMqttProtocolParity();
  await testMqttAckPacketPatching();
  await testWebSocketBatchedWriteLifecycle();
  const calls = [];
  const warnings = [];
  const diagnostics = [];
  const api = {
    markAsDelivered: (...args) => { calls.push(["delivery", ...args]); },
    markAsRead: (...args) => { calls.push(["read", ...args]); }
  };
  const logger = (message, level) => {
    diagnostics.push({ message, level });
    if (message.startsWith("AUTOSEEN_RESULT") && level === "error") warnings.push({ message, level });
  };

  dispatchAutomaticReceipts(api, {
    autoMarkDelivery: true,
    autoMarkRead: true
  }, { threadID: "thread-1", messageID: "message-1" }, logger);
  await flush();
  assert.deepEqual(calls, [
    ["delivery", "thread-1", "message-1"],
    ["read", "thread-1", true]
  ]);
  assert.ok(diagnostics.some((entry) => entry.message.includes("SEEN_DIAG stage=receipt_evaluated source=unspecified kind=inbox")));
  assert.ok(diagnostics.some((entry) => entry.message.includes("SEEN_DIAG stage=receipt_dispatch_resolved")));

  calls.length = 0;
  dispatchAutomaticReceipts(api, {
    autoMarkDelivery: false,
    autoMarkRead: true
  }, { threadID: "thread-2", messageID: "message-2" }, logger);
  await flush();
  assert.deepEqual(calls, [["read", "thread-2", true]]);

  calls.length = 0;
  dispatchAutomaticReceipts(api, {}, { threadID: "thread-3", messageID: "message-3" }, logger);
  await flush();
  assert.deepEqual(calls, []);

  calls.length = 0;
  dispatchAutomaticReceipts(api, {
    autoMarkDelivery: true,
    autoMarkRead: true
  }, { threadID: "", messageID: "message-4" }, logger);
  await flush();
  assert.deepEqual(calls, []);

  const failingApi = {
    markAsDelivered: async () => { throw new Error("delivery unavailable"); },
    markAsRead: async () => { throw new Error("read unavailable"); }
  };
  dispatchAutomaticReceipts(failingApi, {
    autoMarkDelivery: true,
    autoMarkRead: true
  }, { threadID: "thread-5", messageID: "message-5" }, logger);
  await flush();
  assert.equal(warnings.length, 2);
  assert.ok(warnings.every((entry) => entry.level === "error"));

  // Verify receipts are wired into the actual MQTT incoming-message callback.
  const listenerCalls = [];
  let mqttCallback;
  const listenerApi = {
    markAsDelivered: (...args) => { listenerCalls.push(["delivery", ...args]); },
    markAsRead: (...args) => { listenerCalls.push(["read", ...args]); }
  };
  const ctx = {
    globalOptions: { autoMarkDelivery: true, autoMarkRead: true },
    firstListen: true,
    lastSeqId: "1",
    mqttClient: null
  };
  const attachListener = createRealtimeListener({
    EventEmitter,
    logger: () => undefined,
    emitAuth: () => undefined,
    createMiddlewareSystem: () => ({
      use: () => undefined, remove: () => false, clear: () => undefined,
      list: () => [], setEnabled: () => false, wrapCallback: (fn) => fn, count: 0
    }),
    topics: [],
    listenMqttCore: (_funcs, _api, _ctx, callback) => { mqttCallback = callback; },
    getSeqIDFactory: async () => undefined
  });
  const listen = attachListener({}, listenerApi, ctx);
  listen(undefined, { cycleMs: 0 });
  assert.equal(typeof mqttCallback, "function");
  mqttCallback(null, {
    type: "message", threadID: "thread-live", messageID: "message-live"
  });
  await flush();
  assert.deepEqual(listenerCalls, [
    ["delivery", "thread-live", "message-live"],
    ["read", "thread-live", true]
  ]);

  listenerCalls.length = 0;
  mqttCallback(null, {
    type: "message", threadID: "group-thread-live", messageID: "group-message-live", isGroup: true
  });
  await flush();
  assert.deepEqual(listenerCalls, [
    ["delivery", "group-thread-live", "group-message-live"],
    ["read", "group-thread-live", true]
  ], "ordinary MQTT group messages use the same AutoSeen path as direct messages");

  listenerCalls.length = 0;
  const e2eeMessenger = new EventEmitter();
  e2eeMessenger.flushPendingMessages = () => 0;
  listenerApi.e2ee = { messenger: e2eeMessenger };
  const e2eeListen = attachListener({}, listenerApi, {
    globalOptions: { autoMarkDelivery: true, autoMarkRead: true, selfListen: true },
    userID: "self-user",
    firstListen: true,
    lastSeqId: "1",
    mqttClient: null
  });
  e2eeListen(undefined, { cycleMs: 0 });
  e2eeMessenger.emit("message", {
    id: "e2ee-receipt-1",
    threadId: "123456789.0@msgr",
    senderId: "987654321",
    text: "encrypted inbound",
    timestampMs: Date.now()
  });
  await flush();
  assert.deepEqual(listenerCalls, [
    ["read", "123456789", true]
  ], "E2EE direct messages use configured read receipts without duplicate delivery receipts");

  listenerCalls.length = 0;
  e2eeMessenger.emit("message", {
    id: "e2ee-group-receipt-1",
    threadId: "9876543210@g.us",
    senderId: "987654321",
    text: "encrypted group inbound",
    timestampMs: Date.now(),
    isGroup: true
  });
  await flush();
  assert.deepEqual(listenerCalls, [
    ["read", "9876543210@g.us", true]
  ], "E2EE group read receipts preserve the original @g.us thread JID");
  assert.equal(listenerCalls.length, 1, "E2EE group event dispatches exactly one read receipt");

  await listenerApi.stopListeningAsync();
  listenerApi.e2ee = undefined;

  listenerCalls.length = 0;
  mqttCallback(null, { type: "message_reaction", threadID: "thread-live", messageID: "reaction-1" });
  await flush();
  assert.deepEqual(listenerCalls, []);
  await listenerApi.stopListeningAsync();

  // Exercise raw direct/group MQTT deltas through the real parser and formatter.
  const { createParseDelta } = require("../dist/index.js");
  const parseDelta = createParseDelta({ parseAndCheckLogin: () => (value) => value });
  for (const sample of [
    { label: "direct", threadKey: { otherUserFbId: "id:direct-user-17" }, expected: "direct-user-17" },
    { label: "group", threadKey: { threadFbId: "id:group-thread-42" }, expected: "group-thread-42" }
  ]) {
    const parsedEvents = [];
    const parsedReceiptCalls = [];
    const parsedApi = {
      markAsRead: (...args) => { parsedReceiptCalls.push(args); }
    };
    const parsedCtx = {
      userID: "self-user",
      globalOptions: { selfListen: true, autoMarkRead: true },
      _updateThreadFromMessage: () => undefined
    };
    parseDelta({}, parsedApi, parsedCtx, (_error, event) => parsedEvents.push(event), {
      delta: {
        class: "NewMessage",
        body: "parser receipt regression",
        attachments: [],
        messageMetadata: {
          actorFbId: "sender-user",
          messageId: "message-parser-1",
          timestamp: "1700000000000",
          threadKey: sample.threadKey
        }
      }
    });
    await flush();
    assert.equal(parsedEvents.length, 1, sample.label + " delta should emit one parsed message");
    assert.equal(parsedEvents[0].threadID, sample.expected, sample.label + " parser threadID");
    assert.deepEqual(parsedReceiptCalls, [[sample.expected, true]], sample.label + " AutoSeen must use parsed threadID");
  }

  // Verify the real session capability resolver selects the expected read transport.
  assert.equal(resolveMarkAsReadTransport({
    globalOptions: { pageID: "page-123" }, options: {}, mqttClient: { publish() {} }
  }), "page-http");
  assert.equal(resolveMarkAsReadTransport({
    globalOptions: {}, options: {}, mqttClient: { publish() {} }
  }), "mqtt");
  assert.throws(() => resolveMarkAsReadTransport({
    globalOptions: {}, options: {}, mqttClient: null
  }), /start listening/);

  // markAsRead must not silently queue a read receipt on a known-offline MQTT client.
  let offlinePublishCalled = false;
  const offlineMarkRead = createMarkReadCommand({
    defaultFuncs: {},
    ctx: {
      mqttClient: {
        connected: false,
        publish: () => { offlinePublishCalled = true; }
      }
    }
  });
  let offlineCallbackError;
  const offlineResult = await offlineMarkRead("thread-offline", (error) => {
    offlineCallbackError = error;
  });
  assert.ok(offlineResult instanceof Error);
  assert.match(offlineResult.message, /MQTT client is not connected/);
  assert.equal(offlineCallbackError, offlineResult);
  assert.equal(offlinePublishCalled, false);

  // Connected MQTT publishes preserve the GoatBot threadID and read payload.
  const published = [];
  const connectedMarkRead = createMarkReadCommand({
    defaultFuncs: {},
    ctx: {
      mqttClient: {
        connected: true,
        publish: (topic, payload, options, callback) => {
          published.push({ topic, payload: JSON.parse(payload), options });
          callback(null);
        }
      }
    }
  });
  let connectedCallbackError = "not-called";
  const connectedResult = await connectedMarkRead("group-thread-42", (error) => {
    connectedCallbackError = error;
  });
  assert.equal(connectedResult, null);
  assert.equal(connectedCallbackError, undefined);
  assert.deepEqual(published, [{
    topic: "/mark_thread",
    payload: { threadID: "group-thread-42", mark: "read", state: true },
    options: { qos: 1, retain: false }
  }]);

  // MQTT publish errors reach both the Promise result and legacy callback.
  const publishFailure = new Error("MQTT publish failed");
  const failingMarkRead = createMarkReadCommand({
    defaultFuncs: {},
    ctx: {
      mqttClient: {
        connected: true,
        publish: (_topic, _payload, _options, callback) => callback(publishFailure)
      }
    }
  });
  let publishCallbackError;
  const publishFailureResult = await failingMarkRead("thread-failure", (error) => {
    publishCallbackError = error;
  });
  assert.equal(publishFailureResult, publishFailure);
  assert.equal(publishCallbackError, publishFailure);

  // Reference FCA compatibility: accept Messenger E2EE JIDs as read-thread IDs.
  const jidPublished = [];
  const jidMarkRead = createMarkReadCommand({
    defaultFuncs: {},
    ctx: {
      mqttClient: {
        connected: true,
        publish: (topic, payload, options, callback) => {
          jidPublished.push({ topic, payload: JSON.parse(payload), options });
          callback(null);
        }
      }
    }
  });
  assert.equal(await jidMarkRead("123456789.0@msgr"), null);
  assert.deepEqual(jidPublished[0].payload, {
    threadID: "123456789", mark: "read", state: true
  });
  assert.equal(await jidMarkRead("987654321@g.us"), null);
  assert.deepEqual(jidPublished[1].payload, {
    threadID: "987654321@g.us", mark: "read", state: true
  }, "group JID is preserved to match AL-FCA read-receipt transport");
  assert.equal(await jidMarkRead("123456789:69@msgr"), null);
  assert.deepEqual(jidPublished[2].payload, {
    threadID: "123456789", mark: "read", state: true
  });

  // GoatBot AutoSeen integration: FCA reads the existing persisted toggle.
  // OFF must suppress E2EE Seen even if FCA autoMarkRead was configured true.
  const originalCwd = process.cwd();
  const botRoot = fs.mkdtempSync(path.join(os.tmpdir(), "omega-fca-autoseen-"));
  try {
    const toggleDir = path.join(botRoot, "scripts", "cmds", "cache");
    fs.mkdirSync(toggleDir, { recursive: true });
    const toggleFile = path.join(toggleDir, "autoseen.json");
    fs.writeFileSync(toggleFile, JSON.stringify({ status: false }));
    process.chdir(botRoot);

    const toggleCalls = [];
    const toggleMessenger = new EventEmitter();
    toggleMessenger.flushPendingMessages = () => 0;
    const toggleApi = { e2ee: { messenger: toggleMessenger },
      markAsRead: (...args) => { toggleCalls.push(args); } };
    const toggleCtx = {
      globalOptions: { autoMarkRead: true, autoMarkDelivery: true, selfListen: true },
      userID: "self-user", firstListen: true, lastSeqId: "1", mqttClient: null
    };
    const attachToggleListener = createRealtimeListener({
      EventEmitter, logger: () => undefined, emitAuth: () => undefined,
      createMiddlewareSystem: () => ({
        use: () => undefined, remove: () => false, clear: () => undefined,
        list: () => [], setEnabled: () => false, wrapCallback: (fn) => fn, count: 0
      }),
      topics: [], listenMqttCore: () => undefined, getSeqIDFactory: async () => undefined
    });
    const toggleListen = attachToggleListener({}, toggleApi, toggleCtx);
    toggleListen(undefined, { cycleMs: 0 });
    toggleMessenger.emit("message", {
      id: "toggle-off-e2ee", threadId: "123456789@msgr",
      senderId: "987654321", text: "off", timestampMs: Date.now()
    });
    await flush();
    assert.deepEqual(toggleCalls, [], "bot AutoSeen OFF must suppress FCA E2EE read receipts");

    fs.writeFileSync(toggleFile, JSON.stringify({ status: true }));
    toggleMessenger.emit("message", {
      id: "toggle-on-e2ee", threadId: "123456789@msgr",
      senderId: "987654321", text: "on", timestampMs: Date.now()
    });
    await flush();
    assert.deepEqual(toggleCalls, [["123456789", true]],
      "bot AutoSeen ON must enable one normalized FCA E2EE direct read receipt");
    await toggleApi.stopListeningAsync();

    // The same persisted GoatBot switch must also govern ordinary MQTT Inbox
    // and Group messages, including message_reply (e.g. emoji/reply deltas),
    // even when the FCA autoMarkRead option itself is false.
    fs.writeFileSync(toggleFile, JSON.stringify({ status: false }));
    let mqttToggleCallback;
    const mqttToggleCalls = [];
    const mqttToggleApi = { markAsRead: (...args) => { mqttToggleCalls.push(args); } };
    const attachMqttToggleListener = createRealtimeListener({
      EventEmitter, logger: () => undefined, emitAuth: () => undefined,
      createMiddlewareSystem: () => ({
        use: () => undefined, remove: () => false, clear: () => undefined,
        list: () => [], setEnabled: () => false, wrapCallback: (fn) => fn, count: 0
      }),
      topics: [],
      listenMqttCore: (_funcs, _api, _ctx, callback) => { mqttToggleCallback = callback; },
      getSeqIDFactory: async () => undefined
    });
    const mqttToggleListen = attachMqttToggleListener({}, mqttToggleApi, {
      globalOptions: { autoMarkRead: false, autoMarkDelivery: false },
      firstListen: true, lastSeqId: "1", mqttClient: null
    });
    mqttToggleListen(undefined, { cycleMs: 0 });
    mqttToggleCallback(null, {
      type: "message", threadID: "normal-inbox-thread", messageID: "inbox-off"
    });
    await flush();
    assert.deepEqual(mqttToggleCalls, [], "GoatBot AutoSeen OFF suppresses ordinary MQTT read receipts");

    fs.writeFileSync(toggleFile, JSON.stringify({ status: true }));
    mqttToggleCallback(null, {
      type: "message", threadID: "normal-inbox-thread", messageID: "inbox-on"
    });
    mqttToggleCallback(null, {
      type: "message_reply", threadID: "normal-inbox-thread", messageID: "reply-on"
    });
    mqttToggleCallback(null, {
      type: "message", threadID: "normal-group-thread", messageID: "group-on", isGroup: true
    });
    await flush();
    assert.deepEqual(mqttToggleCalls, [
      ["normal-inbox-thread", true],
      ["normal-inbox-thread", true],
      ["normal-group-thread", true]
    ], "GoatBot AutoSeen ON dispatches read receipts for Inbox, message_reply, and Group MQTT events");
    await mqttToggleApi.stopListeningAsync();

    // Invalid, malformed and ambiguous persisted states must fail closed.
    for (const [label, invalidValue] of [
      ["null", "null"],
      ["missing status", JSON.stringify({})],
      ["string status", JSON.stringify({ status: "true" })],
      ["array", JSON.stringify([true])],
      ["primitive", "true"],
      ["malformed JSON", "{invalid"]
    ]) {
      fs.writeFileSync(toggleFile, invalidValue);
      const invalidCalls = [];
      const invalidMessenger = new EventEmitter();
      invalidMessenger.flushPendingMessages = () => 0;
      const invalidApi = {
        e2ee: { messenger: invalidMessenger },
        markAsRead: (...args) => { invalidCalls.push(args); }
      };
      const invalidCtx = {
        globalOptions: { autoMarkRead: true, autoMarkDelivery: true, selfListen: true },
        userID: "self-user", firstListen: true, lastSeqId: "1", mqttClient: null
      };
      const invalidListen = attachToggleListener({}, invalidApi, invalidCtx);
      invalidListen(undefined, { cycleMs: 0 });
      invalidMessenger.emit("message", {
        id: "toggle-invalid-" + label,
        threadId: "123456789@msgr",
        senderId: "987654321",
        text: label,
        timestampMs: Date.now()
      });
      await flush();
      assert.deepEqual(invalidCalls, [], "invalid bot AutoSeen state (" + label + ") must fail closed");
      await invalidApi.stopListeningAsync();
    }
  } finally {
    process.chdir(originalCwd);
    fs.rmSync(botRoot, { recursive: true, force: true });
  }

  console.log("Automatic Messenger receipt tests passed.");
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
