// What is done with the pixels of a picture.

import type { Area } from "./job.js";

/** Red, green, blue and how solid it is, a byte each. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** Is any of it see-through? */
export function isClear({ data }: Pixels): boolean {
  for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true;
  return false;
}

/** As EXIF says how it is stored (2 to 8): each row of the new picture is a row or a column of the
 * old one, from one end or the other. */
export function turned(its: Pixels, turn: number): Pixels {
  if (turn < 2 || turn > 8) return its;
  const { width: w, height: h } = its;
  const from = wordsOf(its);
  const across = turn >= 5;
  const [width, height] = across ? [h, w] : [w, h];
  const out = new Uint32Array(width * height);
  // where the first pixel is, and how far the next one and the next row are
  const [start, next, row] = (
    {
      2: [w - 1, -1, w],
      3: [w * h - 1, -1, -w],
      4: [w * (h - 1), 1, -w],
      5: [0, w, 1],
      6: [w * (h - 1), -w, 1],
      7: [w * h - 1, -w, -1],
      8: [w - 1, w, -1],
    } as Record<number, [number, number, number]>
  )[turn] as [number, number, number];
  for (let y = 0, to = 0; y < height; y++)
    for (let x = 0, at = start + y * row; x < width; x++, at += next)
      out[to++] = from[at] as number;
  return { width, height, data: new Uint8Array(out.buffer) };
}
function wordsOf({ data }: Pixels): Uint32Array {
  const whole = data.byteOffset % 4 ? data.slice() : data;
  return new Uint32Array(whole.buffer, whole.byteOffset, whole.byteLength >> 2);
}

/** The EXIF number of a turn to the right by so many degrees, then a mirror. */
export const exifOf = (degrees: number, mirror: boolean): number =>
  (mirror ? [2, 5, 4, 7] : [1, 6, 3, 8])[(((degrees / 90) % 4) + 4) % 4] as number;

/** The EXIF number that says at once what two say one after the other. */
export function both(first: number, then: number): number {
  const data = Uint8Array.from({ length: 24 }, (_, i) => i);
  const sample = { width: 3, height: 2, data };
  const wanted = turned(turned(sample, first), then);
  for (let turn = 1; turn <= 8; turn++) {
    const its = turned(sample, turn);
    if (its.width === wanted.width && its.data.every((b, i) => b === wanted.data[i])) return turn;
  }
  return 1;
}

/** The part of it in `area`, of whole pixels. */
export function cut({ width, data }: Pixels, { left, top, width: w, height: h }: Area): Pixels {
  const out = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const from = ((top + y) * width + left) * 4;
    out.set(data.subarray(from, from + w * 4), y * w * 4);
  }
  return { width: w, height: h, data: out };
}

/** An area as whole pixels inside the picture: all those it touches. Undefined when it is outside. */
export function within(
  { left, top, width, height }: Area,
  size: { width: number; height: number },
): Area | undefined {
  const [x1, y1] = [Math.max(0, Math.floor(left)), Math.max(0, Math.floor(top))];
  const x2 = Math.min(size.width, Math.ceil(left + width));
  const y2 = Math.min(size.height, Math.ceil(top + height));
  return x2 > x1 && y2 > y1 ? { left: x1, top: y1, width: x2 - x1, height: y2 - y1 } : undefined;
}

/** The largest part of a picture that has a shape, in its middle. */
export function shaped(
  { width, height }: { width: number; height: number },
  [wide, high]: [number, number],
): Area {
  const w = Math.max(1, Math.min(width, Math.round((height * wide) / high)));
  const h = Math.max(1, Math.min(height, Math.round((width * high) / wide)));
  return { left: (width - w) >> 1, top: (height - h) >> 1, width: w, height: h };
}

/** Made smaller: each new pixel is the mean of those it covers, by how much of each and how solid
 * they are. */
