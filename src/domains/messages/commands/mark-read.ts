import type { FcaContext } from "../../../core/state";
import { ensureNodeCallback, type NodeStyleCallback } from "../../../compat/callbackify";
import type { LegacyDefaultFuncs } from "../../../transport/contracts/request";
import { resolveMarkAsReadTransport } from "../../../session/capability-resolver";
import { changeReadStatusViaMercury } from "../../../transport/http/mercury";
import { publishRealtimeMessage } from "../../../transport/realtime/publish";

export interface MarkReadCommandDeps {
  defaultFuncs: LegacyDefaultFuncs;
  ctx: FcaContext;
  logError?: (scope: string, error: Loose) => void;
}

export function createMarkReadCommand(deps: MarkReadCommandDeps) {
  const { defaultFuncs, ctx, logError } = deps;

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

    const publishMqttRead = async () => {
      await publishRealtimeMessage({
        client: ctx.mqttClient as Loose,
        topic: "/mark_thread",
        payload: { threadID, mark: "read", state: shouldRead }
      });
    };

    try {
      const transport = resolveMarkAsReadTransport(ctx);
      logError?.("markAsRead transport", { transport, threadID, read: shouldRead });

      if (transport === "page-http") {
        let httpError: Loose;
        try {
          const resData = await changeReadStatusViaMercury({
            defaultFuncs,
            ctx,
            threadID,
            read: shouldRead
          });
          if (!resData?.error) {
            logError?.("markAsRead HTTP acknowledged", { threadID });
            cb();
            return null;
          }
          httpError = resData.error;
        } catch (error) {
          httpError = error;
        }

        // If the page HTTP receipt request fails but MQTT is already available,
        // fall back to the live realtime transport instead of silently failing.
        if (ctx.mqttClient && typeof (ctx.mqttClient as Loose).publish === "function") {
          try {
            await publishMqttRead();
            logError?.("markAsRead MQTT fallback acknowledged", { threadID });
            cb();
            return null;
          } catch (fallbackError) {
            logError?.("markAsRead MQTT fallback", fallbackError);
            const fallbackDetail = fallbackError instanceof Error ? fallbackError.message : String(fallbackError);
            const combined = new Error(
              "Page HTTP read receipt failed and MQTT fallback failed: " + fallbackDetail
            ) as Loose;
            combined.cause = httpError;
            cb(combined);
            return combined;
          }
        }

        logError?.("markAsRead", httpError);
        if (typeof httpError === "object" && httpError && (httpError as Record<string, Loose>).error === "Not logged in.") {
          (ctx as Loose).loggedIn = false;
        }
        cb(httpError);
        return httpError;
      }

      await publishMqttRead();
      logError?.("markAsRead MQTT acknowledged", { threadID });
      cb();
      return null;
    } catch (error) {
      cb(error);
      return error;
    }
  };
}
