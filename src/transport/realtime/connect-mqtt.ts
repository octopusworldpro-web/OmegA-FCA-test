/**
 * MQTT/WebSocket listener for Facebook Messenger real-time events.
 * Connects to edge-chat.facebook.com, subscribes to topics, parses deltas and typing/presence.
 */
import formatMod from "../../utils/format";
import { getFacebookAuthFailureReason, getMqttReconnectDelay, isDefinitiveFacebookAuthError, parseMqttJsonPayload } from "../../domains/realtime/reconnect-policy";
import { buildMqttWebSocketUrl, getMqttWebSocketHost, getMqttRegionHeader } from "./mqtt-url";
import { buildInitialMqttSyncQueue, normalizeMqttSyncState, validateMqttSubscriptionAck } from "./sync-protocol";
import { consumeMqttTaskResponse } from "./task-registry";
import { disposePreviousMqttClient } from "./client-lifecycle";
import { createMqttConnectionClientId } from "./mqtt-connection-id";

const { formatID } = formatMod;

const DEFAULT_RECONNECT_DELAY_MS = 2000;
/** Chờ /t_ms lâu hơn một chút — mạng chậm hay server trễ dễ gây reconnect oan */
const T_MS_WAIT_TIMEOUT_MS = 8000;
/** Giảm dồn reconnect cùng lúc khi nhiều client / mạng chập chờn */
const RECONNECT_JITTER_MS = 400;

