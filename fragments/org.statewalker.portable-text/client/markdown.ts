// COPIED from statewalker-platform apps/files fragments/org.statewalker.portable-text/client/markdown.ts.
// Markdown ↔ PortableText, through @portabletext/markdown with its default schema (the editor's
// schema, ./schema.js, declares the same types). The Markdown of blocks has one spelling (`_a_` for
// `*a*`, `-` for `*` bullets, joined soft wraps), so a file is not saved through these alone:
// ./document.ts keeps the source of what wasn't edited.
import type { PortableTextBlock } from "@portabletext/editor";
import {
  DefaultListItemRenderer,
  markdownToPortableText,
  portableTextToMarkdown,
} from "@portabletext/markdown";

/** The blocks a Markdown text gives. */
export function markdownToBlocks(markdown: string): PortableTextBlock[] {
  return markdownToPortableText(markdown) as PortableTextBlock[];
}

interface Item {
  _key?: string;
  listItem?: string;
  level?: number;
}

/** How far each list item stands from the edge: under the text of the item it is in, two spaces for
 * a "- ", three for a "1. ", as a list typed in the Markdown editor is. */
function indents(blocks: readonly Item[]): Map<string | undefined, string> {
  const found = new Map<string | undefined, string>();
  /** The item open at each level: its kind, its number, where its text starts. */
  let open: { kind: string; number: number; text: number }[] = [];
  for (const { _key, listItem: kind, level = 1 } of blocks) {
    if (!kind) {
      open = [];
      continue;
    }
    const depth = Math.min(level - 1, open.length);
    const before = open[depth];
    const number = before?.kind === kind ? before.number + 1 : 1;
    const from = open[depth - 1]?.text ?? 0;
    const width = kind === "number" ? `${number}. `.length : 2;
    open = [...open.slice(0, depth), { kind, number, text: from + width }];
    found.set(_key, " ".repeat(from));
  }
  return found;
}

/** The Markdown of `blocks`, ending with one newline (none for an empty document). */
export function blocksToMarkdown(blocks: readonly PortableTextBlock[] | undefined): string {
  if (!blocks || blocks.length === 0) return "";
  const indent = indents(blocks as readonly Item[]);
  const markdown = portableTextToMarkdown(blocks as PortableTextBlock[], {
    listItem: (item) =>
      `${indent.get(item.value._key) ?? ""}${DefaultListItemRenderer({ ...item, listDepth: 0 })}`,
  }).replace(/\n*$/, "");
  return markdown === "" ? "" : `${markdown}\n`;
}
