const assert = require("node:assert/strict");
const { EventEmitter } = require("node:events");
const {
  attachE2EEInboxBridge,
  normalizeMessengerE2EEInboxMessage
} = require("../dist/cjs.cjs");

const source = {
  id: "e2ee-message-1",
  threadId: "123456789.0@msgr",
  senderId: "123456789",
  text: "hello from inbox",
  timestampMs: 1795860000000
};
const normalized = normalizeMessengerE2EEInboxMessage(source);
assert.equal(normalized.type, "message");
assert.equal(normalized.messageID, source.id);
assert.equal(normalized.threadID, "123456789");
assert.equal(normalized.senderID, "123456789");
assert.equal(normalized.body, source.text);
assert.equal(normalized.timestamp, source.timestampMs);
assert.equal(normalized.isGroup, false);
assert.equal(normalized.isE2EE, true);
assert.equal(normalizeMessengerE2EEInboxMessage({ ...source, threadId: "not-a-user" }), null);
assert.equal(normalizeMessengerE2EEInboxMessage({ ...source, text: "" }).body, "");
assert.equal(normalizeMessengerE2EEInboxMessage({ ...source, senderId: undefined }), null);

const groupSource = {
  id: "e2ee-group-message-1",
  threadId: "9876543210@g.us",
  senderId: "123456789",
  text: "hello group",
  timestampMs: 1795860001000,
  isGroup: true
};
const normalizedGroup = normalizeMessengerE2EEInboxMessage(groupSource);
assert.equal(normalizedGroup.type, "message");
assert.equal(normalizedGroup.messageID, groupSource.id);
assert.equal(normalizedGroup.threadID, "9876543210");
assert.equal(normalizedGroup.senderID, "123456789");
assert.equal(normalizedGroup.isGroup, true);
assert.equal(normalizedGroup.isE2EE, true);
assert.equal(normalizeMessengerE2EEInboxMessage({ ...groupSource, senderId: undefined }).isGroup, true);
assert.equal(normalizeMessengerE2EEInboxMessage({ ...groupSource, threadId: "not-a-group" }), null);

const messenger = new EventEmitter();
const delivered = [];
const diagnostics = [];
let flushCalls = 0;
messenger.flushPendingMessages = () => { flushCalls++; };
const detach = attachE2EEInboxBridge(messenger, event => delivered.push(event), (message, level) => diagnostics.push({ message, level }));
assert.equal(flushCalls, 1, "bridge flushes queued messages when it attaches");
messenger.emit("inbox_diagnostic", { stage: "NOISE_MESSAGE_RECEIVED" });
assert.equal(diagnostics.some(item => item.message.includes("NOISE_MESSAGE_RECEIVED")), true);
messenger.emit("message", source);
assert.equal(flushCalls, 2, "bridge retries queued delivery before dispatching a newer message");
messenger.emit("message", groupSource);
assert.equal(delivered.length, 2, "native direct and group messages are routed through the FCA callback");
assert.equal(diagnostics.some(item => item.message.includes("invalid or unsupported")), false);
assert.equal(diagnostics.some(item => item.message.includes("FCA_INBOX_CALLBACK_INVOKED")), true);
assert.equal(delivered[0].messageID, source.id);
assert.equal(delivered[1].messageID, groupSource.id);
assert.equal(delivered[1].isGroup, true);
const diagnosticCountBeforeDetach = diagnostics.length;
detach();
messenger.emit("message", { ...source, id: "after-detach" });
messenger.emit("inbox_diagnostic", { stage: "AFTER_DETACH" });
assert.equal(delivered.length, 2);
assert.equal(diagnostics.length, diagnosticCountBeforeDetach);

const failingMessenger = new EventEmitter();
const callbackErrors = [];
const detachFailing = attachE2EEInboxBridge(
  failingMessenger,
  () => { throw new Error("fixture callback failure"); },
  (message, level) => callbackErrors.push({ message, level })
);
assert.throws(() => failingMessenger.emit("message", source), /fixture callback failure/);
assert.equal(callbackErrors.some(item => item.level === "error" && item.message.includes("callback dispatch failed")), true);
detachFailing();
console.log("E2EE Inbox bridge tests passed");
