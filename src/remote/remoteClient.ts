"use strict";

export function resolveRemoteControlUrl(input: unknown, hasToken = false): string | null {
  if (typeof input !== "string" || !input.trim()) return null;

  try {
    const parsed = new URL(input);
    if (parsed.username || parsed.password) return null;
    if (parsed.protocol === "wss:") return parsed.toString();

    // Permit unauthenticated loopback development endpoints only. Never send a
    // bearer token or remote identity metadata over a public plaintext socket.
    const loopbackHosts = new Set(["localhost", "127.0.0.1", "::1"]);
    if (parsed.protocol === "ws:" && !hasToken && loopbackHosts.has(parsed.hostname)) {
      return parsed.toString();
    }
  } catch {
    return null;
  }

  return null;
}

import WebSocket from "ws";
import pkg from "../../package.json";
import logger from "../func/logger";

export function createRemoteClient(api: Loose, ctx: Loose, cfg: Loose) {
  if (!cfg || !cfg.enabled || !cfg.url) return null;

  const token = cfg.token ? String(cfg.token) : null;
  const resolvedUrl = resolveRemoteControlUrl(cfg.url, Boolean(token));
  if (!resolvedUrl) {
    logger("[remote] refusing an invalid or insecure endpoint; use WSS (or unauthenticated loopback WS for local development)", "warn");
    return null;
  }
  // Capture a narrowed, immutable string before the nested reconnect callback.
  const socketUrl: string = resolvedUrl;
  const autoReconnect = cfg.autoReconnect !== false;
  const emitter = ctx && ctx._emitter;

  let ws: WebSocket | null = null;
  let closed = false;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

  function log(message: string, level: string = "info") {
    logger(`[remote] ${message}`, level);
  }

  function scheduleReconnect() {
    if (!autoReconnect || closed) return;
    if (reconnectTimer) return;
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed) connect();
    }, 5000);
  }

  function safeEmit(event: string, payload?: Loose) {
    try {
      if (emitter && typeof emitter.emit === "function") {
        emitter.emit(event, payload);
      }
    } catch { }
  }

  function connect() {
    try {
      ws = new WebSocket(socketUrl, {
        headers: token ? { Authorization: `Bearer ${token}` } : undefined
      });
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : String(e);
      log(`connect error: ${msg}`, "warn");
      scheduleReconnect();
      return;
    }

    const socket = ws;

    socket.on("open", () => {
      log("connected", "info");
      const payload = {
        type: "hello",
        userID: ctx && ctx.userID,
        region: ctx && ctx.region,
        version: pkg.version
      };
      try {
        socket.send(JSON.stringify(payload));
      } catch { }
      safeEmit("remoteConnected", payload);
    });

    socket.on("message", (data) => {
      let msg: Loose;
      try {
        msg = JSON.parse(data.toString()) as Loose;
      } catch {
        return;
      }
      if (!msg || typeof msg !== "object") return;

      switch (msg.type) {
        case "ping":
          try {
            socket.send(JSON.stringify({ type: "pong" }));
          } catch { }
          break;
        case "stop":
          safeEmit("remoteStop", msg);
          break;
        case "broadcast":
          safeEmit("remoteBroadcast", msg.payload || {});
          break;
        default:
          safeEmit("remoteMessage", msg);
          break;
      }
    });

    socket.on("close", () => {
      log("disconnected", "warn");
      safeEmit("remoteDisconnected", undefined);
      if (!closed) scheduleReconnect();
    });

    socket.on("error", (err: Error) => {
      log(`error: ${err && err.message ? err.message : String(err)}`, "warn");
    });
  }

  connect();

  return {
    close() {
      closed = true;
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      try {
        if (ws && ws.readyState === WebSocket.OPEN) {
          ws.close();
        }
      } catch { }
    }
  };
}
