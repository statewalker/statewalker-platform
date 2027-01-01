// What a model hears: Whisper's own picture of up to half a minute of sound, 80 bands of its pitch
// every hundredth of a second, and the rules by which its tokens become phrases with times.

import { LONGEST, RATE } from "./sound.js";

const WINDOW = 400;
const HOP = 160;
export const BANDS = 80;
export const FRAMES = (LONGEST * RATE) / HOP;
const BINS = WINDOW / 2 + 1;

const wave = Float32Array.from({ length: WINDOW }, (_, i) => Math.cos((2 * Math.PI * i) / WINDOW));
const hann = wave.map((c) => 0.5 - 0.5 * c);
/** The bins of each band, and how much each counts (Slaney's scale). */
const bands = (() => {
  const mel = (f: number) =>
    f < 1000 ? (f * 3) / 200 : 15 + (Math.log(f / 1000) * 27) / Math.log(6.4);
  const hertz = (m: number) =>
    m < 15 ? (m * 200) / 3 : 1000 * Math.exp(((m - 15) * Math.log(6.4)) / 27);
  const at = Array.from({ length: BANDS + 2 }, (_, i) => hertz((mel(RATE / 2) * i) / (BANDS + 1)));
  return Array.from({ length: BANDS }, (_, m) => {
    const [low = 0, mid = 0, high = 0] = at.slice(m, m + 3);
    return Array.from({ length: BINS }, (_, k): [number, number] => {
      const f = (k * RATE) / WINDOW;
      const up = Math.min((f - low) / (mid - low), (high - f) / (high - mid));
      return [k, (Math.max(0, up) * 2) / (high - low)];
    }).filter(([, much]) => much > 0);
  });
})();

// 400 = 16 × 25: a transform of 16 over one of 25, each done as it is written
const [OUTER, INNER] = [16, 25];

/** The strength of each bin of one window. */
function strengths(samples: Float32Array, out: Float64Array) {
  const re = new Float64Array(WINDOW);
  const im = new Float64Array(WINDOW);
  const turn = (n: number) => [wave[n % WINDOW] ?? 0, -(wave[(n + 300) % WINDOW] ?? 0)] as const;
  for (let a = 0; a < OUTER; a++)
    for (let k = 0; k < INNER; k++) {
      let [x, y] = [0, 0];
      for (let b = 0; b < INNER; b++) {
        const its = samples[a + OUTER * b] ?? 0;
        const [c, s] = turn(OUTER * b * k);
        x += its * c;
        y += its * s;
      }
      // and turned by its place
      const [c, s] = turn(a * k);
      re[a * INNER + k] = x * c - y * s;
      im[a * INNER + k] = x * s + y * c;
    }
  for (let k = 0; k < BINS; k++) {
    let [x, y] = [0, 0];
    for (let a = 0; a < OUTER; a++) {
      const [c, s] = turn(INNER * a * Math.floor(k / INNER));
      const at = a * INNER + (k % INNER);
      x += (re[at] ?? 0) * c - (im[at] ?? 0) * s;
      y += (re[at] ?? 0) * s + (im[at] ?? 0) * c;
    }
    out[k] = x * x + y * y;
  }
}

/** The picture of a piece of sound, as the model was taught with. */
export function pictured(samples: Float32Array): Float32Array {
  const out = new Float32Array(BANDS * FRAMES).fill(-10);
  const part = new Float32Array(WINDOW);
  const bins = new Float64Array(BINS);
  const last = Math.min(FRAMES, Math.ceil(samples.length / HOP) + 2);
  let loudest = -10;
  for (let t = 0; t < last; t++) {
    for (let i = 0; i < WINDOW; i++)
      part[i] = (samples[Math.abs(t * HOP - WINDOW / 2 + i)] ?? 0) * (hann[i] ?? 0);
    strengths(part, bins);
    for (const [m, its] of bands.entries()) {
      let sum = 0;
      for (const [k, much] of its) sum += (bins[k] ?? 0) * much;
      const value = Math.log10(Math.max(sum, 1e-10));
      out[m * FRAMES + t] = value;
      if (value > loudest) loudest = value;
    }
  }
  return out.map((v) => (Math.max(v, loudest - 8) + 4) / 4);
}

// ---- tokens ----

