// What was said, as a text with times, or as subtitles.

import { clock } from "@statewalker/core.sdk";
import type { Phrase } from "./hearing.js";

export const FORMATS = ["md", "srt", "vtt"] as const;
export type Format = (typeof FORMATS)[number];

/** A pause that begins a new paragraph, in seconds; and so long one is, before a sentence ends it. */
const PAUSE = 2;
const LONG = 400;
const MOST = 1200;

/** The phrases as paragraphs, each with the time it begins. */
export function paragraphsOf(phrases: readonly Phrase[]): { start: number; text: string }[] {
  const out: { start: number; end: number; text: string }[] = [];
  for (const { start, end, text } of phrases) {
    const last = out.at(-1);
    const whole = last && /[.!?…。！？]["'»”)]*$/.test(last.text);
    if (
      !last ||
      start - last.end > PAUSE ||
      (whole && last.text.length > LONG) ||
      last.text.length > MOST
    )
      out.push({ start, end, text });
    else {
      last.text += ` ${text}`;
      last.end = end;
    }
  }
  return out.map(({ start, text }) => ({ start, text }));
}

/** Words that stay as they are in Markdown. */
const plain = (text: string) => text.replace(/[\\`*_[\]<>#|~$]/g, "\\$&").replace(/\s+/g, " ");

export const asMarkdown = (phrases: readonly Phrase[], title: string, about: string) =>
  `# ${plain(title)}\n\n*${plain(about)}*\n\n${paragraphsOf(phrases)
    .map(({ start, text }) => `**${clock(start)}** ${plain(text)}\n`)
    .join("\n")}`;

/** So long is a section of what is said, in seconds: a place the search can lead to. */
const SECTION = 60;
/** The paragraphs in sections of about a minute, each with the time it begins. */
export function sectionsOf(phrases: readonly Phrase[]): { start: number; paragraphs: string[] }[] {
  const out: { start: number; paragraphs: string[] }[] = [];
  for (const { start, text } of paragraphsOf(phrases)) {
    const last = out.at(-1);
    if (last && start - last.start < SECTION) last.paragraphs.push(text);
    else out.push({ start, paragraphs: [text] });
  }
  return out;
}

/** The letters of a line of subtitles, and the lines shown at once. */
const LINE = 42;
const LINES = 2;

/** A text in lines of words: one longer than a line, as in Chinese, is cut. */
function linesOf(text: string): string[] {
  const out: string[] = [];
  let line = "";
  for (let word of text.split(/\s+/)) {
    if (line && line.length + 1 + word.length > LINE) {
      out.push(line);
      line = "";
    }
    for (; word.length > LINE; word = word.slice(LINE)) out.push(word.slice(0, LINE));
    line = line ? `${line} ${word}` : word;
  }
  return line ? [...out, line] : out;
}

/** What is shown when: a long phrase a few lines at a time, for as long as its letters take. */
function cuesOf(phrases: readonly Phrase[]): { start: number; end: number; lines: string[] }[] {
  return phrases.flatMap(({ start, end, text }) => {
    const lines = linesOf(text);
    const all = lines.reduce((sum, its) => sum + its.length, 0) || 1;
    const cues: { start: number; end: number; lines: string[] }[] = [];
    let at = start;
    for (let i = 0; i < lines.length; i += LINES) {
      const its = lines.slice(i, i + LINES);
      const long = ((end - start) * its.reduce((sum, l) => sum + l.length, 0)) / all;
      cues.push({ start: at, end: at + long, lines: its });
      at += long;
    }
    return cues;
  });
}

function stamp(seconds: number, comma: string): string {
  const ms = Math.round(seconds * 1000);
  const two = (n: number, size = 2) => String(Math.floor(n)).padStart(size, "0");
  return `${two(ms / 3_600_000)}:${two((ms / 60_000) % 60)}:${two((ms / 1000) % 60)}${comma}${two(ms % 1000, 3)}`;
}

export const asSrt = (phrases: readonly Phrase[]) =>
  cuesOf(phrases)
    .map(
      ({ start, end, lines }, i) =>
        `${i + 1}\n${stamp(start, ",")} --> ${stamp(end, ",")}\n${lines.join("\n")}\n`,
    )
    .join("\n");

const escaped = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
export const asVtt = (phrases: readonly Phrase[]) =>
  `WEBVTT\n\n${cuesOf(phrases)
    .map(
      ({ start, end, lines }) =>
        `${stamp(start, ".")} --> ${stamp(end, ".")}\n${lines.map(escaped).join("\n")}\n`,
    )
    .join("\n")}`;
