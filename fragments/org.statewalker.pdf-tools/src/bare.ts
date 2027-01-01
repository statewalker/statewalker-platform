// Photos without what they say of themselves: the camera, the place, a title, a small picture of the
// whole. The pixels stay as they are packed.

/** A JPEG without its comments and all the parts programs added, but for what its colours need.
 * Undefined when it can't be followed. */
export function bareJpeg(bytes: Uint8Array): Uint8Array | undefined {
  const kept: Uint8Array[] = [];
  const size = (at: number) => ((bytes[at] ?? 0) << 8) | (bytes[at + 1] ?? 0);
  let at = bytes.indexOf(0xff);
  if (at < 0 || bytes[at + 1] !== 0xd8) return undefined;
  kept.push(bytes.subarray(at, at + 2));
  at += 2;
  while (at < bytes.length) {
    // anything before the next mark says nothing
    while (at < bytes.length && !(bytes[at] === 0xff && (bytes[at + 1] ?? 0xff) !== 0xff)) at++;
    if (at >= bytes.length) break;
    const mark = bytes[at + 1] as number;
    if (mark === 0xd9) break;
    if (mark === 0 || mark === 1 || (mark >= 0xd0 && mark <= 0xd8)) {
      at += 2;
      continue;
    }
    const length = size(at + 2);
    if (length < 2) return undefined;
    let end = at + 2 + length;
    if (mark === 0xda) {
      // the pixels go on to the next mark that is none of theirs
      while (end < bytes.length) {
        const next = bytes[end + 1] ?? 0;
        if (bytes[end] === 0xff && next !== 0 && next !== 0xff && !(next >= 0xd0 && next <= 0xd7))
          break;
        end++;
      }
    }
    // Adobe's says how the colours are meant
    const adobe = mark === 0xee && String.fromCharCode(...bytes.subarray(at + 4, at + 9));
    if (adobe === "Adobe")
      kept.push(Uint8Array.of(0xff, 0xee, 0, 14), bytes.subarray(at + 4, at + 16));
    else if (!(mark >= 0xe0 && mark <= 0xef) && mark !== 0xfe) kept.push(bytes.subarray(at, end));
    at = end;
  }
  return joined([...kept, Uint8Array.of(0xff, 0xd9)]);
}

const BOXES = new Set(["jP  ", "ftyp", "rreq", "jp2h", "jpch", "jplh", "ftbl", "jp2c"]);
/** The same of a JPEG 2000: what its other boxes and its comments say becomes nothing, in place. */
export function bareJpx(bytes: Uint8Array): Uint8Array | undefined {
  const made = bytes.slice();
  const view = new DataView(made.buffer);
  const pixels = (from: number, end: number) => {
    // the header, then that of each part, before its pixels
    let at = from + 2;
    let part: number | undefined;
    while (at + 4 <= end) {
      const mark = view.getUint16(at);
      if (mark === 0xffd9) return;
      if (mark === 0xff93) {
        if (!part || part <= at) return;
        at = part;
        part = undefined;
        continue;
      }
      const length = view.getUint16(at + 2);
      if (length < 2) return;
      if (mark === 0xff90 && at + 12 <= end) {
        const its = view.getUint32(at + 6);
        part = its ? at + its : end;
      }
      if (mark === 0xff64) made.fill(0x20, at + 6, Math.min(end, at + 2 + length));
      at += 2 + length;
    }
  };
  if (view.byteLength < 12) return undefined;
  if (view.getUint16(0) === 0xff4f) {
    pixels(0, made.length);
    return made;
  }
  for (let at = 0; at + 8 <= made.length; ) {
    const long = view.getUint32(at) === 1 && at + 16 <= made.length;
    const length = long ? Number(view.getBigUint64(at + 8)) : view.getUint32(at);
    const head = long ? 16 : 8;
    const end = length ? at + length : made.length;
    if (end < at + head || (length && length < head)) return undefined;
    const kind = String.fromCharCode(...made.subarray(at + 4, at + 8));
    if (kind === "jp2c") pixels(at + head, Math.min(end, made.length));
    else if (!BOXES.has(kind)) {
      made.set([0x66, 0x72, 0x65, 0x65], at + 4); // "free"
      made.fill(0, at + head, Math.min(end, made.length));
    }
    at = end;
  }
  return made;
}

function joined(parts: readonly Uint8Array[]): Uint8Array {
  const made = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    made.set(part, at);
    at += part.length;
  }
  return made;
}
