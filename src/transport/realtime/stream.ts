"use strict";
/**
 * Builds a duplex stream over WebSocket for MQTT: proxy for writes, PassThrough for reads.
 * Handles ping/pong, liveness timeout, and clean shutdown.
 */
import Duplexify from "duplexify";
import { PassThrough, Transform, Writable } from "stream";

interface DuplexStream extends NodeJS.ReadWriteStream {
  setWritable: (stream: NodeJS.WritableStream) => void;
  setReadable: (stream: NodeJS.ReadableStream) => void;
  emit: (event: string, ...args: Loose[]) => boolean;
  on: (event: string, listener: (...args: Loose[]) => void) => this;
  end: () => this;
  destroy: (error?: Error) => this;
  destroyed?: boolean;
}

type DuplexifyCtor = new (
  writable?: NodeJS.WritableStream,
  readable?: NodeJS.ReadableStream,
  options?: Record<string, Loose>
) => DuplexStream;

const DuplexifyCtor = Duplexify as unknown as DuplexifyCtor;

interface NodeSocketLike {
  readyState: number;
  send: (data: Buffer | string, cb?: (error?: Error | null) => void) => void;
  close: () => void;
  terminate?: () => void;
  ping?: () => void;
  on?: (event: string, listener: (...args: Loose[]) => void) => void;
  off?: (event: string, listener: (...args: Loose[]) => void) => void;
  addEventListener?: (event: string, listener: (...args: Loose[]) => void) => void;
  removeEventListener?: (event: string, listener: (...args: Loose[]) => void) => void;
  onopen?: ((...args: Loose[]) => void) | null;
  onmessage?: ((...args: Loose[]) => void) | null;
  onerror?: ((...args: Loose[]) => void) | null;
  onclose?: ((...args: Loose[]) => void) | null;
}

interface ProxyWritable extends Writable {
  setTarget: (socket: NodeSocketLike | null) => void;
  hardEnd: () => void;
}


/**
 * Facebook Messenger may set reserved low-nibble bits on MQTT ACK packets
 * (for example PUBACK 0x4F). mqtt-packet rejects those non-standard flags.
 *
 * Parse complete MQTT frames across arbitrary WebSocket chunk boundaries and
 * clear flags only for packet types whose MQTT fixed-header flags must be zero.
 * Incomplete frames are buffered intact; malformed Remaining Length is rejected.
 */
function createMqttPatchStream(): Transform {
  let pending = Buffer.alloc(0);
  const zeroFlagPacketTypes = new Set([2, 4, 9, 11, 13]);

  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      const input = pending.length > 0
        ? Buffer.concat([pending, Buffer.from(chunk)])
        : Buffer.from(chunk);
      pending = Buffer.alloc(0);

      let offset = 0;
      while (offset < input.length) {
        const frameStart = offset;
        if (input.length - frameStart < 2) break;

        const firstByte = input[frameStart];
        const packetType = (firstByte >> 4) & 0x0f;
        let cursor = frameStart + 1;
        let remainingLength = 0;
        let multiplier = 1;
        let lengthComplete = false;

        for (let byteIndex = 0; byteIndex < 4; byteIndex += 1) {
          if (cursor >= input.length) break;
          const digit = input[cursor++];
          remainingLength += (digit & 0x7f) * multiplier;
          if ((digit & 0x80) === 0) {
            lengthComplete = true;
            break;
          }
          multiplier *= 128;
        }

        if (!lengthComplete) {
          if (cursor - (frameStart + 1) >= 4) {
            callback(new Error("Malformed MQTT Remaining Length field"));
            return;
          }
          break;
        }

        const frameLength = cursor - frameStart + remainingLength;
        if (input.length - frameStart < frameLength) break;

        if (zeroFlagPacketTypes.has(packetType) && (firstByte & 0x0f) !== 0) {
          input[frameStart] = firstByte & 0xf0;
        }
        offset = frameStart + frameLength;
      }

      if (offset > 0) this.push(input.subarray(0, offset));
      if (offset < input.length) pending = Buffer.from(input.subarray(offset));
      callback();
    },
    flush(callback) {
      if (pending.length > 0) callback(null, pending);
      else callback();
      pending = Buffer.alloc(0);
    }
  });
}

