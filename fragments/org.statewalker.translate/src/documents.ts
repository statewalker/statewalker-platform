// The documents that can be translated, by their names.

import { markdownPieces } from "./markdown.js";
import { hasWords, literal, type Taken, type TakenText } from "./marks.js";
import { officePieces } from "./office.js";
import { subtitlePieces } from "./subtitles.js";

export const DOCUMENTS = /\.(?:md|markdown|txt|srt|vtt|docx|pptx)$/i;

/** A plain text: its paragraphs, whose lines stay lines. */
function textPieces(source: string): TakenText {
  const parts = source.split(/(\r?\n[ \t]*(?:\r?\n[ \t]*)+)/);
  const eol = source.includes("\r\n") ? "\r\n" : "\n";
  const isPiece = (part: string, i: number) => i % 2 === 0 && hasWords(literal(part));
  return {
    pieces: parts
      .filter(isPiece)
      .map((part) => ({ text: literal(part.trim().replaceAll("\r\n", "\n")) })),
    write(texts) {
      let n = 0;
      return parts
        .map((part, i) => {
          if (!isPiece(part, i)) return part;
          const text = texts[n++];
          if (text === undefined) return part;
          const [, before = "", after = ""] = /^(\s*)[\s\S]*?(\s*)$/.exec(part) ?? [];
          const words = text.trim().replaceAll(/&lt;(?=\/?\d{1,4}\/?>)/g, "<");
          return before + words.replace(/\s*\n\s*\n\s*/g, "\n").replaceAll("\n", eol) + after;
        })
        .join("");
    },
  };
}

/** The text `name` taken apart. */
export function takenApart(name: string, source: string): TakenText {
  const type = name.slice(name.lastIndexOf(".") + 1).toLowerCase();
  if (type === "srt" || type === "vtt") return subtitlePieces(source, type);
  return type === "txt" ? textPieces(source) : markdownPieces(source);
}

/** Any document, to be translated into `to`. */
export function documentPieces(name: string, bytes: Uint8Array, to: string): Taken {
  if (/\.(?:docx|pptx)$/i.test(name)) return officePieces(name, bytes, to);
  return takenApart(name, new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes));
}