function createListenMqtt(deps: Loose) {
  const { WebSocket, mqtt, HttpsProxyAgent, buildStream, buildProxy,
    topics, parseDelta, getTaskResponseData, logger, emitAuth
  } = deps;

  return function listenMqtt(defaultFuncs: Loose, api: Loose, ctx: Loose, globalCallback: Loose) {

    function scheduleReconnect(delayMs?: number) {
      if (ctx._ending || ctx._stopRequested) {
        logger("mqtt reconnect skipped - ending/stopped", "warn");
        return;
      }
      if (ctx._reconnectTimer) {
        logger("mqtt reconnect already scheduled", "warn");
        return;
      }
      const configuredBase = (ctx._mqttOpt && ctx._mqttOpt.reconnectDelayMs) || DEFAULT_RECONNECT_DELAY_MS;
      const base = typeof delayMs === "number" && delayMs > 0 ? delayMs : configuredBase;
      const attempt = (ctx._mqttReconnectAttempts || 0) + 1;
      const ms = getMqttReconnectDelay({
        attempt,
        baseDelayMs: base,
        maxDelayMs: (ctx._mqttOpt && ctx._mqttOpt.maxReconnectDelayMs) || 30000,
        jitterMs: RECONNECT_JITTER_MS,
        random: Math.random()
      });
      ctx._mqttReconnectAttempts = attempt;
      logger(`mqtt will reconnect in ~${ms}ms (attempt ${attempt})`, "warn");
      ctx._reconnectTimer = setTimeout(() => {
        ctx._reconnectTimer = null;
        if (!ctx._ending && !ctx._stopRequested) {
          listenMqtt(defaultFuncs, api, ctx, globalCallback);
        }
      }, ms);
      if (typeof ctx._reconnectTimer.unref === "function") ctx._reconnectTimer.unref();
    }

    function isActiveClient(client: Loose): boolean {
      return ctx.mqttClient === client && !ctx._ending && !ctx._stopRequested;
    }

    /** Hủy timer reconnect đang chờ — sắp mở kết nối mới */
    if (ctx._reconnectTimer) {
      clearTimeout(ctx._reconnectTimer);
      ctx._reconnectTimer = null;
    }

    if (ctx._rTimeout) {
      try {
        clearTimeout(ctx._rTimeout);
      } catch {
        /* ignore */
      }
      ctx._rTimeout = null;
    }
    try {
      delete ctx.tmsWait;
    } catch {
      /* ignore */
    }

    disposePreviousMqttClient(ctx, logger);

    const chatOn = ctx.globalOptions.online;
    const sessionID = Math.floor(Math.random() * Number.MAX_SAFE_INTEGER) + 1;
    // Facebook reference clients mint a fresh UUID for each MQTT connection.
    // Keep the login/device identity in ctx untouched; this ID is connection-scoped.
    const connectionClientId = createMqttConnectionClientId();
    const username = {
      u: ctx.userID, s: sessionID, chat_on: chatOn, fg: false, d: connectionClientId,
      ct: "websocket", aid: "219994525426954", aids: null, mqtt_sid: "",
      cp: 3, ecp: 10, st: [], pm: [], dc: "", no_auto_fg: true, gas: null, pack: [], p: null, php_override: ""
    };

    const cookies = api.getCookies();
    const host = buildMqttWebSocketUrl({
      endpoint: ctx.mqttEndpoint || null,
      region: ctx.region || null,
      sessionId: sessionID,
      clientId: connectionClientId
    });

    const options: Loose = {
      clientId: "mqttwsclient",
      protocolId: "MQIsdp",
      protocolVersion: 3,
      username: JSON.stringify(username),
      clean: true,
      wsOptions: {
        headers: {
          Cookie: cookies,
          Origin: "https://www.facebook.com",
          "User-Agent": ctx.globalOptions.userAgent || "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.4 Safari/605.1.15",
          Referer: "https://www.facebook.com/",
          Host: getMqttWebSocketHost(host),
          Connection: "Upgrade",
          Pragma: "no-cache",
          "Cache-Control": "no-cache",
          Upgrade: "websocket",
          "Sec-WebSocket-Version": "13",
          "Accept-Encoding": "gzip, deflate, br",
          "Accept-Language": "en-US,en;q=0.9",
          "Sec-WebSocket-Extensions": "permessage-deflate; client_max_window_bits"
        },
        origin: "https://www.facebook.com",
        protocolVersion: 13,
        binaryType: "arraybuffer"
      },
      keepalive: 30,
      reschedulePings: true,
      reconnectPeriod: 0,
      connectTimeout: 12000
    };
    const regionHeader = getMqttRegionHeader(ctx.region);
    if (regionHeader) options.wsOptions.headers["X-MSGR-Region"] = regionHeader;

    if (ctx.globalOptions.proxy !== undefined) {
      const agent = new HttpsProxyAgent(ctx.globalOptions.proxy);
      options.wsOptions.agent = agent;
    }

    logger(`SEEN_DIAG stage=mqtt_websocket_connect_begin regionPresent=${Boolean(ctx.region)} proxyEnabled=${Boolean(ctx.globalOptions.proxy)}`, "info");
    const websocket = new WebSocket(host, options.wsOptions);
    websocket.on("open", () => logger("SEEN_DIAG stage=mqtt_websocket_open", "info"));
    websocket.on("error", (error: Loose) => logger(`SEEN_DIAG stage=mqtt_websocket_error error=${error?.message || String(error)}`, "error"));
    websocket.on("close", (code: number, reason: Buffer) => {
      logger(`mqtt websocket closed code=${code} reasonBytes=${Buffer.byteLength(reason || Buffer.alloc(0))}`, "warn");
    });
    ctx.mqttClient = new mqtt.Client(
      () => buildStream(options, websocket, buildProxy()),
      options
    );
    const mqttClient = ctx.mqttClient;

    mqttClient.on("error", function (err: Loose) {
      if (!isActiveClient(mqttClient)) {
        return;
      }
      const msg = String(err && err.message ? err.message : err || "");
      if ((ctx._ending || ctx._cycling) && /No subscription existed|client disconnecting/i.test(msg)) {
        logger(`mqtt expected during shutdown: ${msg}`, "info");
        return;
      }

      if (isDefinitiveFacebookAuthError(msg)) {
        try {
          if (mqttClient && mqttClient.connected) {
            mqttClient.end(true);
          }
        } catch (_) { }
        return emitAuth(ctx, api, globalCallback, getFacebookAuthFailureReason(msg), msg);
      }
      logger(`mqtt error: ${msg}`, "error");
      try {
        if (mqttClient && mqttClient.connected) {
          mqttClient.end(true);
        }
      } catch (_) { }
      if (ctx._ending || ctx._cycling) return;

      if (ctx.globalOptions.autoReconnect && !ctx._ending && isActiveClient(mqttClient)) {
        const d = (ctx._mqttOpt && ctx._mqttOpt.reconnectDelayMs) || DEFAULT_RECONNECT_DELAY_MS;
        logger(`mqtt autoReconnect listenMqtt() in ~${d}ms`, "warn");
        scheduleReconnect(d);
      } else {
        globalCallback({ type: "stop_listen", error: msg || "Connection refused" }, null);
      }
    });

    mqttClient.on("connect", function (connack?: Loose) {
      const returnCode = connack && (connack.returnCode ?? connack.reasonCode);
      if (typeof returnCode === "number" && returnCode !== 0) {
        logger(`SEEN_DIAG stage=mqtt_connack_rejected returnCode=${returnCode}`, "error");
        logger(`mqtt CONNACK rejected returnCode=${returnCode}`, "error");
      } else {
        logger(`SEEN_DIAG stage=mqtt_connack_accepted clientIdFormat=uuid clientIdLength=${connectionClientId.length}`, "info");
        logger(`mqtt CONNACK accepted clientIdFormat=uuid clientIdLength=${connectionClientId.length}`, "info");
      }
      if (!isActiveClient(mqttClient)) {
        return;
      }
      if (process.env.OnStatus === undefined) {
        logger("fca-unofficial", "info");
        process.env.OnStatus = "true";
      }
      ctx._cycling = false;

      const d = (ctx._mqttOpt && ctx._mqttOpt.reconnectDelayMs) || DEFAULT_RECONNECT_DELAY_MS;
      const topicList = topics.slice() as string[];
      logger(`SEEN_DIAG stage=mqtt_subscribe_begin topicCount=${topicList.length}`, "info");

      /**
       * Subscribe là async; publish sync queue trước SUBACK → Facebook trả
       * "Connection refused: No subscription existed" và đóng socket.
       */
      mqttClient.subscribe(topicList, (subErr: Error | null, granted?: Array<{ topic: string; qos: number }>) => {
        if (!isActiveClient(mqttClient)) {
          return;
        }
        const subAck = validateMqttSubscriptionAck(topicList, subErr, granted);
        logger(`SEEN_DIAG stage=mqtt_suback_result ok=${subAck.ok} grantedCount=${Array.isArray(granted) ? granted.length : 0} error=${subAck.reason || "none"}`, subAck.ok ? "info" : "error");
        if (!subAck.ok) {
          const sm = subAck.reason || "MQTT subscription was not acknowledged";
          logger(`mqtt subscribe error: ${sm}`, "error");
          try {
            if (mqttClient && mqttClient.connected) {
              mqttClient.end(true);
            }
          } catch (_) { }
          if (!ctx._ending && !ctx._cycling && ctx.globalOptions.autoReconnect && isActiveClient(mqttClient)) {
            scheduleReconnect(d);
          } else if (!ctx._ending && !ctx._cycling && !ctx._stopRequested) {
            globalCallback({ type: "stop_listen", error: sm }, null);
          }
          return;
        }

        if (!isActiveClient(mqttClient) || !mqttClient.connected) {
          return;
        }

        const initialSync = buildInitialMqttSyncQueue(ctx);
        const outbound = [
          { topic: initialSync.topic, payload: initialSync.payload },
          { topic: "/foreground_state", payload: { foreground: chatOn } },
          { topic: "/set_client_settings", payload: { make_user_available_when_in_foreground: true } }
        ];
        const startTmsTimeout = () => {
        logger("SEEN_DIAG stage=mqtt_sync_wait_begin topic=/t_ms", "info");
        let rTimeout: NodeJS.Timeout | null = setTimeout(function () {
          rTimeout = null;
          if (ctx._ending) {
            logger("mqtt t_ms timeout skipped - ending", "warn");
            return;
          }
          if (!isActiveClient(mqttClient)) {
            return;
          }
          logger("SEEN_DIAG stage=mqtt_sync_wait_timeout topic=/t_ms", "error");
          logger(`mqtt t_ms timeout, cycling in ~${d}ms`, "warn");
          try {
            if (mqttClient && mqttClient.connected) {
              mqttClient.end(true);
            }
          } catch (_) { }
          if (ctx.globalOptions.autoReconnect && !ctx._ending && !ctx._stopRequested) {
            scheduleReconnect(d);
          } else if (!ctx._ending && !ctx._stopRequested) {
            globalCallback({ type: "stop_listen", error: "Timed out waiting for MQTT /t_ms sync response" }, null);
          }
        }, T_MS_WAIT_TIMEOUT_MS);

        ctx._rTimeout = rTimeout;

        ctx.tmsWait = function () {
          if (rTimeout) {
            clearTimeout(rTimeout);
            rTimeout = null;
          }
          if (ctx._rTimeout) {
            ctx._rTimeout = null;
          }
          ctx._mqttReconnectAttempts = 0;
          logger("SEEN_DIAG stage=mqtt_sync_ready topic=/t_ms", "info");
          if (ctx.globalOptions.emitReady) globalCallback({ type: "ready", error: null });
          delete ctx.tmsWait;
        };
        };
        const publishNext = (index: number) => {
          if (!isActiveClient(mqttClient) || !mqttClient.connected) return;
          if (index >= outbound.length) {
            return;
          }
          const item = outbound[index];
          logger(`SEEN_DIAG stage=mqtt_sync_publish_begin index=${index + 1} total=${outbound.length} topic=${item.topic}`, "info");
          mqttClient.publish(item.topic, JSON.stringify(item.payload), { qos: 1, retain: false }, (publishErr?: Error | null) => {
            if (!isActiveClient(mqttClient)) return;
            if (publishErr) {
              const message = publishErr.message || String(publishErr);
              logger(`SEEN_DIAG stage=mqtt_sync_publish_failed topic=${item.topic} error=${message}`, "error");
              logger("mqtt publish " + item.topic + " failed: " + message, "error");
              try { if (mqttClient.connected) mqttClient.end(true); } catch (_) { }
              if (ctx.globalOptions.autoReconnect && !ctx._ending && !ctx._stopRequested) scheduleReconnect(d);
              else globalCallback({ type: "stop_listen", error: message }, null);
              return;
            }
            logger(`SEEN_DIAG stage=mqtt_sync_publish_resolved index=${index + 1} total=${outbound.length} topic=${item.topic}`, "info");
            publishNext(index + 1);
          });
        };
        // Arm the /t_ms waiter BEFORE publishing the initial sync queue.
        // Facebook may answer /messenger_sync_create_queue immediately; waiting
        // until all three QoS1 publish callbacks finish can miss that response.
        startTmsTimeout();
        publishNext(0);
      });
    });

    mqttClient.on("message", function (topic: string, message: Loose) {
      if (ctx._ending || ctx.mqttClient !== mqttClient) return;
      try {
        logger(`SEEN_DIAG stage=mqtt_inbound_frame topic=${topic} bytes=${Buffer.isBuffer(message) ? message.length : Buffer.byteLength(String(message ?? ""))}`, "info");
        const jsonMessage = parseMqttJsonPayload(message);
        if (!jsonMessage) {
          logger(`SEEN_DIAG stage=mqtt_inbound_parse_failed topic=${topic}`, "error");
          logger(`mqtt message ignored: invalid JSON object on topic ${topic}`, "warn");
          return;
        }
        logger(`SEEN_DIAG stage=mqtt_inbound_parsed topic=${topic} type=${String(jsonMessage.type || "none")} deltaCount=${Array.isArray(jsonMessage.deltas) ? jsonMessage.deltas.length : 0}`, "info");

        if (jsonMessage.type === "jewel_requests_add") {
          globalCallback(null, { type: "friend_request_received", actorFbId: jsonMessage.from.toString(), timestamp: Date.now().toString() });
        } else if (jsonMessage.type === "jewel_requests_remove_old") {
          globalCallback(null, { type: "friend_request_cancel", actorFbId: jsonMessage.from.toString(), timestamp: Date.now().toString() });
        } else if (topic === "/t_ms") {
          logger(`SEEN_DIAG stage=mqtt_sync_response_received deltaCount=${Array.isArray(jsonMessage.deltas) ? jsonMessage.deltas.length : 0} firstSeq=${jsonMessage.firstDeltaSeqId ?? "missing"} lastSeq=${jsonMessage.lastIssuedSeqId ?? "missing"}`, "info");
          logger("mqtt /t_ms received", "info");
          if (ctx.tmsWait && typeof ctx.tmsWait == "function") ctx.tmsWait();
          const syncState = normalizeMqttSyncState(jsonMessage, { lastSeqId: ctx.lastSeqId, syncToken: ctx.syncToken });
          ctx.lastSeqId = syncState.lastSeqId;
          ctx.syncToken = syncState.syncToken;
          if (Array.isArray(jsonMessage.deltas)) {
            for (const dlt of jsonMessage.deltas) {
              if (dlt && typeof dlt === "object") {
                logger(`SEEN_DIAG stage=mqtt_delta_dispatch class=${String(dlt.class || "unknown")}`, "info");
                try {
                  parseDelta(defaultFuncs, api, ctx, globalCallback, { delta: dlt });
                  logger(`SEEN_DIAG stage=mqtt_delta_parser_returned class=${String(dlt.class || "unknown")}`, "info");
                } catch (error: Loose) {
                  logger(`SEEN_DIAG stage=mqtt_delta_parser_failed class=${String(dlt.class || "unknown")} error=${error?.message || String(error)}`, "error");
                }
              }
            }
          }
        } else if (topic === "/thread_typing" || topic === "/orca_typing_notifications") {
          const typ = {
            type: "typ",
            isTyping: !!jsonMessage.state,
            from: jsonMessage.sender_fbid.toString(),
            threadID: formatID((jsonMessage.thread || jsonMessage.sender_fbid).toString())
          };
          globalCallback(null, typ);
        } else if (topic === "/orca_presence") {
          if (!ctx.globalOptions.updatePresence) {
            for (const data of (jsonMessage.list || [])) {
              const presence = { type: "presence", userID: String(data.u), timestamp: data.l * 1000, statuses: data.p };
              globalCallback(null, presence);
            }
          }
        } else if (topic === "/ls_resp") {
          const rawPayload = jsonMessage.payload;
          const parsedPayload = typeof rawPayload === "string" ? JSON.parse(rawPayload) : rawPayload;
          if (!parsedPayload || typeof parsedPayload !== "object" || Array.isArray(parsedPayload)) return;
          const reqID = jsonMessage.request_id;
          const tasks = ctx.tasks;
          if (tasks && tasks instanceof Map) {
            consumeMqttTaskResponse(tasks, reqID, parsedPayload, getTaskResponseData);
          }
        }
      } catch (ex: Loose) {
        const errMsg = ex && ex.message ? ex.message : String(ex || "Unknown error");
        logger(`mqtt message handler error: ${errMsg}`, "error");
        // Don't crash on message parsing errors, just log and continue
      }
    });

    mqttClient.on("close", function () {
      if (ctx.mqttClient !== mqttClient) {
        return;
      }
      if (ctx._ending || ctx._cycling) {
        logger("mqtt close expected", "info");
        return;
      }
      logger("mqtt connection closed", "warn");
      if (ctx.globalOptions.autoReconnect && !ctx._ending && !ctx._cycling && !ctx._stopRequested) {
        scheduleReconnect();
      } else if (!ctx._ending && !ctx._cycling && !ctx._stopRequested) {
        globalCallback({ type: "stop_listen", error: "Connection closed and autoReconnect is disabled" }, null);
      }
    });

    mqttClient.on("disconnect", () => {
      if (ctx.mqttClient !== mqttClient) {
        return;
      }
      if (ctx._ending || ctx._cycling) {
        logger("mqtt disconnect expected", "info");
        return;
      }
      logger("mqtt disconnected", "warn");
      if (ctx.globalOptions.autoReconnect && !ctx._ending && !ctx._cycling && !ctx._stopRequested) {
        scheduleReconnect();
      } else if (!ctx._ending && !ctx._cycling && !ctx._stopRequested) {
        globalCallback({ type: "stop_listen", error: "Disconnected and autoReconnect is disabled" }, null);
      }
    });
  };
}

export = createListenMqtt;



