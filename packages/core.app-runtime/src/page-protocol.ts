// The frames of a page's storage connection (page-files.ts, the runtime's end; page.ts, the page's
// end): JSON with bytes as { $bytes: base64 }.

import { fromBase64, toBase64 } from "@statewalker/core.kernel";

/** One end of a socket or a MessagePort, as both hubs use it. */
export interface FramePort {
  postMessage(data: string): void;
  addEventListener(type: "message", listener: (e: { data: unknown }) => void): void;
  start?(): void;
}

/** JSON with bytes: a Uint8Array becomes { $bytes: base64 } and back. */
export const encode = (value: unknown) =>
  JSON.stringify(value, (_, v) =>
    v instanceof Uint8Array
      ? { $bytes: toBase64(v) }
      : ArrayBuffer.isView(v) && !(v instanceof DataView)
        ? { $bytes: toBase64(new Uint8Array(v.buffer, v.byteOffset, v.byteLength)) }
        : v,
  );
export const decode = (text: string) =>
  JSON.parse(text, (_, v) =>
    v && typeof v === "object" && typeof v.$bytes === "string" ? fromBase64(v.$bytes) : v,
  );
