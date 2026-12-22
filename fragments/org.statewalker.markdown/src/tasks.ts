// The todos of a note (`- [ ] …`, `1. [x] …`) and the source line each is on, so that ticking one
// in the preview changes that line and nothing else. The todos come from the same parser as the
// preview, so a checklist quoted in a code block is not one. The parser tells no line numbers, and
// its blocks do not always keep their lines, so a todo is found by its words: a todo that some
// other line could be, for having the same words, gets no line, and its box stays read-only.

import { marked, type Token, type Tokens } from "marked";

/** A todo's line: what stands before its mark (indentation, quote marks, bullets), the mark, and
 * its words. */
const TODO = /^((?:\s|>|(?:[-*+]|\d+[.)])\s)*(?:[-*+]|\d+[.)])\s+\[)([ xX])\](.*)$/;

/** The lines of a text as the parser and the code editor both count them, whatever ends them. */
const linesOf = (text: string) => text.split(/\r\n?|\n/);

/** The line (from 0) of each todo, in the order the preview draws them. */
export function todoLines(text: string): (number | undefined)[] {
  const todos: string[] = [];
  const walk = (tokens: readonly Token[]) => {
    for (const token of tokens) {
      if (token.type === "blockquote") walk((token as Tokens.Blockquote).tokens);
      if (token.type !== "list") continue;
      for (const item of (token as Tokens.List).items) {
        if (item.task) todos.push(linesOf(item.text)[0]?.trim() ?? "");
        walk(item.tokens);
      }
    }
  };
  walk(marked.lexer(text, { gfm: true }));
  /** The lines that read as a todo of these words, and how many todos have them. */
  const lines = new Map<string, number[]>();
  linesOf(text).forEach((line, at) => {
    const words = TODO.exec(line)?.[3]?.trim();
    if (words !== undefined) lines.set(words, [...(lines.get(words) ?? []), at]);
  });
  const met = new Map<string, number>();
  return todos.map((words) => {
    const nth = met.get(words) ?? 0;
    met.set(words, nth + 1);
    const found = lines.get(words) ?? [];
    return found.length === todos.filter((t) => t === words).length ? found[nth] : undefined;
  });
}

/** The change that ticks (or unticks) the todo on `line` of `text`: one character, by its column.
 * Not by an offset in the text: the editor counts every line end as one character. `of` is the
 * line as it stands, for the caller to check that it changes that one. */
export function tick(
  text: string,
  line: number,
  done: boolean,
): { line: number; of: string; column: number; insert: string } | undefined {
  const of = linesOf(text)[line] ?? "";
  const mark = TODO.exec(of);
  return mark
    ? { line, of, column: (mark[1] as string).length, insert: done ? "x" : " " }
    : undefined;
}
