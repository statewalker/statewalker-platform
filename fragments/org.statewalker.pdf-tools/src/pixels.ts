// Pixels made fewer, and pixels as a PDF keeps them.

import type { Pixels } from "./jpeg.js";

/** The picture made smaller: each new pixel is the mean of those it covers, by how much of each. */
export function scaled({ width, height, data }: Pixels, to: number): Pixels {
  const scale = to / Math.max(width, height);
  if (scale >= 1) return { width, height, data };
  const [w, h] = [Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale))];
  const out = new Uint8Array(w * h * 4);
  const columns = covers(width, w);
  const rows = covers(height, h);
  const row = new Float32Array(w * 3);
  for (let y = 0; y < h; y++) {
    row.fill(0);
    const [top, tall] = rows[y] as Cover;
    tall.forEach((share, i) => {
      const start = (top + i) * width;
      for (let x = 0; x < w; x++) {
        const [left, wide] = columns[x] as Cover;
        let [r, g, b] = [0, 0, 0];
        for (let j = 0; j < wide.length; j++) {
          const at = (start + left + j) * 4;
          const part = wide[j] as number;
          r += part * (data[at] as number);
          g += part * (data[at + 1] as number);
          b += part * (data[at + 2] as number);
        }
        const at = x * 3;
        (row[at] as number) += r * share;
        (row[at + 1] as number) += g * share;
        (row[at + 2] as number) += b * share;
      }
    });
    for (let x = 0, at = y * w * 4; x < w; x++, at += 4) {
      out[at] = (row[x * 3] as number) + 0.5;
      out[at + 1] = (row[x * 3 + 1] as number) + 0.5;
      out[at + 2] = (row[x * 3 + 2] as number) + 0.5;
      out[at + 3] = 255;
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
    const first = Math.floor(start);
    const shares = new Float32Array(Math.max(1, Math.ceil(end - 1e-6) - first));
    shares.forEach((_, j) => {
      shares[j] = (Math.min(end, first + j + 1) - Math.max(start, first + j)) / (end - start);
    });
    return [first, shares];
  });
}

/** Undoes what makes rows pack well (PNG's filters; each row starts with the one it has). Undefined
 * when they are no such rows. */
export function unfiltered(data: Uint8Array, rowLength: number, pixel: number) {
  const rows = Math.floor(data.length / (rowLength + 1));
  const out = new Uint8Array(rows * rowLength);
  for (let y = 0; y < rows; y++) {
    const filter = data[y * (rowLength + 1)] as number;
    if (filter > 4) return undefined;
    const from = y * (rowLength + 1) + 1;
    const to = y * rowLength;
    for (let x = 0; x < rowLength; x++) {
      const left = x >= pixel ? (out[to + x - pixel] as number) : 0;
      const up = y ? (out[to + x - rowLength] as number) : 0;
      const corner = y && x >= pixel ? (out[to + x - rowLength - pixel] as number) : 0;
      const by = [0, left, up, (left + up) >> 1, filter === 4 ? nearest(left, up, corner) : 0];
      out[to + x] = (data[from + x] as number) + (by[filter] as number);
    }
  }
  return out;
}
/** Paeth's guess. */
function nearest(left: number, up: number, corner: number) {
  const guess = left + up - corner;
  const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - up), Math.abs(guess - corner)];
  return a <= b && a <= c ? left : b <= c ? up : corner;
}
