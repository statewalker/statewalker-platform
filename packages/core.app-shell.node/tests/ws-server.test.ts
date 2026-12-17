// The dev server's WebSocket end (scripts/ws-server.ts): a browser sends a long message as
// several frames (a text frame without FIN, then continuations); the Port gets it whole.

import { Duplex } from "node:stream";
import { expect, test } from "vitest";
import { acceptWebSocket } from "../src/ws-server.js";

/** A client frame: masked, as browsers send them. */
function clientFrame(opcode: number, payload: Buffer, fin: boolean): Buffer {
  const mask = Buffer.from([1, 2, 3, 4]);
  const n = payload.length;
  const head =
    n < 126
      ? Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | n])
      : Buffer.from([(fin ? 0x80 : 0) | opcode, 0x80 | 126, n >> 8, n & 255]);
  const body = Buffer.from(payload.map((b, i) => b ^ mask.readUInt8(i & 3)));
  return Buffer.concat([head, mask, body]);
}

test("a message sent in fragments arrives whole, once", async () => {
  // what the server writes is dropped; what the test pushes is what the server reads
  const socket = new Duplex({ read() {}, write: (_c, _e, done) => done() });
  const port = acceptWebSocket({ headers: {} } as never, socket, () => {});
  const got: string[] = [];
  port.addEventListener("message", (e) => got.push(String(e.data)));
  const text = JSON.stringify({ id: 1, value: "x".repeat(70_000) });
  const bytes = Buffer.from(text);
  const parts = [
    bytes.subarray(0, 30_000),
    bytes.subarray(30_000, 60_000),
    bytes.subarray(60_000),
  ] as const;
  const frames = Buffer.concat([
    clientFrame(1, parts[0], false),
    clientFrame(9, Buffer.from("ping"), true), // a control frame may come between fragments
    clientFrame(0, parts[1], false),
    clientFrame(0, parts[2], true),
  ]);
  // delivered in uneven TCP chunks
  for (let i = 0; i < frames.length; i += 7_777) socket.push(frames.subarray(i, i + 7_777));
  await new Promise((r) => setImmediate(r));
  expect(got).toEqual([text]);
});
