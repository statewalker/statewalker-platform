// Arrow's own files as the stream DuckDB reads. A file (.arrow, .feather) is that stream between a
// first word and a table of contents. Its columns may be compressed, as pandas writes them, which
// DuckDB-Wasm does not read: they are put back here, the messages around them changed in place.

import { decompress as unzstd } from "fzstd";

/** The most bytes the columns take, once they are out. */
const MOST = 2_000_000_000;
const CONTINUES = 0xffffffff;
const DICTIONARY = 2;
const ROWS = 3;

/** A block of LZ4 at `from`, added to `out` at `at`; answers where the output ends. */
function block(data: Uint8Array, from: number, to: number, out: Uint8Array, at: number): number {
  let i = from;
  const length = (n: number) => {
    let all = n;
    if (n === 15) {
      let more: number;
      do {
        more = data[i++] as number;
        all += more;
      } while (more === 255);
    }
    return all;
  };
  while (i < to) {
    const token = data[i++] as number;
    const plain = length(token >> 4);
    if (i + plain > to || at + plain > out.length) throw new Error("its LZ4 data is broken");
    out.set(data.subarray(i, i + plain), at);
    i += plain;
    at += plain;
    // the last part has no copy after it
    if (i >= to) break;
    const back = (data[i] as number) | ((data[i + 1] as number) << 8);
    i += 2;
    const copied = length(token & 15) + 4;
    if (!back || back > at || at + copied > out.length) throw new Error("its LZ4 data is broken");
    // it may repeat what it writes itself
    for (let end = at + copied; at < end; at++) out[at] = out[at - back] as number;
  }
  return at;
}

/** LZ4 in its frame, of `size` bytes once out. */
export function unlz4(data: Uint8Array, size: number): Uint8Array {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  if (view.getUint32(0, true) !== 0x184d2204) throw new Error("its LZ4 data is broken");
  const flags = data[4] as number;
  // sum of each block, size of the content, sum of the content, name of a dictionary
  let i = 7 + (flags & 8 ? 8 : 0) + (flags & 1 ? 4 : 0);
  const out = new Uint8Array(size);
  let at = 0;
  for (;;) {
    const head = view.getUint32(i, true);
    i += 4;
    if (!head) break;
    const length = head & 0x7fffffff;
    if (head >>> 31) {
      out.set(data.subarray(i, i + length), at);
      at += length;
    } else at = block(data, i, i + length, out, at);
    i += length + (flags & 16 ? 4 : 0);
  }
  if (at !== size) throw new Error("its LZ4 data is broken");
  return out;
}

/** Where field `n` of the FlatBuffers table at `table` stands; 0 when it has none. */
function field(view: DataView, table: number, n: number): number {
  const names = table - view.getInt32(table, true);
  const slot = 4 + 2 * n;
  const offset = slot < view.getUint16(names, true) ? view.getUint16(names + slot, true) : 0;
  return offset && table + offset;
}
const follow = (view: DataView, at: number) => at + view.getUint32(at, true);

/** The columns of a batch of rows out of their compression, `meta` told where they are now;
 * undefined when they are not compressed. */
function unpacked(meta: Uint8Array, body: Uint8Array): Uint8Array | undefined {
  const view = new DataView(meta.buffer, meta.byteOffset, meta.byteLength);
  const message = follow(view, 0);
  const kind = view.getUint8(field(view, message, 1));
  if (kind !== DICTIONARY && kind !== ROWS) return undefined;
  let batch = follow(view, field(view, message, 2));
  if (kind === DICTIONARY) batch = follow(view, field(view, batch, 1));
  const compression = field(view, batch, 3);
  if (!compression) return undefined;
  const codec = field(view, follow(view, compression), 0);
  const zstd = !!codec && view.getInt8(codec) === 1;
  const buffers = follow(view, field(view, batch, 2));
  const count = view.getUint32(buffers, true);
  const from = new DataView(body.buffer, body.byteOffset, body.byteLength);
  const parts: { at: number; bytes: Uint8Array }[] = [];
  let end = 0;
  for (let i = 0; i < count; i++) {
    const place = buffers + 4 + 16 * i;
    const offset = Number(view.getBigInt64(place, true));
    const length = Number(view.getBigInt64(place + 8, true));
    let bytes = body.subarray(offset, offset + length);
    if (length) {
      const size = Number(from.getBigInt64(offset, true));
      bytes = bytes.subarray(8);
      if (size > MOST - end) throw new Error("its columns are too large");
      // -1: this one is as it is
      if (size >= 0)
        bytes = zstd ? unzstd(bytes, new Uint8Array(size)) : size ? unlz4(bytes, size) : bytes;
    }
    view.setBigInt64(place, BigInt(end), true);
    view.setBigInt64(place + 8, BigInt(bytes.length), true);
    parts.push({ at: end, bytes });
    end += (bytes.length + 63) & ~63;
  }
  const out = new Uint8Array(end);
  for (const { at, bytes } of parts) out.set(bytes, at);
  view.setBigInt64(field(view, message, 3), BigInt(end), true);
  // no compression any more
  view.setUint16(batch - view.getInt32(batch, true) + 4 + 2 * 3, 0, true);
  return out;
}

/** The stream of an Arrow file, or of a stream itself, its columns not compressed. */
export function arrowStream(file: Uint8Array): Uint8Array {
  const word = String.fromCharCode(...file.subarray(0, 6));
  if (word.startsWith("FEA1"))
    throw new Error("it is of the first version of Feather: write it again as the second");
  const own = word === "ARROW1" ? file.subarray(8) : file;
  const view = new DataView(own.buffer, own.byteOffset, own.byteLength);
  const out: Uint8Array[] = [];
  let changed = false;
  for (let at = 0; at + 4 <= own.length; ) {
    const from = at;
    let length = view.getUint32(at, true);
    at += 4;
    if (length === CONTINUES) {
      length = view.getUint32(at, true);
      at += 4;
    }
    if (!length) {
      out.push(own.subarray(from, at));
      break;
    }
    if (at + length > own.length) throw new Error("it is no Arrow file, or not whole");
    const head = own.slice(from, at + length);
    const meta = head.subarray(at - from);
    const its = new DataView(meta.buffer, meta.byteOffset, meta.byteLength);
    const size = field(its, follow(its, 0), 3);
    at += length;
    const body = own.subarray(at, at + (size ? Number(its.getBigInt64(size, true)) : 0));
    at += body.length;
    const now = unpacked(meta, body);
    changed ||= !!now;
    out.push(head, now ?? body);
  }
  if (!changed) return own;
  const all = new Uint8Array(out.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of out) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}
