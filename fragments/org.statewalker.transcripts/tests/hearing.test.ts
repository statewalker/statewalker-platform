// What becomes of a model's tokens: Whisper's rules for times, phrases, and the files written of them.

import { expect, test } from "vitest";
import { loops, nextToken, phrasesOf, pictured, TOKENS, wholeOf } from "../src/hearing.js";
import { LANGUAGES } from "../src/languages.js";
import { asMarkdown, asSrt, asVtt, paragraphsOf, sectionsOf } from "../src/written.js";

const { time, end } = TOKENS;
/** Scores in which some tokens are likely, and the others are not. */
const scores = (likely: Record<number, number>) => {
  const its = new Float32Array(time + 1501).fill(-20);
  for (const [token, score] of Object.entries(likely)) its[Number(token)] = score;
  return its;
};

test("a piece begins with a time, times come in pairs and never go back", () => {
  expect(nextToken(scores({ 50: 9, [time + 10]: 1, [time + 400]: 5 }), []).token).toBe(time + 10);
  // after one time: words, though a time is likelier
  expect(nextToken(scores({ 50: 1, [time + 90]: 9 }), [time, time]).token).toBe(50);
  // after words: a time, and after it its pair or the end
  expect(nextToken(scores({ 50: 9, [time + 90]: 1 }), [time, 50, time + 90]).token).toBe(time + 90);
  expect(nextToken(scores({ 50: 9, [end]: 2 }), [time, 50, time + 90]).token).toBe(end);
  // not before the last one
  expect(nextToken(scores({ [time + 20]: 9, [time + 95]: 8 }), [time + 90, 50]).token).toBe(
    time + 95,
  );
  // times together likelier than the likeliest word
  const many = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [time + 100 + i, 2]));
  expect(nextToken(scores({ 50: 3, ...many }), [time, 50]).token).toBeGreaterThanOrEqual(time);
});

test("the same words again and again are cut", () => {
  expect(loops([1, 2, 3, 4, 5, 6, 7, 8])).toBeUndefined();
  expect(loops([9, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2, 1, 2])).toBe(3);
  expect(loops([7, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5, 1, 2, 3, 4, 5])).toBe(6);
});

test("tokens become phrases with their times, letters cut between two of them too", () => {
  const bytes: Record<number, number[]> = { 1: [32, 0xd0], 2: [0x9f], 3: [0xd0, 0xb0] };
  const tokens = [time + 50, 1, 2, time + 100, time + 100, 3, time + 150, time + 150, 1, 2];
  expect(phrasesOf(tokens, (t) => bytes[t] ?? [], 9)).toEqual([
    { start: 1, end: 2, text: "П" },
    { start: 2, end: 3, text: "а" },
    { start: 3, end: 9, text: "П" },
  ]);
  expect(LANGUAGES).toHaveLength(99);
  expect(LANGUAGES[TOKENS.transcribe - TOKENS.firstLanguage - 1]).toBe(undefined);
});

test("a tone stands in the band of its pitch", () => {
  const picture = pictured(Float32Array.from({ length: 16_000 }, (_, i) => Math.sin(i * 0.3927)));
  const at = Array.from({ length: 80 }, (_, band) => picture[band * 3000 + 50] ?? 0);
  // 1,000 Hz in Slaney's scale: 15 of 45.2 steps up to 8,000
  expect(at.indexOf(Math.max(...at))).toBe(26);
});

const PHRASES = [
  { start: 0, end: 4.5, text: "Good morning, *everyone*." },
  { start: 4.5, end: 9, text: "We begin." },
  {
    start: 12,
    end: 20,
    text: "After a pause comes a phrase that is far too long to be read on a screen at once, so it is shown in two.",
  },
];

test("a text has paragraphs with their times, and nothing in it is taken for a mark", () => {
  expect(paragraphsOf(PHRASES).map(({ start }) => start)).toEqual([0, 12]);
  expect(asMarkdown(PHRASES.slice(0, 2), "My [talk]", "In talk.mp3")).toBe(
    "# My \\[talk\\]\n\n*In talk.mp3*\n\n**0:00** Good morning, \\*everyone\\*. We begin.\n",
  );
});

test("subtitles have two lines at most, for as long as they are said", () => {
  const srt = asSrt(PHRASES);
  expect(srt.startsWith("1\n00:00:00,000 --> 00:00:04,500\nGood morning, *everyone*.\n\n2\n")).toBe(
    true,
  );
  const cues = srt.trim().split("\n\n");
  expect(cues).toHaveLength(4);
  for (const cue of cues) {
    const lines = cue.split("\n").slice(2);
    expect(lines.length).toBeLessThanOrEqual(2);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(42);
  }
  expect(cues.at(-1)).toContain("--> 00:00:20,000");
  const vtt = asVtt([{ start: 3599.9996, end: 3601, text: "a <b> & c" }]);
  expect(vtt).toBe("WEBVTT\n\n01:00:00.000 --> 01:00:01.000\na &lt;b&gt; &amp; c\n");
  expect(asSrt([{ start: 0, end: 1, text: "字".repeat(90) }]).match(/字+/g)?.[0]).toHaveLength(42);
});

test("a recording as a document has a section for each minute or so, at its paragraphs", () => {
  const said = [0, 20, 50, 61, 90, 200].map((start) => ({ start, end: start + 5, text: "Yes." }));
  expect(sectionsOf(said).map((its) => [its.start, its.paragraphs.length])).toEqual([
    [0, 3],
    [61, 2],
    [200, 1],
  ]);
  expect(sectionsOf([])).toEqual([]);
});

test("of a piece with more words than the model says at once, the rest is heard from the last whole phrase", () => {
  const { time } = TOKENS;
  // 0-4 s: two words; 4-9 s: one; then one that was cut off
  const tokens = [time, 11, 12, time + 200, time + 200, 13, time + 450, time + 450, 14, 15];
  expect(wholeOf(tokens)).toEqual({ tokens: tokens.slice(0, 7), from: 9 });
  expect(wholeOf([time, 11, 12, 13])).toBeUndefined();
  expect(wholeOf([11, 12])).toBeUndefined();
});
