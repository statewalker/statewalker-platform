// Where a line of recognized text stands. A place is a matrix, as PDF has them: it takes the unit
// square, its lower left corner the origin, to where it stands.

export type Matrix = [number, number, number, number, number, number];

/** What takes a point by `n` first, then by `m`. */
export const times = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];

/** A line of text: `at` takes the unit square to the line, from its first letter to its last and
 * from the foot of its letters to their top; each word with its start and end along it, from 0 to 1. */
export interface PlacedLine {
  at: Matrix;
  words: [text: string, from: number, to: number][];
}

/** From a picture turned clockwise to the picture as it was, both as unit squares. */
const BACK: Record<number, Matrix> = {
  90: [0, 1, -1, 0, 1, 0],
  180: [-1, 0, 0, -1, 1, 1],
  270: [0, -1, 1, 0, 0, 1],
};

/** The lines of a picture that was turned clockwise, in the picture as it was. */
export const turnedBack = (lines: PlacedLine[], degrees: number): PlacedLine[] => {
  const back = BACK[degrees];
  return back ? placed(lines, back) : lines;
};

/** The lines of a picture where it stands. */
export const placed = (lines: readonly PlacedLine[], place: Matrix): PlacedLine[] =>
  lines.map(({ at, words }) => ({ at: short(times(place, at)), words }));

const short = (m: Matrix) => m.map((n) => Number(n.toFixed(5))) as Matrix;

interface Box {
  text: string;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** The most a line may lean: a scan that lies askew. */
const LEAN = 0.15;
const middle = (all: number[]) => all.sort((a, b) => a - b)[all.length >> 1] ?? 0;

/** A line of words in a picture of so many pixels. A scan may lie a little askew: the line goes
 * through the feet of its words. */
export function lineOf(words: readonly Box[], width: number, height: number): PlacedLine {
  const left = Math.min(...words.map((w) => w.left));
  const right = Math.max(...words.map((w) => w.right), left + 1);
  const tall = Math.max(1, middle(words.map((w) => w.bottom - w.top)));
  const feet = words.map((w) => ({ x: (w.left + w.right) / 2, y: w.bottom, n: w.right - w.left }));
  const sum = feet.reduce((s, { n }) => s + n, 0) || 1;
  const mean = (of: (f: (typeof feet)[number]) => number) =>
    feet.reduce((s, f) => s + of(f) * f.n, 0) / sum;
  const [x, y] = [mean((f) => f.x), mean((f) => f.y)];
  const spread = mean((f) => (f.x - x) ** 2);
  // two words, one with a letter that hangs low, don't tell
  const slope = words.length > 3 && spread ? mean((f) => (f.x - x) * (f.y - y)) / spread : 0;
  const lean = Math.max(-LEAN, Math.min(LEAN, slope));
  const wide = right - left;
  return {
    at: short([
      wide / width,
      (-lean * wide) / height,
      (lean * tall) / width,
      tall / height,
      left / width,
      1 - (y + lean * (left - x)) / height,
    ]),
    words: words.map((w) => [
      w.text,
      Number(((w.left - left) / wide).toFixed(4)),
      Number(((w.right - left) / wide).toFixed(4)),
    ]),
  };
}
