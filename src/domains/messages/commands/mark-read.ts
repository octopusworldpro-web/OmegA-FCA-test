import type { FcaContext } from "../../../core/state";
import { ensureNodeCallback, type NodeStyleCallback } from "../../../compat/callbackify";
import type { LegacyDefaultFuncs } from "../../../transport/contracts/request";
import { resolveMarkAsReadTransport } from "../../../session/capability-resolver";
import { changeReadStatusViaMercury } from "../../../transport/http/mercury";
import { publishRealtimeMessage } from "../../../transport/realtime/publish";
import runtimeLogger from "../../../func/logger";

export interface MarkReadCommandDeps {
  defaultFuncs: LegacyDefaultFuncs;
  ctx: FcaContext;
  logError?: (scope: string, error: Loose) => void;
  logger?: (text: string, type?: string) => void;
}

function normalizeReadThreadID(threadID: string): string {
  const value = String(threadID ?? "").trim();
  // AL-FCA strips @msgr JIDs but deliberately preserves group @g.us JIDs
  // when publishing /mark_thread. Keep that distinction for E2EE groups.
  const match = value.match(/^(\d+)(?:[.:]\d+)?@msgr$/i);
  return match ? match[1] : value;
}

export function createMarkReadCommand(deps: MarkReadCommandDeps) {
  const { defaultFuncs, ctx, logError } = deps;
  const logger = deps.logger || runtimeLogger;

  return async function markAsRead(
    threadID: string,
    read?: boolean | NodeStyleCallback<null>,
    callback?: NodeStyleCallback<null>
  ): Promise<Loose> {
    const cb =
      typeof read === "function"
        ? ensureNodeCallback(read as NodeStyleCallback<null>)
        : ensureNodeCallback(callback);
    const shouldRead = typeof read === "boolean" ? read : true;
    const normalizedThreadID = normalizeReadThreadID(threadID);
    let transport = "unresolved";

    logger(`MARK_READ_REQUEST threadID=${normalizedThreadID || "missing"} read=${shouldRead} mqttConnected=${String(ctx.mqttClient?.connected)} pageIDPresent=${Boolean(ctx.globalOptions?.pageID || ctx.options?.pageID)}`, "info");
    try {
      transport = resolveMarkAsReadTransport(ctx);
      logger(`SEEN_DIAG stage=transport_selected transport=${transport} threadID=${normalizedThreadID} kind=${normalizedThreadID.includes("@g.us") ? "group" : "inbox"} read=${shouldRead}`, "info");

      if (transport === "page-http") {
        logger(`SEEN_DIAG stage=page_http_request_begin threadID=${normalizedThreadID}`, "info");
        const resData = await changeReadStatusViaMercury({
          defaultFuncs,
          ctx,
          threadID: normalizedThreadID,
          read: shouldRead
        });

        if (resData?.error) {
          const error = resData.error;
          logError?.("markAsRead", error);
          if (typeof error === "object" && error && (error as Record<string, Loose>).error === "Not logged in.") {
            (ctx as Loose).loggedIn = false;
          }
          cb(error);
          return error;
        }

        logger(`SEEN_DIAG stage=page_http_request_resolved threadID=${normalizedThreadID}`, "info");
        logger(`MARK_READ_RESULT transport=page-http threadID=${normalizedThreadID} result=resolved`, "info");
        cb();
        return null;
      }

      logger(`SEEN_DIAG stage=mqtt_mark_thread_publish_begin threadID=${normalizedThreadID} connected=${Boolean(ctx.mqttClient?.connected)} qos=1`, "info");
      await publishRealtimeMessage({
        client: ctx.mqttClient as Loose,
        topic: "/mark_thread",
        payload: {
          threadID: normalizedThreadID,
          mark: "read",
          state: shouldRead
        },
        requireConnected: true
      });

      logger(`SEEN_DIAG stage=mqtt_mark_thread_publish_resolved threadID=${normalizedThreadID} brokerAck=callback_resolved`, "info");
      logger(`MARK_READ_RESULT transport=mqtt threadID=${normalizedThreadID} result=publish_resolved`, "info");
      cb();
      return null;
    } catch (error) {
      const detail = error instanceof Error ? error.message : String(error);
      logger(`SEEN_DIAG stage=mark_read_failed transport=${transport} threadID=${normalizedThreadID || "missing"} error=${detail}`, "error");
      logger(`MARK_READ_RESULT transport=${transport} threadID=${normalizedThreadID || "missing"} result=rejected error=${detail}`, "error");
      logError?.("markAsRead", error);
      cb(error);
      return error;
    }
  };
}
