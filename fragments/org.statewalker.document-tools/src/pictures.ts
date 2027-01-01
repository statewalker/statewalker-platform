// The pictures of a text, checked before they are drawn: the library that draws them trusts them.

import { decode } from "fast-png";

export interface Drawable {
  kind: "png" | "jpeg";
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
  for (let at = 2; at + 9 < bytes.length; ) {
    if (bytes[at] !== 0xff) break;
    const mark = bytes[at + 1] as number;
    // a frame's header holds the size
    if (mark >= 0xc0 && mark <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(mark)) {
      const [width, height] = [view.getUint16(at + 7), view.getUint16(at + 5)];
      if (!width || !height) break;
      return width * height > pixels ? "too large" : { kind: "jpeg", width, height };
    }
    at += mark === 0xff ? 1 : 2 + view.getUint16(at + 2);
  }
  return "damaged";
}
