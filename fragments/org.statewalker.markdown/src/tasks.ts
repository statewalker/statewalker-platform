// The todos of a note (`- [ ] …`, `1. [x] …`) and the source line each is on, so that ticking one
// in the preview changes that line and nothing else. The lines come from the same parser as the
// preview, so a checklist quoted in a code block is not a todo; a line that does not read as one
// where the parser says it is gets no line, and its box stays read-only.

import { marked, type Token, type Tokens } from "marked";

/** What stands before a todo's mark on its line: indentation, quote marks, the list's bullet. */
const MARK = /^((?:\s|>)*(?:[-*+]|\d+[.)])\s+\[)([ xX])(?=\])/;

const linesIn = (raw: string) => raw.split("\n").length - 1;

/** The line (from 0) of each todo, in the order the preview draws them. */
export function todoLines(text: string): (number | undefined)[] {
  const source = text.split("\n");
  const found: (number | undefined)[] = [];
  // a nested block's text is without its indentation or quote marks, but keeps its lines
  const walk = (tokens: readonly Token[], from: number) => {
    let line = from;
    for (const token of tokens) {
      if (token.type === "list") {
        let at = line;
        for (const item of (token as Tokens.List).items) {
          if (item.task) found.push(MARK.test(source[at] ?? "") ? at : undefined);
          walk(item.tokens, at);
          at += linesIn(item.raw);
        }
      } else if (token.type === "blockquote") walk((token as Tokens.Blockquote).tokens, line);
      line += linesIn(token.raw);
    }
  };
  walk(marked.lexer(text, { gfm: true }), 0);
  return found;
}

/** The change that ticks (or unticks) the todo on `line` of `text`: one character. */
export function tick(
  text: string,
  line: number,
  done: boolean,
): { from: number; to: number; insert: string } | undefined {
  const lines = text.split("\n");
  const mark = MARK.exec(lines[line] ?? "");
  if (!mark) return undefined;
  const from =
    lines.slice(0, line).reduce((n, l) => n + l.length + 1, 0) + (mark[1] as string).length;
  return { from, to: from + 1, insert: done ? "x" : " " };
}