const PING_INTERVAL_MS = 30000;
const LIVENESS_CHECK_MS = 10000;
const LIVENESS_MAX_IDLE_MS = 65000;

function buildProxy(): ProxyWritable {
  let target: NodeSocketLike | null = null;
  let ended = false;

  const proxy = new Writable({
    autoDestroy: true,
    write(chunk, _enc, callback) {
      if (ended || this.destroyed) {
        callback(new Error("MQTT WebSocket write stream is closed"));
        return;
      }
      const socket = target;
      if (!socket || socket.readyState !== 1) {
        callback(new Error("MQTT WebSocket is not open; refusing to drop packet write"));
        return;
      }
      try {
        socket.send(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk), callback);
      } catch (error) {
        callback(error as Error);
      }
    },
    writev(chunks, callback) {
      if (ended || this.destroyed) {
        callback(new Error("MQTT WebSocket write stream is closed"));
        return;
      }
      const socket = target;
      if (!socket || socket.readyState !== 1) {
        callback(new Error("MQTT WebSocket is not open; refusing to drop buffered packet writes"));
        return;
      }
      if (chunks.length === 0) {
        callback();
        return;
      }

      // ws.send() is asynchronous. Complete the Writable batch only after
      // every frame has been handed to the socket successfully, and propagate
      // the first socket error back into mqtt.js instead of acknowledging a
      // batch while frames are still pending (or silently losing them).
      let pending = chunks.length;
      let settled = false;
      const finish = (error?: Error | null) => {
        if (settled) return;
        if (error) {
          settled = true;
          callback(error);
          return;
        }
        pending -= 1;
        if (pending === 0) {
          settled = true;
          callback();
        }
      };

      for (const item of chunks) {
        try {
          socket.send(
            Buffer.isBuffer(item.chunk) ? item.chunk : Buffer.from(item.chunk),
            (error) => finish(error)
          );
        } catch (error) {
          finish(error as Error);
          break;
        }
      }
    },
    final(callback) {
      ended = true;
      const socket = target;
      target = null;
      if (socket && (socket.readyState === 0 || socket.readyState === 1)) {
        try {
          if (typeof socket.terminate === "function") socket.terminate();
          else socket.close();
        } catch { }
      }
      callback();
    }
  }) as ProxyWritable;

  proxy.setTarget = (socket: NodeSocketLike | null) => {
    if (ended) return;
    target = socket;
  };

  proxy.hardEnd = () => {
    ended = true;
    target = null;
  };

  return proxy;
}

