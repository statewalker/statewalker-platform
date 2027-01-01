// Tesseract's words, put together to paragraphs. It gives them in reading order, column after
// column, and says which of them start and end a line.

import { lineOf, type PlacedLine } from "./places.js";

export interface Word {
  text: string;
  /** From 0 to 1. */
  confidence: number;
  left: number;
  top: number;
  right: number;
  bottom: number;
  starts: boolean;
  ends: boolean;
}
interface Line {
  words: Word[];
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** A word less sure than this is left out, and so is a paragraph whose words are on average: what
 * is "read" in a photo's leaves and shadows. */
const SURE = { word: 0.3, paragraph: 0.5 };

function linesOf(words: readonly Word[]): Line[] {
  const lines: Line[] = [];
  let line: Line | undefined;
  for (const word of words) {
    if (!line || word.starts) {
      line = { ...word, words: [] };
      lines.push(line);
    }
    line.words.push(word);
    line.left = Math.min(line.left, word.left);
    line.top = Math.min(line.top, word.top);
    line.right = Math.max(line.right, word.right);
    line.bottom = Math.max(line.bottom, word.bottom);
    if (word.ends) line = undefined;
  }
  return lines;
}

const mean = (words: readonly Word[]) =>
  words.reduce((sum, w) => sum + w.confidence, 0) / (words.length || 1);

/** How sure the words are, on average, each counted by its length. */
export function sureness(words: readonly Word[]): number {
  let sum = 0;
  let letters = 0;
  for (const { text, confidence } of words) {
    sum += confidence * text.length;
    letters += text.length;
  }
  return letters ? sum / letters : 0;
}

/** The paragraphs of a picture of so many pixels, and their lines where they stand. */
export function paragraphsOf(
  all: readonly Word[],
  { width, height: high }: { width: number; height: number },
): { paragraphs: string[]; lines: PlacedLine[] } {
  // a line's first or last word may be left out: its line stays one
  const lines = linesOf(all)
    .map((line) => ({ ...line, words: line.words.filter((w) => w.confidence >= SURE.word) }))
    .filter((line) => line.words.length);
  const heights = lines.map((l) => l.bottom - l.top).sort((a, b) => a - b);
  const height = heights[heights.length >> 1] ?? 0;
  const found: Line[][] = [];
  let before: Line | undefined;
  for (const line of lines) {
    const gap = before ? line.top - before.bottom : 0;
    const goesOn =
      before &&
      gap <= height * 0.8 &&
      // not up again, to another column
      gap >= -height &&
      line.left < before.right &&
      line.right > before.left;
    if (goesOn) found.at(-1)?.push(line);
    else found.push([line]);
    before = line;
  }
  const its = found
    .filter((lines) => mean(lines.flatMap((l) => l.words)) >= SURE.paragraph)
    .map((lines) => ({
      lines,
      text: lines
        .map((l) => l.words.map((w) => w.text).join(" "))
        .reduce((text, line) =>
          // a word cut at the end of its line
          /\p{L}[-‐]$/u.test(text) && /^\p{Ll}/u.test(line)
            ? text.slice(0, -1) + line
            : `${text} ${line}`,
        ),
    }))
    .filter(({ text }) => /[\p{L}\p{N}]/u.test(text));
  return {
    paragraphs: its.map(({ text }) => text),
    lines: its.flatMap(({ lines }) => lines.map((l) => lineOf(l.words, width, high))),
  };
}
