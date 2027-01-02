// An answer as a page of a site takes it (the sites fragment's `add-page`): its citations as
// numbers, and for each the words of its section that the sentences citing it are nearest to.

import type { Answer } from "./api.js";

export { nearest } from "@statewalker/fragment.search/nearest";

const CITE = /\[\[\/[^\]]+\]\]/g;

/** The answer's text with "[1]" for the first of its citations; one of none is left out. */
export function numbered({ text, citations }: Pick<Answer, "text" | "citations">): string {
  const numbers = new Map(citations.map((c, i) => [c.cite, i + 1]));
  return text
    .replace(CITE, (cite) => (numbers.has(cite) ? `[${numbers.get(cite)}]` : ""))
    .replace(/[ \t]+$/gm, "");
}

/** What the answer says before each time it cites `cite`: the sentences up to it. */
export function saidOf(text: string, cite: string): string {
  const said: string[] = [];
  for (let at = text.indexOf(cite); at >= 0; at = text.indexOf(cite, at + 1)) {
    const before = text.slice(0, at).replace(CITE, " ").trimEnd();
    said.push(
      before
        .slice(0, -1)
        .split(/(?<=[.!?])\s+|\n/)
        .at(-1) ?? "",
    );
  }
  return said.join(" ");
}
