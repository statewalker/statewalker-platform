// PNG in, a smaller JPEG out (statewalker-root#705: "one PNG read as a smaller JPG"). The PNG is
// inflated with the platform's own `DecompressionStream` (every runtime has it), scaled by
// averaging boxes of pixels, and encoded by jpeg-js (pure JavaScript, so it runs on every host).
// Handles 8-bit, non-interlaced PNGs (grey, RGB, palette, with or without alpha): enough for the
// prototype; anything else is refused by name.

import jpeg from "jpeg-js";

export interface Pixels {
  width: number;
  height: number;
  /** RGBA, 4 bytes a pixel. */
  data: Uint8Array;
}

async function inflate(bytes: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([bytes as Uint8Array<ArrayBuffer>])
    .stream()
    .pipeThrough(new DecompressionStream("deflate"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const CHANNELS: Record<number, number> = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

export async function decodePng(png: Uint8Array): Promise<Pixels> {
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = 0;
  let interlace = 0;
  let palette: Uint8Array = new Uint8Array();
  let alpha: Uint8Array = new Uint8Array();
  const idat: Uint8Array[] = [];
  for (let at = 8; at < png.length; ) {
    const length = view.getUint32(at);
    const kind = String.fromCharCode(...png.subarray(at + 4, at + 8));
    const data = png.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = view.getUint32(at + 8);
      height = view.getUint32(at + 12);
      [depth = 0, type = 0, , , interlace = 0] = data.subarray(8, 13);
    } else if (kind === "PLTE") palette = data;
    else if (kind === "tRNS") alpha = data;
    else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
    at += 12 + length;
  }
  const channels = CHANNELS[type];
  if (depth !== 8 || interlace || !channels)
    throw new Error(
      `PNG not supported by the prototype: depth ${depth}, type ${type}, interlace ${interlace}`,
    );
  const joined = new Uint8Array(idat.reduce((n, d) => n + d.length, 0));
  let offset = 0;
  for (const d of idat) {
    joined.set(d, offset);
    offset += d.length;
  }
  const raw = await inflate(joined);
  const stride = width * channels;
  const rows = new Uint8Array(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const line = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? (rows[y * stride + x - channels] ?? 0) : 0;
      const b = y > 0 ? (rows[(y - 1) * stride + x] ?? 0) : 0;
      const c = x >= channels && y > 0 ? (rows[(y - 1) * stride + x - channels] ?? 0) : 0;
      const p = a + b - c;
      const pa = Math.abs(p - a);
      const pb = Math.abs(p - b);
      const pc = Math.abs(p - c);
      const predicted =
        [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter ?? 0] ?? 0;
      rows[y * stride + x] = ((line[x] ?? 0) + predicted) & 0xff;
    }
  }
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const s = rows.subarray(i * channels, (i + 1) * channels);
    const [r = 0, g = 0, b = 0, a = 255] =
      type === 0
        ? [s[0], s[0], s[0]]
        : type === 4
          ? [s[0], s[0], s[0], s[1]]
          : type === 3
            ? [...palette.subarray((s[0] ?? 0) * 3, (s[0] ?? 0) * 3 + 3), alpha[s[0] ?? 0] ?? 255]
            : [...s];
    data.set([r, g, b, a], i * 4);
  }
  return { width, height, data };
}

/** `width` wide, the height kept in proportion; each pixel the average of the box it covers. */
export function scale(image: Pixels, width: number): Pixels {
  const w = Math.max(1, Math.min(width, image.width));
  const h = Math.max(1, Math.round((image.height * w) / image.width));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const x0 = Math.floor((x * image.width) / w);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * image.width) / w));
      const y0 = Math.floor((y * image.height) / h);
      const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * image.height) / h));
      const sum = [0, 0, 0, 0];
      for (let sy = y0; sy < y1; sy++)
        for (let sx = x0; sx < x1; sx++)
          for (let k = 0; k < 4; k++)
            sum[k] = (sum[k] ?? 0) + (image.data[(sy * image.width + sx) * 4 + k] ?? 0);
      const n = (x1 - x0) * (y1 - y0);
      data.set(
        sum.map((v) => Math.round(v / n)),
        (y * w + x) * 4,
      );
    }
  return { width: w, height: h, data };
}

/** Pixels as a JPEG (alpha dropped onto white). */
export function encodeJpeg(image: Pixels, quality = 80): Uint8Array {
  const data = new Uint8Array(image.data.length);
  for (let i = 0; i < image.data.length; i += 4) {
    const a = (image.data[i + 3] ?? 255) / 255;
    for (let k = 0; k < 3; k++)
      data[i + k] = Math.round((image.data[i + k] ?? 0) * a + 255 * (1 - a));
    data[i + 3] = 255;
  }
  const { data: out } = jpeg.encode({ width: image.width, height: image.height, data }, quality);
  return new Uint8Array(out.buffer, out.byteOffset, out.byteLength).slice();
}