/** The special tokens, which follow the words in every model for many languages. */
export const TOKENS = {
  end: 50257,
  start: 50258,
  firstLanguage: 50259,
  transcribe: 50359,
  silence: 50362,
  plain: 50363,
  /** That of 0.00 seconds; each one after it is 0.02 later. */
  time: 50364,
  blank: 220,
};
const STEP = 0.02;
/** A piece's first phrase begins within its first second. */
const FIRST = 50;

/** The likeliest next token, by Whisper's rules: times come in pairs, never go back, and are taken
 * when all of them together are likelier than any word. `scores` is changed. */
export function nextToken(scores: Float32Array, before: number[]): { token: number; sure: number } {
  const never = Number.NEGATIVE_INFINITY;
  const { time, end, blank, silence, plain } = TOKENS;
  scores.fill(never, end + 1, time);
  if (!before.length) {
    scores[blank] = scores[end] = never;
    scores.fill(never, 0, time);
    scores.fill(never, time + FIRST + 1);
  }
  scores[silence] = scores[plain] = never;
  const [last = 0, one = time] = [before.at(-1), before.at(-2)];
  if (before.length && last >= time) {
    // two in a row: words follow; one after words: its pair, or the end
    if (one >= time) scores.fill(never, time);
    else scores.fill(never, 0, end);
  }
  const latest = before.findLast((t) => t >= time);
  if (latest !== undefined)
    scores.fill(never, time, last >= time && one < time ? latest : latest + 1);

  let [word, most] = [end, never];
  for (let i = 0; i < time; i++)
    if ((scores[i] ?? never) > most) [word, most] = [i, scores[i] ?? never];
  let [moment, top] = [time, never];
  for (let i = time; i < scores.length; i++)
    if ((scores[i] ?? never) > top) [moment, top] = [i, scores[i] ?? never];
  const highest = Math.max(most, top);
  let [words, times] = [0, 0];
  for (let i = 0; i < scores.length; i++) {
    const its = Math.exp((scores[i] ?? never) - highest);
    if (i < time) words += its;
    else times += its;
  }
  const all = words + times;
  const token = times > Math.exp(most - highest) ? moment : word;
  return { token, sure: (token === word ? most : top) - highest - Math.log(all) };
}

/** Whether the same few tokens come again and again: what the model does with noise and music. */
export function loops(tokens: number[]): number | undefined {
  for (let size = 1; size <= 24; size++) {
    const times = size < 4 ? 6 : 4;
    const from = tokens.length - size * times;
    if (from < 0) return undefined;
    let same = true;
    for (let i = from; i < tokens.length - size && same; i++) same = tokens[i] === tokens[i + size];
    if (same) return from + size;
  }
  return undefined;
}

/** Of tokens that were cut off at their most: those whose phrases are whole, and the second from which
 * the rest is heard again. Undefined when nothing of it can be told by a time. */
export function wholeOf(tokens: number[]): { tokens: number[]; from: number } | undefined {
  // a phrase is closed by a time that follows words
  const last = tokens.findLastIndex(
    (token, i) => token >= TOKENS.time && (tokens[i - 1] ?? TOKENS.time) < TOKENS.end,
  );
  const from = ((tokens[last] ?? TOKENS.time) - TOKENS.time) * STEP;
  return last > 0 && from >= 1 ? { tokens: tokens.slice(0, last + 1), from } : undefined;
}

export interface Phrase {
  start: number;
  end: number;
  text: string;
}

/** Tokens as phrases; `bytesOf` gives a word token's bytes, as letters may be cut between tokens. */
export function phrasesOf(
  tokens: number[],
  bytesOf: (token: number) => readonly number[],
  seconds: number,
): Phrase[] {
  const { time, end } = TOKENS;
  const out: Phrase[] = [];
  let start = 0;
  let words: number[] = [];
  const close = (at: number) => {
    const text = new TextDecoder().decode(new Uint8Array(words.flatMap(bytesOf))).trim();
    words = [];
    if (text)
      out.push({
        start: Math.min(start, seconds),
        end: Math.min(Math.max(at, start), seconds),
        text,
      });
  };
  for (const token of tokens) {
    if (token >= time) {
      const at = (token - time) * STEP;
      if (words.length) close(at);
      start = at;
    } else if (token < end) words.push(token);
  }
  // one that goes to the end of the piece
  if (words.length) close(seconds);
  return out;
}
