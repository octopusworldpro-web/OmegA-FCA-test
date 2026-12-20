import type { MessageEvent, MqttEvent } from "../../types/events";

export interface MessengerE2EEInboxMessage {
  id?: unknown;
  threadId?: unknown;
  senderId?: unknown;
  text?: unknown;
  timestampMs?: unknown;
  isGroup?: unknown;
}

function numericMessengerId(value: unknown): string | null {
  if (value == null) return null;
  const raw = String(value).trim();
  const account = raw.split("@", 1)[0].split(/[.:]/, 1)[0];
  return /^\d+$/.test(account) && account !== "0" ? account : null;
}

/** Convert a decrypted native Messenger DM or group message into the legacy FCA callback shape. */
export function normalizeMessengerE2EEInboxMessage(input: MessengerE2EEInboxMessage): MessageEvent | null {
  if (!input || typeof input !== "object") return null;
  const messageID = typeof input.id === "string" ? input.id.trim() : "";
  const body = typeof input.text === "string" ? input.text : "";
  const threadID = numericMessengerId(input.threadId);
  const senderID = numericMessengerId(input.senderId);
  const isGroup = input.isGroup === true;
  if (!messageID || !threadID || (!isGroup && !senderID)) return null;

  const rawTimestamp = Number(input.timestampMs);
  const timestamp = Number.isFinite(rawTimestamp) && rawTimestamp > 0 ? rawTimestamp : Date.now();
  return {
    type: "message",
    messageID,
    threadID,
    ...(typeof input.threadId === "string" && input.threadId.trim()
      ? { e2eeThreadID: input.threadId.trim() }
      : {}),
    ...(senderID ? { senderID } : {}),
    body,
    timestamp,
    isGroup,
    isE2EE: true
  } as MessageEvent;
}

/** Attach one lifecycle-owned E2EE message listener and return its disposer. */
export function attachE2EEInboxBridge(
  messenger: Loose,
  dispatch: (event: MqttEvent) => void,
  logger: (text: string, type?: string) => void = () => undefined
): () => void {
  if (!messenger || typeof messenger.on !== "function") {
    logger("E2EE_INBOX_BRIDGE_UNAVAILABLE reason=messenger_event_api_missing", "warn");
    return () => undefined;
  }
  logger("E2EE_INBOX_BRIDGE_ATTACHED events=message,inbox_diagnostic", "info");
  const onDiagnostic = (diagnostic: { stage?: unknown }) => {
    if (typeof diagnostic?.stage === "string") logger("E2EE inbox stage: " + diagnostic.stage, "info");
  };
  if (typeof messenger.on === "function") messenger.on("inbox_diagnostic", onDiagnostic);
  const onMessage = (message: MessengerE2EEInboxMessage) => {
    logger(`SEEN_DIAG stage=e2ee_message_received kind=${message?.isGroup === true ? "group" : "inbox"} threadPresent=${Boolean(message?.threadId)} senderPresent=${Boolean(message?.senderId)}`, "info");
    const event = normalizeMessengerE2EEInboxMessage(message);
    if (!event) {
      logger(`E2EE_INBOX_IGNORED reason=invalid_or_unsupported group=${message?.isGroup === true}`, "warn");
      return;
    }
    try {
      logger(`SEEN_DIAG stage=e2ee_message_normalized kind=${event.isGroup ? "group" : "inbox"} threadID=${event.threadID}`, "info");
      logger(`E2EE_INBOX_RECEIVED type=${message.isGroup === true ? "group" : "direct"} threadJID=${typeof message.threadId === "string" ? message.threadId.trim() : "missing"} normalizedThreadID=${event.threadID} senderID=${event.senderID || "missing"}`, "info");
      if (typeof messenger.flushPendingMessages === "function") messenger.flushPendingMessages();
      dispatch(event);
      logger("E2EE_INBOX_CALLBACK_INVOKED result=dispatched", "info");
    } catch (error) {
      logger("E2EE inbox callback dispatch failed: " + (error instanceof Error ? error.message : String(error)), "error");
      throw error;
    }
  };
  messenger.on("message", onMessage);
  if (typeof messenger.flushPendingMessages === "function") {
    try { messenger.flushPendingMessages(); }
    catch (error) {
      logger("E2EE pending Inbox delivery deferred: " + (error instanceof Error ? error.message : String(error)), "warn");
    }
  }
  let attached = true;
  return () => {
    if (!attached) return;
    attached = false;
    if (typeof messenger.off === "function") {
      messenger.off("message", onMessage);
      messenger.off("inbox_diagnostic", onDiagnostic);
    } else if (typeof messenger.removeListener === "function") {
      messenger.removeListener("message", onMessage);
      messenger.removeListener("inbox_diagnostic", onDiagnostic);
    }
  };
}
