// The pictures of a text, checked before they are drawn: the library that draws them trusts them.

import { decode } from "fast-png";

export interface Drawable {
  kind: "png" | "jpeg";
  /** As it is shown: a camera may say that it stands upright. */
  width: number;
  height: number;
}

/** What a picture is, by its bytes, or why it can't be drawn. */
export function pictureOf(bytes: Uint8Array, pixels: number): Drawable | string {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length > 24 && view.getUint32(0) === 0x89504e47) {
    const [width, height] = [view.getUint32(16), view.getUint32(20)];
    if (width * height > pixels) return "too large";
    try {
      decode(bytes);
    } catch {
      return "damaged";
    }
    return { kind: "png", width, height };
  }
  if (bytes.length < 4 || view.getUint16(0) !== 0xffd8) return "not a PNG or JPEG";
  let across = false;
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) break;
    const mark = bytes[at + 1] as number;
    // a frame's header holds the size
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const [width, height] = [view.getUint16(at + 7), view.getUint16(at + 5)];
      if (!width || !height) break;
      if (width * height > pixels) return "too large";
      return across
        ? { kind: "jpeg", width: height, height: width }
        : { kind: "jpeg", width, height };
    }
    if (mark === 0xe1)
      across ||= turnIn(bytes.subarray(at + 4, at + 2 + view.getUint16(at + 2))) > 4;
    at += mark === 0xff ? 1 : 2 + view.getUint16(at + 2);
  }
  return "damaged";
}

/** How the EXIF block of a JPEG says it is to be turned: 5 to 8 exchange its sides. */
function turnIn(block: Uint8Array): number {
  const view = new DataView(block.buffer, block.byteOffset, block.byteLength);
  if (block.length < 16 || view.getUint32(0) !== 0x45786966) return 1;
  const little = view.getUint16(6) === 0x4949;
  const first = 6 + view.getUint32(10, little);
  if (first + 2 > block.length) return 1;
  const count = view.getUint16(first, little);
  for (let i = 0, at = first + 2; i < count && at + 12 <= block.length; i++, at += 12)
    if (view.getUint16(at, little) === 0x0112) return view.getUint16(at + 8, little);
  return 1;
}
