import { randomUUID } from "node:crypto";

/** Create a fresh Facebook-compatible MQTT client GUID for one connection attempt. */
export function createMqttConnectionClientId(): string {
  return randomUUID();
}
