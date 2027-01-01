// PNG pictures: read into pixels, and written as small as they get without losing any.

import { decode } from "fast-png";
import { chunk, deflated, pngOf } from "./parts.js";
import { isClear, type Pixels } from "./pixels.js";

/** Undefined when it is damaged. Of two bytes for a colour the first is kept. */
export function readPng(bytes: Uint8Array): Pixels | undefined {
  let png: ReturnType<typeof decode>;
  try {
    png = decode(bytes);
  } catch {
    return undefined;
  }
  const { width, height, depth, channels, palette, transparency } = png;
  const out = new Uint8Array(width * height * 4);
  const wide = png.data as Uint8Array | Uint16Array;
  const bits = depth < 8 ? depth : 0;
  const rowLength = bits ? Math.ceil((width * bits) / 8) : width * channels;
  const most = (1 << bits) - 1;
  const value = (y: number, x: number, c: number) => {
    if (!bits) return wide[y * rowLength + x * channels + c] as number;
    const byte = wide[y * rowLength + ((x * bits) >> 3)] as number;
    return (byte >> (8 - bits - ((x * bits) & 7))) & most;
  };
  // gray of few bits goes over all shades
  const shade =
    depth === 16
      ? (v: number) => v >> 8
      : bits
        ? (v: number) => (v * 255) / most
        : (v: number) => v;
  for (let y = 0, to = 0; y < height; y++)
    for (let x = 0; x < width; x++, to += 4) {
      const first = value(y, x, 0);
      if (palette) {
        const [r = 0, g = 0, b = 0, a = 255] = palette[first] ?? [];
        out.set([r, g, b, a], to);
        continue;
      }
      if (channels < 3) {
        const gray = shade(first);
        out[to] = gray;
        out[to + 1] = gray;
        out[to + 2] = gray;
        out[to + 3] =
          channels === 2
            ? shade(value(y, x, 1))
            : transparency && first === transparency[0]
              ? 0
              : 255;
        continue;
      }
      const [g, b] = [value(y, x, 1), value(y, x, 2)];
      out[to] = shade(first);
      out[to + 1] = shade(g);
      out[to + 2] = shade(b);
      const left =
        transparency && first === transparency[0] && g === transparency[1] && b === transparency[2];
      out[to + 3] = channels === 4 ? shade(value(y, x, 3)) : left ? 0 : 255;
    }
  return { width, height, data: out };
}

/** In as few bytes a pixel as it needs: a table of colours, gray, or without what is see-through. */
export async function writePng(its: Pixels, profile?: Uint8Array): Promise<Uint8Array> {
  const { width, height, data } = its;
  const gray = isGray(its) && (!profile || isGrayProfile(profile));
  const table = gray ? undefined : coloursOf(its);
  const clear = isClear(its);
  const kind = table ? 3 : (gray ? 0 : 2) + (clear ? 4 : 0);
  const size = table ? 1 : gray ? (clear ? 2 : 1) : clear ? 4 : 3;
  const rows = new Uint8Array(height * (width * size + 1));
  const row = new Uint8Array(width * size);
  const before = new Uint8Array(width * size);
  for (let y = 0; y < height; y++) {
    for (let x = 0, from = y * width * 4, to = 0; x < width; x++, from += 4) {
      if (table) row[to++] = table.index.get(wordAt(data, from)) as number;
      else if (gray) {
        row[to++] = data[from] as number;
        if (clear) row[to++] = data[from + 3] as number;
      } else for (let c = 0; c < size; c++) row[to++] = data[from + c] as number;
    }
    filtered(row, before, size, rows.subarray(y * (row.length + 1)), !table);
    before.set(row);
  }
  const head = new Uint8Array(13);
  const view = new DataView(head.buffer);
  view.setUint32(0, width);
  view.setUint32(4, height);
  head.set([8, kind, 0, 0, 0], 8);
  const colours = table
    ? [
        chunk("PLTE", Uint8Array.from(table.colours.flatMap((c) => c.slice(0, 3)))),
        ...(clear
          ? [chunk("tRNS", Uint8Array.from(table.colours.map((c) => c[3] as number)))]
          : []),
      ]
    : [];
  return pngOf([
    chunk("IHDR", head),
    ...(profile && (gray || !isGrayProfile(profile))
      ? [chunk("iCCP", Uint8Array.of(0x69, 0x63, 0x63, 0, 0), await deflated(profile))]
      : []),
    ...colours,
    chunk("IDAT", await deflated(rows)),
    chunk("IEND"),
  ]);
}

export const isGrayProfile = (profile: Uint8Array) =>
  String.fromCharCode(...profile.subarray(16, 20)) === "GRAY";

export function isGray({ data }: Pixels): boolean {
  for (let i = 0; i < data.length; i += 4)
    if (data[i] !== data[i + 1] || data[i] !== data[i + 2]) return false;
  return true;
}
const wordAt = (data: Uint8Array, at: number) =>
  ((data[at] as number) << 24) |
  ((data[at + 1] as number) << 16) |
  ((data[at + 2] as number) << 8) |
  (data[at + 3] as number);
function coloursOf({ data }: Pixels) {
  const index = new Map<number, number>();
  const colours: number[][] = [];
  let last: number | undefined;
  for (let at = 0; at < data.length; at += 4) {
    const word = wordAt(data, at);
    if (word === last) continue;
    last = word;
    if (index.has(word)) continue;
    if (index.size === 256) return undefined;
    index.set(word, index.size);
    colours.push([...data.subarray(at, at + 4)]);
  }
  return { index, colours };
}

/** Writes a row in the way, of PNG's five, that leaves the smallest numbers: these pack best. */
function filtered(row: Uint8Array, up: Uint8Array, size: number, out: Uint8Array, tries: boolean) {
  let best = 0;
  if (tries) {
    let least = Number.POSITIVE_INFINITY;
    for (let way = 0; way < 5; way++) {
      let sum = 0;
      for (let x = 0; x < row.length && sum < least; x++) {
        const d = ((row[x] as number) - guess(way, row, up, x, size)) & 255;
        sum += d < 128 ? d : 256 - d;
      }
      if (sum < least) [least, best] = [sum, way];
    }
  }
  out[0] = best;
  for (let x = 0; x < row.length; x++)
    out[x + 1] = (row[x] as number) - guess(best, row, up, x, size);
}
function guess(way: number, row: Uint8Array, up: Uint8Array, x: number, size: number): number {
  if (way === 0) return 0;
  const left = x >= size ? (row[x - size] as number) : 0;
  if (way === 1) return left;
  const above = up[x] as number;
  if (way === 2) return above;
  if (way === 3) return (left + above) >> 1;
  const corner = x >= size ? (up[x - size] as number) : 0;
  const p = left + above - corner;
  const [a, b, c] = [Math.abs(p - left), Math.abs(p - above), Math.abs(p - corner)];
  return a <= b && a <= c ? left : b <= c ? above : corner;
}
