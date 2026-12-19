"use strict";

const assert = require("node:assert/strict");
const { createMqttConnectionClientId } = require("../dist/transport/realtime/mqtt-connection-id.js");

const first = createMqttConnectionClientId();
const second = createMqttConnectionClientId();
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
assert.match(first, uuidPattern, "MQTT connection client ID uses canonical UUID v4 format");
assert.match(second, uuidPattern, "each MQTT connection gets a canonical UUID v4");
assert.notEqual(first, second, "separate MQTT connection attempts receive fresh IDs");
console.log("MQTT connection client ID tests passed.");
