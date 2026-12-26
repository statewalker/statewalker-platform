// PROTOTYPE: the server end of a WebSocket for `node scripts/run.ts serve`, without a dependency.
// Node has a WebSocket client but no server. RFC 6455, only what the page sends: text messages,
// ping and close. A browser splits a long message (a file's chunk of ~100 KB) into a text frame
// without FIN and continuation frames; they are joined, and the whole message becomes one
// "message" on the returned Port.

import { createHash } from "node:crypto";
import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import type { Port } from "@statewalker/core.host";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

/** The longest message a page may send: a larger one ends its connection. */
const LONGEST = 128 * 1024 * 1024;

function frame(opcode: number, payload: Buffer): Buffer {
  const n = payload.length;
  const head =
    n < 126
      ? Buffer.from([0x80 | opcode, n])
      : n < 65536
        ? Buffer.from([0x80 | opcode, 126, n >> 8, n & 255])
        : Buffer.concat([Buffer.from([0x80 | opcode, 127]), u64(n)]);
  return Buffer.concat([head, payload]);
}

function u64(n: number): Buffer {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
}

/** Completes the upgrade on `socket`; the Port sends and receives text frames. */
export function acceptWebSocket(
  req: IncomingMessage,
  socket: Duplex,
  onClose: () => void,
): Port & { close(): void } {
  const key = req.headers["sec-websocket-key"] ?? "";
  const accept = createHash("sha1")
    .update(key + GUID)
    .digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
  );
  const target = new EventTarget();
  let buf = Buffer.alloc(0);
  let parts: Buffer[] = []; // a fragmented message's frames so far
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    socket.end(frame(8, Buffer.alloc(0)));
    onClose();
  };
  socket.on("data", (chunk: Buffer) => {
    buf = Buffer.concat([buf, chunk]);
    for (;;) {
      if (buf.length < 2) return;
      const fin = (buf.readUInt8(0) & 128) !== 0;
      const opcode = buf.readUInt8(0) & 15;
      let len = buf.readUInt8(1) & 127;
      let at = 2;
      if (len === 126) {
        if (buf.length < 4) return;
        len = buf.readUInt16BE(2);
        at = 4;
      } else if (len === 127) {
        if (buf.length < 10) return;
        len = Number(buf.readBigUInt64BE(2));
        at = 10;
      }
      if (len + parts.reduce((n, p) => n + p.length, 0) > LONGEST) return close();
      const masked = (buf.readUInt8(1) & 128) !== 0;
      const end = at + (masked ? 4 : 0) + len;
      if (buf.length < end) return;
      const payload = Buffer.from(buf.subarray(end - len, end));
      if (masked)
        for (let i = 0; i < len; i++)
          payload.writeUInt8(payload.readUInt8(i) ^ buf.readUInt8(at + (i & 3)), i);
      buf = buf.subarray(end);
      if (opcode === 1 || opcode === 0) {
        parts.push(payload);
        if (!fin) continue;
        const data = String(Buffer.concat(parts));
        parts = [];
        target.dispatchEvent(new MessageEvent("message", { data }));
      } else if (opcode === 9) socket.write(frame(10, payload));
      else if (opcode === 8) close();
    }
  });
  socket.on("close", close);
  socket.on("error", close);
  return {
    postMessage: (data) => {
      if (!closed) socket.write(frame(1, Buffer.from(data)));
    },
    addEventListener: (type, l) => target.addEventListener(type, l as unknown as EventListener),
    removeEventListener: (type, l) =>
      target.removeEventListener(type, l as unknown as EventListener),
    close,
  };
}

/** Relays frames both ways between the page's socket and the runtime's end of a connection. */
export function bridge(page: Port, runtime: Port): () => void {
  const toRuntime = (e: { data: unknown }) => runtime.postMessage(e.data as string);
  const toPage = (e: { data: unknown }) => page.postMessage(e.data as string);
  page.addEventListener("message", toRuntime);
  runtime.addEventListener("message", toPage);
  runtime.start?.();
  return () => runtime.removeEventListener?.("message", toPage);
}