export function scaled(its: Pixels, w: number, h: number): Pixels {
  const { width, height, data } = its;
  if (w >= width && h >= height) return its;
  const out = new Uint8Array(w * h * 4);
  const columns = covers(width, w);
  const rows = covers(height, h);
  const row = new Float32Array(w * 4);
  for (let y = 0; y < h; y++) {
    row.fill(0);
    const [top, tall] = rows[y] as Cover;
    for (let i = 0; i < tall.length; i++) {
      const start = (top + i) * width;
      const share = (tall[i] as number) / 255;
      for (let x = 0; x < w; x++) {
        const [left, wide] = columns[x] as Cover;
        let [r, g, b, a] = [0, 0, 0, 0];
        for (let j = 0; j < wide.length; j++) {
          const at = (start + left + j) * 4;
          const part = (wide[j] as number) * (data[at + 3] as number);
          r += part * (data[at] as number);
          g += part * (data[at + 1] as number);
          b += part * (data[at + 2] as number);
          a += part;
        }
        const at = x * 4;
        (row[at] as number) += r * share;
        (row[at + 1] as number) += g * share;
        (row[at + 2] as number) += b * share;
        (row[at + 3] as number) += a * share;
      }
    }
    for (let at = 0, to = y * w * 4; at < row.length; at += 4, to += 4) {
      const solid = row[at + 3] as number;
      if (solid <= 0) continue;
      out[to] = (row[at] as number) / solid + 0.5;
      out[to + 1] = (row[at + 1] as number) / solid + 0.5;
      out[to + 2] = (row[at + 2] as number) / solid + 0.5;
      out[to + 3] = solid * 255 + 0.5;
    }
  }
  return { width: w, height: h, data: out };
}
/** The first pixel a new one covers, and the share of it that each has. */
type Cover = [number, Float32Array];
function covers(from: number, to: number): Cover[] {
  const size = from / to;
  return Array.from({ length: to }, (_, i) => {
    const [start, end] = [i * size, Math.min(from, (i + 1) * size)];
    const first = Math.floor(start + 1e-9);
    const shares = new Float32Array(Math.max(1, Math.ceil(end - 1e-6) - first));
    shares.forEach((_, j) => {
      shares[j] = (Math.min(end, first + j + 1) - Math.max(start, first + j)) / (end - start);
    });
    return [first, shares];
  });
}

/** On white: what has no see-through pixels is written of it. */
export function onWhite(its: Pixels): Pixels {
  const data = its.data.slice();
  for (let i = 0; i < data.length; i += 4) {
    const solid = data[i + 3] as number;
    if (solid === 255) continue;
    for (let c = i; c < i + 3; c++)
      data[c] = ((data[c] as number) * solid + 255 * (255 - solid)) / 255 + 0.5;
    data[i + 3] = 255;
  }
  return { ...its, data };
}

/** Black, in place. */
export function blacken({ width, data }: Pixels, { left, top, width: w, height: h }: Area) {
  for (let y = top; y < top + h; y++)
    for (let at = (y * width + left) * 4, end = at + w * 4; at < end; at += 4) {
      data.fill(0, at, at + 3);
      data[at + 3] = 255;
    }
}
/** Squares of one colour each, in place: so large that only a few are on the shorter side of the
 * area, whatever its size. */
export function coarsen(its: Pixels, area: Area) {
  const side = Math.max(16, Math.ceil(Math.min(area.width, area.height) / 6));
  const { width, data } = its;
  const [right, below] = [area.left + area.width, area.top + area.height];
  for (let top = area.top; top < below; top += side)
    for (let left = area.left; left < right; left += side) {
      const [x2, y2] = [Math.min(right, left + side), Math.min(below, top + side)];
      const sum = [0, 0, 0, 0];
      for (let y = top; y < y2; y++)
        for (let at = (y * width + left) * 4, end = at + (x2 - left) * 4; at < end; at += 4)
          for (let c = 0; c < 4; c++) (sum[c] as number) += data[at + c] as number;
      const count = (x2 - left) * (y2 - top);
      // few colours, so that the squares say little of what was there
      const mean = sum.map((s, c) => (c === 3 ? s / count : Math.round(s / count / 17) * 17));
      for (let y = top; y < y2; y++)
        for (let x = left; x < x2; x++) data.set(mean, (y * width + x) * 4);
    }
}

/** `over` on `its`, in place, its upper left corner at a place; `strength` from 0 to 1. */
export function laid(its: Pixels, over: Pixels, left: number, top: number, strength: number) {
  const { width, height, data } = its;
  for (let y = Math.max(0, -top); y < over.height && top + y < height; y++)
    for (let x = Math.max(0, -left); x < over.width && left + x < width; x++) {
      const from = (y * over.width + x) * 4;
      const a = ((over.data[from + 3] as number) / 255) * strength;
      if (!a) continue;
      const to = ((top + y) * width + left + x) * 4;
      const under = (data[to + 3] as number) / 255;
      const all = a + under * (1 - a);
      for (let c = 0; c < 3; c++)
        data[to + c] =
          ((over.data[from + c] as number) * a + (data[to + c] as number) * under * (1 - a)) / all +
          0.5;
      data[to + 3] = all * 255 + 0.5;
    }
}
