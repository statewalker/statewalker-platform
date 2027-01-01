// The sound of a recording in every kind of file: 11 seconds of John F. Kennedy's inaugural address of
// 1961 (a work of the United States government, in the public domain), each file made by ffmpeg.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { inMemory } from "@statewalker/fragment.ocr/ranges-worker";
import { expect, test } from "vitest";
import { open } from "../src/containers/index.js";
import { Unreadable } from "../src/containers/track.js";
import { type Piece, pieces, RATE, resampler } from "../src/sound.js";
import { wav } from "./wav.js";

const KINDS = {
  "speech.wav": "pcm",
  "speech.mp3": "mp3",
  "speech.m4a": "aac",
  // written in fragments, as browsers record
  "live.mp4": "aac",
  // beside a picture
  "speech.mov": "aac",
  "speech.aac": "aac",
  "speech.webm": "opus",
  "speech.opus": "opus",
  "speech.ogg": "vorbis",
  "speech.flac": "flac",
};
const fixture = (name: string) =>
  new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", name)));

async function all(bytes: Uint8Array, from?: Piece["next"]) {
  const out: Piece[] = [];
  for await (const piece of pieces(await open(inMemory(bytes)), from)) out.push(piece);
  return out;
}
/** How loud each tenth of a second is, from 0 to 11 seconds, of a sound that is `late` seconds late. */
function loudness({ start, samples }: Piece, late = 0) {
  const at = Math.round((start - late) * RATE);
  return Array.from({ length: 110 }, (_, i) => {
    let sum = 0;
    for (let n = (i * RATE) / 10; n < ((i + 1) * RATE) / 10; n++)
      sum += (samples[n - at] ?? 0) ** 2;
    return Math.sqrt(sum);
  });
}
function alike(a: number[], b: number[]) {
  const dot = (x: number[], y: number[]) => x.reduce((sum, v, i) => sum + v * (y[i] ?? 0), 0);
  return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b));
}

test.each(Object.entries(KINDS))("%s gives the sound that was recorded", async (name, codec) => {
  const [reference] = await all(fixture("speech.flac"));
  expect((await open(inMemory(fixture(name)))).track.codec).toBe(codec);
  const found = await all(fixture(name));
  expect(found).toHaveLength(1);
  const [piece] = found as [Piece];
  expect(piece.end).toBeCloseTo(11, 0);
  // encoders of MP3 and AAC put some silence first, which is left in: 0.04 seconds
  const late = codec === "mp3" || codec === "aac" ? 0.044 : 0;
  expect(alike(loudness(piece, late), loudness(reference as Piece))).toBeGreaterThan(0.98);
});

/** Talk (a tone that comes and goes) of some seconds, with a pause after each. */
function talk(seconds: number[], pause: number) {
  const parts = seconds.flatMap((long) => [
    Float32Array.from(
      { length: long * RATE },
      (_, i) => 0.3 * Math.sin(i / 5) * (0.6 + 0.4 * Math.sin(i / 900)),
    ),
    new Float32Array(pause * RATE),
  ]);
  const out = new Float32Array(parts.reduce((sum, p) => sum + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

test("a long recording is cut in its pauses, nothing lost and nothing twice, and goes on at each cut", async () => {
  const file = wav(talk([22, 25, 9, 14, 8], 1));
  const found = await all(file);
  const inPause = (at: number) =>
    [22.5, 48.5, 58.5, 73.5, 82.5].some((pause) => Math.abs(at - pause) <= 0.5);
  expect(found.at(-1)?.end).toBeCloseTo(83, 1);
  found.forEach(({ start, end }, i) => {
    expect(inPause(end) || i === found.length - 1, `cut at ${end}`).toBe(true);
    expect(end - start).toBeLessThanOrEqual(30);
  });
  // from each cut on, as a step of the job goes on after the one before
  for (const [i, { next }] of found.entries()) {
    const rest = await all(file, JSON.parse(JSON.stringify(next)));
    expect(rest.map(({ end }) => end.toFixed(2))).toEqual(
      found.slice(i + 1).map(({ end }) => end.toFixed(2)),
    );
  }
});

test("silence is not heard, and its time counts", async () => {
  const quiet = new Float32Array(70 * RATE);
  quiet.set(talk([3], 0), 62 * RATE);
  const found = await all(wav(quiet));
  expect(found.filter(({ samples }) => samples.length)).toHaveLength(1);
  const heard = found.find(({ samples }) => samples.length);
  expect(heard?.start).toBeCloseTo(61.8, 1);
  expect(heard?.samples.length).toBeLessThan(4 * RATE);
});

test("another rate keeps what can be heard of it, and nothing that can't", () => {
  const tone = (pitch: number) => {
    const from = 44_100;
    const resample = resampler(from);
    const samples = Float32Array.from({ length: from }, (_, i) =>
      Math.sin((2 * Math.PI * pitch * i) / from),
    );
    // in pieces of any size
    const out = [samples.subarray(0, 7), samples.subarray(7, 20_000), samples.subarray(20_000)]
      .map(resample)
      .flatMap((its) => [...its]);
    const middle = out.slice(2000, 14_000);
    return { length: out.length, loud: Math.sqrt(middle.reduce((s, v) => s + v * v, 0) / 12_000) };
  };
  expect(tone(1000).length).toBeGreaterThan(RATE - 40);
  expect(tone(1000).loud).toBeCloseTo(Math.SQRT1_2, 2);
  expect(tone(12_000).loud).toBeLessThan(0.01);
});

test("a file that holds no sound says why", async () => {
  const why = async (bytes: Uint8Array) =>
    all(bytes).then(
      () => "read",
      (e) => (e instanceof Unreadable ? e.reason : String(e)),
    );
  expect(await why(new TextEncoder().encode("This is a text, and no recording at all."))).toBe(
    "unknown-sound",
  );
  expect(await why(new Uint8Array(0))).toBe("unknown-sound");
  expect(await why(wav(new Float32Array(0)))).toBe("no-sound");
  expect(await why(fixture("speech.m4a").subarray(0, 2000))).toBe("damaged");
});

test("damaged files end, and never in a long or endless work", async () => {
  // the same changes every time
  let seed = 7;
  const random = (below: number) => {
    seed = (seed * 48_271) % 2_147_483_647;
    return seed % below;
  };
  for (const name of Object.keys(KINDS)) {
    const whole = fixture(name);
    for (let n = 0; n < 12; n++) {
      const bytes = n % 3 ? whole.slice() : whole.slice(0, random(whole.length));
      // the heads first: they say the sizes
      for (let i = 0; i < 20 && bytes.length; i++)
        bytes[random(i % 2 ? Math.min(600, bytes.length) : bytes.length)] = random(256);
      const from = Date.now();
      let seconds = 0;
      try {
        for await (const { end } of pieces(await open(inMemory(bytes)))) {
          seconds = end;
          if (seconds > 300) break;
        }
      } catch {
        // said as an error, whichever
      }
      expect(Date.now() - from, `${name}, change ${n}`).toBeLessThan(5000);
    }
  }
});
