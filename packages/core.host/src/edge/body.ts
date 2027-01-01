// A request's body read up to a limit: what one request brings is held in the memory every runtime of
// the host shares, so a longer one is refused before it is read, never kept.

export { MAX_BYTES } from "../index.js";

/** The longest body of a request that is JSON, in bytes. */
export const MAX_JSON = 32 * 1024 * 1024;
/** That of an exported runtime, which comes back whole in one document. */
export const MAX_IMPORT = 2 * MAX_JSON;
/** A body over the limit: answered with 413. */
export class TooLong extends Error {
  constructor(readonly max: number) {
    super(`The request is too long: at most ${max / 1024 / 1024} MB`);
  }
}

/** A request's body; `TooLong` when it has more than `max` bytes. */
export async function bytesOf(request: Request, max: number): Promise<Uint8Array<ArrayBuffer>> {
  if (Number(request.headers.get("content-length")) > max) throw new TooLong(max);
  // some browsers give a Request no stream
  const reader = request.body?.getReader();
  if (!reader) {
    const whole = new Uint8Array(await request.arrayBuffer());
    if (whole.length > max) throw new TooLong(max);
    return whole;
  }
  const parts: Uint8Array[] = [];
  let size = 0;
  for (let r = await reader.read(); !r.done; r = await reader.read()) {
    size += r.value.length;
    if (size > max) {
      void reader.cancel().catch(() => {});
      throw new TooLong(max);
    }
    parts.push(r.value);
  }
  const body = new Uint8Array(size);
  let at = 0;
  for (const part of parts) {
    body.set(part, at);
    at += part.length;
  }
  return body;
}

/** A request's body as JSON; `fallback` when it has none. Fails on one that is no JSON. */
export async function jsonOf(
  request: Request,
  fallback?: unknown,
  max = MAX_JSON,
): Promise<unknown> {
  const text = new TextDecoder().decode(await bytesOf(request, max));
  return text || fallback === undefined ? JSON.parse(text) : fallback;
}
