// Subtitles taken apart (SRT, WebVTT): the words of each phrase. Its number, its times and its place
// on the picture stay.

import { hasWords, Marked, type Piece, type TakenText } from "./marks.js";
import { inline } from "./markup.js";

/** The letters a line of a subtitle has room for. */
const LINE = 42;

const TAGS = /<[^<>]*>|\{[^{}]*\}/g;
/** How many letters of it are seen. */
const seen = (text: string) => text.replace(TAGS, "").length;

/** `text` in `count` lines of about the same length, broken at spaces outside of tags. */
export function inLines(text: string, count: number): string[] {
  const words: { text: string; long: number }[] = [];
  let word = "";
  const end = () => {
    if (word) words.push({ text: word, long: seen(word) });
    word = "";
  };
  for (const [part] of text.matchAll(/<[^<>]*>|\{[^{}]*\}|\s+|[^\s<{]+|[<{]/g))
    if (/^\s/.test(part)) end();
    else word += part;
  end();
  const each = seen(text) / count;
  const lines: string[] = [];
  let line: string[] = [];
  let long = 0;
  for (const its of words) {
    const more = line.length ? long + 1 + its.long : its.long;
    const past = more - each;
    if (line.length && lines.length < count - 1 && past > 0 && past > each - long) {
      lines.push(line.join(" "));
      line = [its.text];
      long = its.long;
    } else {
      line.push(its.text);
      long = more;
    }
  }
  return [...lines, line.join(" ")].filter(Boolean);
}

type Chunk = string | { piece: Piece; marked: Marked; source: string; lines: number; eol: string };

export function subtitlePieces(source: string, format: "srt" | "vtt"): TakenText {
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const lines = source.split(/\r?\n/);
  const web = format === "vtt";
  const chunks: Chunk[] = [];
  const keep = (i: number) => chunks.push((lines[i] as string) + (i < lines.length - 1 ? eol : ""));

  for (let i = 0; i < lines.length; ) {
    const timed = (lines[i] as string).includes("-->");
    keep(i++);
    if (!timed) continue;
    const said: string[] = [];
    // some write an empty line inside a phrase: what has no time after it is left as it is
    while (i < lines.length && (lines[i] as string).trim()) said.push(lines[i++] as string);
    if (!said.length) continue;
    // two who speak: each on a line of their own
    const each = said.slice(1).some((line) => /^\s*(?:<[^>]*>)*[-–—]/.test(line));
    const groups = each ? said.map((line) => [line]) : [said];
    for (const [n, group] of groups.entries()) {
      const marked = new Marked();
      inline(marked, group.map((line) => line.trim()).join(" "), web);
      const its = group.join(eol);
      if (hasWords(marked.piece.text))
        chunks.push({ piece: marked.piece, marked, source: its, lines: group.length, eol });
      else chunks.push(its);
      if (n < groups.length - 1) chunks.push(eol);
    }
    if (i < lines.length) chunks.push(eol);
  }

  const words = (text: string) => {
    const its = text.replace(/\s+/g, " ").replaceAll("-->", "→");
    return web ? its.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") : its;
  };
  return {
    pieces: chunks.flatMap((its) => (typeof its === "string" ? [] : [its.piece])),
    write(texts) {
      let n = 0;
      return chunks
        .map((its) => {
          if (typeof its === "string") return its;
          const text = texts[n++];
          if (text === undefined) return its.source;
          const made = its.marked.written(text.trim(), words);
          const long = seen(made);
          const count = Math.max(long > LINE ? its.lines : 1, long > 1.5 * LINE ? 2 : 1);
          return inLines(made, count).join(its.eol);
        })
        .join("");
    },
  };
}
