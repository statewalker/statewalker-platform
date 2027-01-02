// Pictures for the tests, made here.

import { readJpeg, readWebp } from "../src/codecs.js";
import { jpegDecoder, jpegEncoder, webpDecoder, webpEncoder } from "../src/generated/codec.js";
import { font } from "../src/generated/font.js";
import { formatOf } from "../src/parts.js";
import type { Pixels } from "../src/pixels.js";
import { readPng, writePng } from "../src/png.js";
import type { Tools } from "../src/work.js";

const bytesOf = (base64: string) => Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
const compiled = (base64: string) => new WebAssembly.Module(bytesOf(base64));

let made: Tools | undefined;
/** The codecs and the font, as the Worker has them: on Node, which compiles WebAssembly. */
export const tools = (): Tools => {
  made ??= {
    modules: {
      jpegDecoder: compiled(jpegDecoder),
      jpegEncoder: compiled(jpegEncoder),
      webpDecoder: compiled(webpDecoder),
      webpEncoder: compiled(webpEncoder),
    },
    font: () => bytesOf(font),
  };
  return made;
};

export type Colour = [number, number, number];
export const RED: Colour = [220, 30, 30];
export const GREEN: Colour = [30, 180, 60];
export const BLUE: Colour = [30, 60, 220];
export const YELLOW: Colour = [240, 220, 40];

/** A picture of four fields: above red and green, below blue and yellow. */
export function fields(width: number, height: number, alpha = 255): Pixels {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const row = y < height / 2 ? [RED, GREEN] : [BLUE, YELLOW];
      data.set([...(row[x < width / 2 ? 0 : 1] as Colour), alpha], (y * width + x) * 4);
    }
  return { width, height, data };
}
export const png = (pixels: Pixels) => writePng(pixels) as Promise<Uint8Array>;

/** What is on a picture, on Node. */
export async function pixelsOf(bytes: Uint8Array): Promise<Pixels> {
  const format = formatOf(bytes);
  const { modules } = tools();
  const its =
    format === "png"
      ? readPng(bytes)
      : format === "jpeg"
        ? await readJpeg(modules, bytes)
        : await readWebp(modules, bytes);
  return its as Pixels;
}
/** The colour at a point, given as parts of the width and height. */
export function at({ width, height, data }: Pixels, x: number, y: number): number[] {
  const i = (Math.floor(y * height) * width + Math.floor(x * width)) * 4;
  return [...data.subarray(i, i + 3)];
}
/** The names of the fields, from the upper left one: what a turned picture shows. */
export function seen(pixels: Pixels): string {
  const names = Object.entries({ R: RED, G: GREEN, B: BLUE, Y: YELLOW });
  const near = (its: number[]) =>
    names.find(([, c]) => its.every((n, i) => Math.abs(n - (c[i] as number)) < 30))?.[0] ?? "?";
  return [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ]
    .map(([x, y]) => near(at(pixels, x as number, y as number)))
    .join("");
}

const ascii = (text: string) => [...text].map((c) => c.charCodeAt(0));
/** A JPEG with what a camera writes: how it is to be turned, and words for the place. */
export function withCamera(jpeg: Uint8Array, turn: number, words = "GPS 48.85 N"): Uint8Array {
  const tiff = [
    ...ascii("Exif\0\0II*\0"),
    ...[8, 0, 0, 0, 2, 0],
    ...[0x12, 1, 3, 0, 1, 0, 0, 0, turn, 0, 0, 0],
    // Make, its text after the list
    ...[0x0f, 1, 2, 0, words.length + 1, 0, 0, 0, 38, 0, 0, 0],
    ...[0, 0, 0, 0],
    ...ascii(`${words}\0`),
  ];
  const note = [...ascii("A note of "), ...ascii(words)];
  const segment = (kind: number, body: number[]) => [
    0xff,
    kind,
    (body.length + 2) >> 8,
    (body.length + 2) & 255,
    ...body,
  ];
  const own = new Uint8Array([...segment(0xe1, tiff), ...segment(0xfe, note)]);
  const whole = new Uint8Array(jpeg.length + own.length);
  whole.set(jpeg.subarray(0, 2));
  whole.set(own, 2);
  whole.set(jpeg.subarray(2), 2 + own.length);
  return whole;
}
export const holds = (bytes: Uint8Array, text: string) =>
  Buffer.from(bytes).includes(Buffer.from(text));
