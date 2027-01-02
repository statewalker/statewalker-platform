// A stopped application as one request's or response's body.

import type { RuntimeParts } from "../parts.js";
import { type MovedObjects, MoveRefused } from "./host.js";

const MAGIC = "sw-move1";

export interface Sent {
  parts: RuntimeParts;
  moved: MovedObjects;
}

/** A move's objects as one body: a JSON head, then every file's bytes one after the other. */
export function encodeMove({ parts, moved }: Sent): Uint8Array<ArrayBuffer> {
  const files = moved.objects.flatMap((o) => o.files);
  const head = new TextEncoder().encode(
    JSON.stringify({
      parts,
      moved: {
        ...moved,
        objects: moved.objects.map((o) => ({
          ...o,
          files: o.files.map(({ name, sha256, bytes }) => ({
            name,
            sha256,
            size: bytes.byteLength,
          })),
        })),
      },
    }),
  );
  const start = MAGIC.length + 4 + head.byteLength;
  const out = new Uint8Array(files.reduce((n, f) => n + f.bytes.byteLength, start));
  out.set(new TextEncoder().encode(MAGIC));
  new DataView(out.buffer).setUint32(MAGIC.length, head.byteLength);
  out.set(head, MAGIC.length + 4);
  let at = start;
  for (const { bytes } of files) {
    out.set(bytes, at);
    at += bytes.byteLength;
  }
  return out;
}

export function decodeMove(body: Uint8Array): Sent {
  const bad = () => new MoveRefused(400, "Not a move");
  if (new TextDecoder().decode(body.subarray(0, MAGIC.length)) !== MAGIC) throw bad();
  const size = new DataView(body.buffer, body.byteOffset).getUint32(MAGIC.length);
  let at = MAGIC.length + 4 + size;
  try {
    const { parts, moved } = JSON.parse(
      new TextDecoder().decode(body.subarray(MAGIC.length + 4, at)),
    );
    for (const o of moved.objects)
      for (const f of o.files) {
        if (!Number.isInteger(f.size) || f.size < 0 || at + f.size > body.byteLength) throw bad();
        f.bytes = body.slice(at, at + f.size);
        at += f.size;
        delete f.size;
      }
    return { parts, moved };
  } catch {
    throw bad();
  }
}

/** The most a move may carry: what a host holds in memory at once. */
const MAX_MOVE = 512 * 1024 * 1024;

/** The move in a request or a response, up to the most a move may carry. */
export const readMove = async (
  from: { body: ReadableStream | null },
  most = MAX_MOVE,
): Promise<Sent> =>
  decodeMove(
    await readUpTo(from, Math.min(most, MAX_MOVE), "The application is too large to move"),
  );

/** A body of at most `max` bytes; `why` it is refused otherwise. */
export async function readUpTo(
  { body }: { body: ReadableStream | null },
  max: number,
  why: string,
): Promise<Uint8Array> {
  const chunks: Uint8Array[] = [];
  let size = 0;
  const reader = body?.getReader();
  for (let next = await reader?.read(); next && !next.done; next = await reader?.read()) {
    size += next.value.byteLength;
    if (size > max) {
      await reader?.cancel();
      throw new MoveRefused(413, why);
    }
    chunks.push(next.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.byteLength;
  }
  return out;
}