function buildStream(
  options: Record<string, Loose>,
  webSocket: NodeSocketLike,
  proxy: ProxyWritable
): DuplexStream {
  const readable = new PassThrough();
  const mqttPacketPatcher = createMqttPatchStream();
  mqttPacketPatcher.on("data", (chunk: Buffer) => readable.write(chunk));
  mqttPacketPatcher.on("end", () => readable.end());
  const stream = new DuplexifyCtor(undefined, undefined, {
    end: false,
    autoDestroy: true,
    ...(options || {})
  });
  const noopWritable = new Writable({ write(_chunk, _enc, callback) { callback(); } });
  mqttPacketPatcher.on("error", (error: Error) => {
    if (!stream.destroyed) stream.destroy(error);
  });

  let socket: NodeSocketLike | null = webSocket;
  let pingTimer: NodeJS.Timeout | null = null;
  let livenessTimer: NodeJS.Timeout | null = null;
  let lastActivity = Date.now();
  let attached = false;
  let style: "node" | "dom" | "prop" = "prop";
  let closed = false;

  const toBuffer = (data: Loose): Buffer => {
    if (Buffer.isBuffer(data)) return data;
    if (data instanceof ArrayBuffer) return Buffer.from(data);
    if (ArrayBuffer.isView(data)) {
      return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    }
    return Buffer.from(String(data));
  };

  const swapToNoopWritable = () => {
    try {
      stream.setWritable(noopWritable);
    } catch { }
  };

  const onOpen = () => {
    if (closed || !socket) return;
    proxy.setTarget(socket);
    stream.setWritable(proxy);
    stream.setReadable(readable);
    stream.emit("connect");
    lastActivity = Date.now();

    if (pingTimer) clearInterval(pingTimer);
    if (livenessTimer) clearInterval(livenessTimer);

    pingTimer = setInterval(() => {
      if (!socket || socket.readyState !== 1) return;
      if (typeof socket.ping === "function") {
        try { socket.ping(); } catch { }
      } else {
        try { socket.send("ping"); } catch { }
      }
    }, PING_INTERVAL_MS);

    livenessTimer = setInterval(() => {
      if (!socket || socket.readyState !== 1) return;
      if (Date.now() - lastActivity > LIVENESS_MAX_IDLE_MS) {
        try {
          if (typeof socket.terminate === "function") socket.terminate();
          else socket.close();
        } catch { }
      }
    }, LIVENESS_CHECK_MS);
  };

  const onMessage = (data: Loose) => {
    lastActivity = Date.now();
    const payload =
      style === "dom" &&
        typeof data === "object" &&
        data !== null &&
        "data" in (data as Record<string, Loose>)
        ? (data as Record<string, Loose>).data
        : data;
    mqttPacketPatcher.write(toBuffer(payload));
  };

  const onPong = () => {
    lastActivity = Date.now();
  };

  const detach = (ws: NodeSocketLike | null) => {
    if (!attached || !ws) return;
    attached = false;

    if (style === "node" && typeof ws.off === "function") {
      ws.off("open", onOpen);
      ws.off("message", onMessage);
      ws.off("error", onError);
      ws.off("close", onClose);
      ws.off("pong", onPong);
      return;
    }

    if (style === "dom" && typeof ws.removeEventListener === "function") {
      ws.removeEventListener("open", onOpen);
      ws.removeEventListener("message", onMessage);
      ws.removeEventListener("error", onError);
      ws.removeEventListener("close", onClose);
      return;
    }

    ws.onopen = null;
    ws.onmessage = null;
    ws.onerror = null;
    ws.onclose = null;
  };

  const cleanup = () => {
    if (closed) return;
    closed = true;

    if (pingTimer) clearInterval(pingTimer);
    if (livenessTimer) clearInterval(livenessTimer);
    pingTimer = null;
    livenessTimer = null;

    proxy.hardEnd();
    swapToNoopWritable();

    if (socket) {
      detach(socket);
      try {
        if (socket.readyState === 1) {
          if (typeof socket.terminate === "function") socket.terminate();
          else socket.close();
        }
      } catch { }
      socket = null;
    }

    mqttPacketPatcher.end();
  };

  const onError = (error: Loose) => {
    cleanup();
    stream.destroy(error instanceof Error ? error : new Error(String(error)));
  };

  const onClose = () => {
    cleanup();
    stream.end();
    if (!stream.destroyed) stream.destroy();
  };

  const attach = (ws: NodeSocketLike | null) => {
    if (attached || !ws) return;
    attached = true;

    if (typeof ws.on === "function" && typeof ws.off === "function") {
      style = "node";
      ws.on("open", onOpen);
      ws.on("message", onMessage);
      ws.on("error", onError);
      ws.on("close", onClose);
      ws.on("pong", onPong);
      return;
    }

    if (typeof ws.addEventListener === "function" && typeof ws.removeEventListener === "function") {
      style = "dom";
      ws.addEventListener("open", onOpen);
      ws.addEventListener("message", onMessage);
      ws.addEventListener("error", onError);
      ws.addEventListener("close", onClose);
      return;
    }

    style = "prop";
    ws.onopen = onOpen;
    ws.onmessage = onMessage;
    ws.onerror = onError;
    ws.onclose = onClose;
  };

  attach(socket);
  if (socket && socket.readyState === 1) onOpen();

  stream.on("prefinish", swapToNoopWritable);
  stream.on("finish", cleanup);
  stream.on("close", cleanup);
  proxy.on("close", swapToNoopWritable);

  return stream;
}

export = {
  buildProxy,
  buildStream,
  createMqttPatchStream
};

