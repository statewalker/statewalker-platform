// A document's sections cut into pieces of a size an index or a model reads well: what the chain's
// step "split" makes of what "extract" read. Pure functions.

import type { DocumentPiece, StoredSection } from "./api.js";

/** The longest piece, in characters. */
export const MAX_PIECE = 2000;

/** Where to cut `text`, longer than `max`: after a blank line, else a line, a sentence, a word; a
 * place in the last half, so that no piece is tiny; anywhere when there is none. */
function cutAt(text: string, max: number): number {
  const head = text.slice(0, max);
  for (const mark of ["\n\n", "\n", ". ", " "]) {
    const at = head.lastIndexOf(mark);
    if (at >= max / 2) return at + mark.length;
  }
  // never between the two halves of one character
  const last = head.charCodeAt(max - 1);
  return last >= 0xd800 && last <= 0xdbff ? max - 1 : max;
}

/** The pieces of a document's sections, in order: a section that fits is one piece, a longer one
 * several (`part`, from 0), one with no text none. */
export function piecesOf(sections: readonly StoredSection[], max = MAX_PIECE): DocumentPiece[] {
  const pieces: DocumentPiece[] = [];
  for (const { key, title, place, code, markdown } of sections) {
    let part = 0;
    // a sticky place in the text: cutting never copies what is left of it more than a piece at a time
    for (let at = 0; at < markdown.length; ) {
      const rest = markdown.length - at;
      const end = rest <= max ? markdown.length : at + cutAt(markdown.slice(at, at + max), max);
      const text = markdown.slice(at, end).trim();
      if (text)
        pieces.push({ section: key, part: part++, title, place, ...(code && { code }), text });
      at = end;
    }
  }
  return pieces;
}
