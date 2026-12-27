// Pictures as gray pixels, a byte each: Tesseract looks at nothing else, and a page in four colours
// takes four times the memory. PNG and JPEG are decoded in JavaScript, as Workers have no canvas.

import { decode as decodePng } from "fast-png";
import jpeg from "jpeg-js";

export interface Gray {
  width: number;
  height: number;
  data: Uint8Array;
}

/** A picture that can't be read: no PNG or JPEG, damaged, or with too many pixels. */
export class NoPicture extends Error {}

/** A pixel's gray on white paper; `a` from 0 to 1. */
const grayOf = (r: number, g: number, b: number, a: number) =>
  255 - (255 - (r * 0.299 + g * 0.587 + b * 0.114)) * a;

/** Pixels of 1 to 4 channels of 8 bits: gray, gray and alpha, RGB, RGBA. */
export function grayFrom(
  data: ArrayLike<number>,
  width: number,
  height: number,
  channels: number,
  max = 255,
): Gray {
  const out = new Uint8Array(width * height);
  const k = 255 / max;
  const alpha = channels === 2 || channels === 4;
  for (let p = 0, i = 0; p < out.length; p++, i += channels) {
    const r = (data[i] as number) * k;
    const g = channels > 2 ? (data[i + 1] as number) * k : r;
    const b = channels > 2 ? (data[i + 2] as number) * k : r;
    out[p] = grayOf(r, g, b, alpha ? (data[i + channels - 1] as number) / max : 1);
  }
  return { width, height, data: out };
}

/** Pixels of a bit, 1 white, each row from a byte of its own. */
export function grayFromBits(data: ArrayLike<number>, width: number, height: number): Gray {
  const row = Math.ceil(width / 8);
  const out = new Uint8Array(width * height);
  for (let y = 0, p = 0; y < height; y++)
    for (let x = 0; x < width; x++, p++)
      out[p] = ((data[y * row + (x >> 3)] as number) >> (7 - (x & 7))) & 1 ? 255 : 0;
  return { width, height, data: out };
}

/** The picture with at most `pixels`: halved, each pixel the mean of four, as often as it takes. */
export function smaller(picture: Gray, pixels: number): Gray {
  let its = picture;
  while (its.width * its.height > pixels && its.width > 1 && its.height > 1) {
    const { width, data } = its;
    const w = width >> 1;
    const h = its.height >> 1;
    const out = new Uint8Array(w * h);
    for (let y = 0, p = 0; y < h; y++)
      for (let x = 0, i = 2 * y * width; x < w; x++, p++, i += 2)
        out[p] =
          ((data[i] as number) +
            (data[i + 1] as number) +
            (data[i + width] as number) +
            (data[i + width + 1] as number)) >>
          2;
    its = { width: w, height: h, data: out };
  }
  return its;
}

/** The size a PNG says it has: a small file can unpack to gigabytes. */
function pngSize(bytes: Uint8Array): number {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  return bytes.length < 24 ? 0 : view.getUint32(16) * view.getUint32(20);
}

function fromPng(bytes: Uint8Array): Gray {
  const { width, height, depth, channels, data, palette } = decodePng(bytes);
  if (!palette && depth >= 8) return grayFrom(data, width, height, channels, 2 ** depth - 1);
  // values of 1 to 8 bits, packed, each row from a byte of its own: grays, or places in a palette
  const max = 2 ** depth - 1;
  const grays = palette
    ? palette.map(([r = 0, g = 0, b = 0, a = 255]) => grayOf(r, g, b, a / 255))
    : Array.from({ length: max + 1 }, (_, v) => (v * 255) / max);
  const row = Math.ceil((width * depth) / 8);
  const out = new Uint8Array(width * height);
  for (let y = 0, p = 0; y < height; y++)
    for (let x = 0; x < width; x++, p++) {
      const bit = x * depth;
      const byte = data[y * row + (bit >> 3)] as number;
      out[p] = grays[(byte >> (8 - depth - (bit & 7))) & max] ?? 255;
    }
  return { width, height, data: out };
}

function fromJpeg(bytes: Uint8Array, pixels: number): Gray {
  const { width, height, data } = jpeg.decode(bytes, {
    useTArray: true,
    formatAsRGBA: false,
    maxResolutionInMP: pixels / 1e6,
    maxMemoryUsageInMB: 512,
  });
  return grayFrom(data, width, height, 3);
}

/** The picture in `bytes`; throws `NoPicture`. */
export function pictureOf(bytes: Uint8Array, pixels: number): Gray {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return fromJpeg(bytes, pixels);
    if (bytes[0] === 0x89 && bytes[1] === 0x50 && pngSize(bytes) <= pixels) return fromPng(bytes);
  } catch (e) {
    throw new NoPicture(String(e));
  }
  throw new NoPicture("No PNG or JPEG, or too large");
}

/** The picture turned clockwise by a quarter, a half or three quarters. */
export function turned({ width, height, data }: Gray, degrees: number): Gray {
  const out = new Uint8Array(data.length);
  const quarter = degrees === 90 || degrees === 270;
  const w = quarter ? height : width;
  for (let y = 0, p = 0; y < height; y++)
    for (let x = 0; x < width; x++, p++) {
      const to =
        degrees === 90
          ? x * w + (w - 1 - y)
          : degrees === 270
            ? (width - 1 - x) * w + y
            : degrees === 180
              ? data.length - 1 - p
              : p;
      out[to] = data[p] as number;
    }
  return { width: w, height: quarter ? width : height, data: out };
}

/** The rows of a picture from `top` to `bottom`, as Tesseract takes them. */
export function rowsOf({ width, data }: Gray, top: number, bottom: number) {
  const out = new Uint8ClampedArray(width * (bottom - top) * 4);
  for (let p = top * width, i = 0; i < out.length; p++, i += 4) {
    out[i] = out[i + 1] = out[i + 2] = data[p] as number;
    out[i + 3] = 255;
  }
  return { data: out, width, height: bottom - top };
}
