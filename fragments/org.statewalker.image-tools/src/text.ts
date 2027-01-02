// A line of text as a picture, white with a dark edge, so that it is seen on light and on dark. Its
// letters are drawn here, from the outlines in the font.

import * as fontkit from "@cantoo/fontkit";
import type { Pixels } from "./pixels.js";

/** The rows that a pixel is looked at in, and its columns, for soft edges. */
const FINE = 4;
type Point = [number, number];

/** The text, as wide as asked; undefined when the font lacks one of its letters. */
export function lettered(text: string, bytes: Uint8Array, width: number): Pixels | undefined {
  const font = fontkit.create(bytes as never) as never as Font;
  const line = text.replace(/\s+/g, " ").trim();
  if (!line || [...line].some((c) => !font.hasGlyphForCodePoint(c.codePointAt(0) as number)))
    return undefined;
  const run = font.layout(line);
  const { ascent, descent } = font;
  const all = run.positions.reduce((sum, p) => sum + p.xAdvance, 0);
  // an edge around it, of a part of its height
  const units = ascent - descent;
  const edge = units * 0.05;
  const scale = width / (all + 2 * edge);
  const height = Math.max(1, Math.ceil((units + 2 * edge) * scale));
  const shapes: Point[][] = [];
  let x = edge;
  run.glyphs.forEach((glyph, i) => {
    const at = run.positions[i] as Position;
    const [dx, dy] = [x + at.xOffset, at.yOffset];
    const place = ([px, py]: Point): Point => [
      (px + dx) * scale * FINE,
      (ascent + edge - py - dy) * scale * FINE,
    ];
    for (const shape of flat(glyph.path.commands)) shapes.push(shape.map(place));
    x += at.xAdvance;
  });
  const inside = filled(shapes, width * FINE, height * FINE);
  const letters = soft(inside, width, height);
  const around = soft(
    grown(inside, width * FINE, height * FINE, edge * scale * FINE),
    width,
    height,
  );
  const data = new Uint8Array(width * height * 4);
  for (let i = 0; i < letters.length; i++) {
    const white = letters[i] as number;
    const dark = Math.max(white, (around[i] as number) * 0.6);
    const shade = dark ? (255 * white) / dark : 0;
    data.set([shade, shade, shade, dark * 255 + 0.5], i * 4);
  }
  return { width, height, data };
}
interface Position {
  xAdvance: number;
  xOffset: number;
  yOffset: number;
}
interface Font {
  ascent: number;
  descent: number;
  hasGlyphForCodePoint(code: number): boolean;
  layout(text: string): { glyphs: { path: { commands: Command[] } }[]; positions: Position[] };
}
interface Command {
  command: "moveTo" | "lineTo" | "quadraticCurveTo" | "bezierCurveTo" | "closePath";
  args: number[];
}

/** Outlines as straight lines. */
function flat(commands: readonly Command[]): Point[][] {
  const shapes: Point[][] = [];
  let shape: Point[] = [];
  for (const { command, args } of commands) {
    if (command === "moveTo") {
      shape = [];
      shapes.push(shape);
    }
    if (command === "closePath") continue;
    const points = Array.from(
      { length: args.length / 2 },
      (_, i): Point => [args[2 * i] as number, args[2 * i + 1] as number],
    );
    const from = shape.at(-1);
    if (points.length === 1 || !from) shape.push(points.at(-1) as Point);
    else for (let i = 1; i <= 8; i++) shape.push(between([from, ...points], i / 8));
  }
  return shapes;
}
/** The point of a curve at a part of its way. */
function between(points: readonly Point[], t: number): Point {
  let its = points;
  while (its.length > 1)
    its = its.slice(1).map(([x, y], i): Point => {
      const [a, b] = its[i] as Point;
      return [a + (x - a) * t, b + (y - b) * t];
    });
  return its[0] as Point;
}

/** What is inside the outlines: those that go around it more one way than the other. */
function filled(shapes: readonly Point[][], width: number, height: number): Uint8Array {
  const out = new Uint8Array(width * height);
  const crossings: [number, number][][] = Array.from({ length: height }, () => []);
  for (const shape of shapes)
    shape.forEach(([x1, y1], i) => {
      const [x2, y2] = shape[(i + 1) % shape.length] as Point;
      if (y1 === y2) return;
      const [low, high] = y1 < y2 ? [y1, y2] : [y2, y1];
      for (let y = Math.max(0, Math.ceil(low - 0.5)); y + 0.5 < high && y < height; y++)
        crossings[y]?.push([x1 + ((y + 0.5 - y1) * (x2 - x1)) / (y2 - y1), y1 < y2 ? 1 : -1]);
    });
  crossings.forEach((row, y) => {
    row.sort(([a], [b]) => a - b);
    let around = 0;
    row.forEach(([x, way], i) => {
      around += way;
      const next = row[i + 1];
      if (!around || !next) return;
      const from = Math.max(0, Math.ceil(x - 0.5));
      const to = Math.min(width, Math.ceil(next[0] - 0.5));
      if (to > from) out.fill(1, y * width + from, y * width + to);
    });
  });
  return out;
}
/** Wider on each side by so many points: first along the rows, then along the columns. */
function grown(its: Uint8Array, width: number, height: number, by: number): Uint8Array {
  const far = Math.max(1, Math.round(by));
  const along = (from: Uint8Array, count: number, length: number, step: number, row: number) => {
    const out = new Uint8Array(from.length);
    for (let r = 0; r < count; r++) {
      let last = Number.NEGATIVE_INFINITY;
      for (let i = 0; i < length + far; i++) {
        if (i < length && from[r * row + i * step]) last = i;
        const at = i - far;
        // one within reach on either side
        if (at >= 0 && last >= at - far) out[r * row + at * step] = 1;
      }
    }
    return out;
  };
  return along(along(its, height, width, 1, width), width, height, width, 1);
}
/** How much of each pixel is covered. */
function soft(its: Uint8Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height);
  for (let y = 0; y < height * FINE; y++)
    for (let x = 0; x < width * FINE; x++)
      if (its[y * width * FINE + x])
        (out[Math.floor(y / FINE) * width + Math.floor(x / FINE)] as number) += 1 / FINE ** 2;
  return out;
}
