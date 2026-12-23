// An image's size in pixels, read from its header: nothing is decoded.

export interface Size {
  width: number;
  height: number;
}

/** The frame headers of a JPEG (SOF0 to SOF15) but for DHT, JPG and DAC, which share their range. */
const isFrame = (marker: number) =>
  marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker);

function jpegSize(at: DataView): Size | undefined {
  for (let i = 2; i + 9 <= at.byteLength; ) {
    if (at.getUint8(i) !== 0xff) return undefined;
    const marker = at.getUint8(i + 1);
    if (marker === 0xff) {
      i++; // padding before a marker
      continue;
    }
    if (isFrame(marker)) return { height: at.getUint16(i + 5), width: at.getUint16(i + 7) };
    i += 2 + at.getUint16(i + 2);
  }
  return undefined;
}

function webpSize(at: DataView): Size | undefined {
  if (at.byteLength < 30) return undefined;
  const chunk = String.fromCharCode(...[12, 13, 14, 15].map((i) => at.getUint8(i)));
  const uint24 = (i: number) => at.getUint16(i, true) | (at.getUint8(i + 2) << 16);
  if (chunk === "VP8X") return { width: uint24(24) + 1, height: uint24(27) + 1 };
  if (chunk === "VP8 ")
    return { width: at.getUint16(26, true) & 0x3fff, height: at.getUint16(28, true) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = at.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1 };
  }
  return undefined;
}

/** The size of an image of `format` ("PNG", "JPEG", "GIF", "WEBP"); undefined when its header
 * does not hold one. */
export function sizeOf(format: string, bytes: Uint8Array): Size | undefined {
  const at = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (format === "PNG" && bytes.length >= 24)
    return { width: at.getUint32(16), height: at.getUint32(20) }; // IHDR
  if (format === "GIF" && bytes.length >= 10)
    return { width: at.getUint16(6, true), height: at.getUint16(8, true) };
  if (format === "JPEG") return jpegSize(at);
  if (format === "WEBP") return webpSize(at);
  return undefined;
}
