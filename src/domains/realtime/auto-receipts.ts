export interface AutomaticReceiptMessage {
  threadID?: string | number;
  isGroup?: boolean;
  /** Original native E2EE JID; AL-FCA preserves group @g.us JIDs on read receipts. */
  e2eeThreadID?: string;
  messageID?: string | number;
}

export interface AutomaticReceiptOptions {
  autoMarkRead?: boolean;
  autoMarkDelivery?: boolean;
  source?: string;
}

/**
 * Dispatches standard Messenger delivery/read acknowledgements for an incoming
 * message. Calls are best-effort and never block delivery of the MQTT event.
 */
export function dispatchAutomaticReceipts(
  api: Record<string, Loose>,
  options: AutomaticReceiptOptions,
  message: AutomaticReceiptMessage,
  logger: (text: string, type?: string) => void = () => undefined
): void {
  const threadID = message?.threadID == null ? "" : String(message.threadID).trim();
  const readThreadID = message?.e2eeThreadID?.trim() || threadID;
  const messageID = message?.messageID == null ? "" : String(message.messageID).trim();
  const source = options.source || "unspecified";
  const kind = message?.isGroup ? "group" : "inbox";
  logger(`SEEN_DIAG stage=receipt_evaluated source=${source} kind=${kind} threadID=${readThreadID || "missing"} autoMarkRead=${Boolean(options.autoMarkRead)} autoMarkDelivery=${Boolean(options.autoMarkDelivery)} apiAvailable=${typeof api.markAsRead === "function"}`, "info");
  if (!threadID || !readThreadID) {
    logger("SEEN_DIAG stage=receipt_skipped reason=missing_thread_id", "warn");
    logger("AUTOSEEN_SKIP reason=missing_thread_id", "warn");
    return;
  }

  const dispatch = (name: string, operation: () => Loose) => {
    logger(`SEEN_DIAG stage=receipt_dispatch_begin source=${source} name=${name} kind=${kind} threadID=${readThreadID}`, "info");
    logger(`AUTOSEEN_DISPATCH name=${name} threadID=${readThreadID} enabled=true`, "info");
    try {
      void Promise.resolve().then(operation).then(() => {
        logger(`SEEN_DIAG stage=receipt_dispatch_resolved source=${source} name=${name} kind=${kind} threadID=${readThreadID}`, "info");
        logger(`AUTOSEEN_RESULT name=${name} threadID=${readThreadID} result=resolved`, "info");
      }).catch((error: Loose) => {
        const detail = error?.message ? String(error.message) : String(error);
        logger(`SEEN_DIAG stage=receipt_dispatch_rejected source=${source} name=${name} kind=${kind} threadID=${readThreadID} error=${detail}`, "error");
        logger(`AUTOSEEN_RESULT name=${name} threadID=${readThreadID} result=rejected error=${detail}`, "error");
      });
    } catch (error: Loose) {
      const detail = error?.message ? String(error.message) : String(error);
      logger(`SEEN_DIAG stage=receipt_dispatch_threw source=${source} name=${name} kind=${kind} threadID=${readThreadID} error=${detail}`, "error");
      logger(`AUTOSEEN_RESULT name=${name} threadID=${readThreadID} result=threw error=${detail}`, "error");
    }
  };

  if (options.autoMarkDelivery && messageID && typeof api.markAsDelivered === "function") {
    dispatch("delivery", () => api.markAsDelivered(threadID, messageID));
  }

  if (options.autoMarkRead) {
    if (typeof api.markAsRead === "function") {
      dispatch("read", () => api.markAsRead(readThreadID, true));
    } else {
      logger(`SEEN_DIAG stage=receipt_skipped source=${source} kind=${kind} reason=mark_as_read_unavailable`, "error");
      logger("AUTOSEEN_SKIP reason=markAsRead_unavailable", "error");
    }
  } else {
    logger(`SEEN_DIAG stage=receipt_skipped source=${source} kind=${kind} reason=auto_mark_read_disabled`, "info");
    logger("AUTOSEEN_SKIP reason=disabled", "info");
  }
}
