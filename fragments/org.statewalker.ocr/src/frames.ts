// The pictures of a file as one stream: each frame is the length of its head (4 bytes), the head
// (JSON), and a picture's pixels. Whoever reads it holds one picture at a time.

import type { Head } from "./limits.js";

export function frame(head: Head, pixels?: Uint8Array): Uint8Array[] {
  const json = new TextEncoder().encode(JSON.stringify(head));
  const start = new Uint8Array(4 + json.length);
  new DataView(start.buffer).setUint32(0, json.length);
  start.set(json, 4);
  return pixels ? [start, pixels] : [start];
}

export type Frame = { head: Head; pixels: Uint8Array };

/** The next frame of `stream` at each call; undefined at its end, and an error when it is cut. */
export function framesOf(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  let rest: Uint8Array = new Uint8Array(0);
  /** The next `size` bytes; undefined when the stream ends before the first. */
  async function take(size: number): Promise<Uint8Array | undefined> {
    const out = new Uint8Array(size);
    let at = 0;
    while (at < size) {
      if (!rest.length) {
        const { done, value } = await reader.read();
        if (done) {
          if (at) throw new Error("The stream of pictures was cut");
          return undefined;
        }
        rest = value;
      }
      const part = rest.subarray(0, size - at);
      out.set(part, at);
      at += part.length;
      rest = rest.subarray(part.length);
    }
    return out;
  }
  const whole = async (size: number) => {
    const bytes = size ? await take(size) : new Uint8Array(0);
    if (!bytes) throw new Error("The stream of pictures was cut");
    return bytes;
  };
  return {
    async next(): Promise<Frame | undefined> {
      const length = await take(4);
      if (!length) return undefined;
      const json = await whole(new DataView(length.buffer).getUint32(0));
      const head = JSON.parse(new TextDecoder().decode(json)) as Head;
      return { head, pixels: await whole("end" in head ? 0 : head.width * head.height) };
    },
    cancel: () => reader.cancel().catch(() => {}),
  };
}
