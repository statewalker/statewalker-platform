// COPIED from statewalker-platform apps/files fragments/org.statewalker.portable-text/client/markdown.ts.
// Markdown ↔ PortableText, through @portabletext/markdown with its default schema (the editor's
// schema, ./schema.js, declares the same types). The Markdown of blocks has one spelling (`_a_` for
// `*a*`, `-` for `*` bullets, joined soft wraps), so a file is not saved through these alone:
// ./document.ts keeps the source of what wasn't edited.
import type { PortableTextBlock } from "@portabletext/editor";
import { markdownToPortableText, portableTextToMarkdown } from "@portabletext/markdown";

/** The blocks a Markdown text gives. */
export function markdownToBlocks(markdown: string): PortableTextBlock[] {
  return markdownToPortableText(markdown) as PortableTextBlock[];
}

/** The Markdown of `blocks`, ending with one newline (none for an empty document). */
export function blocksToMarkdown(blocks: readonly PortableTextBlock[] | undefined): string {
  if (!blocks || blocks.length === 0) return "";
  const markdown = portableTextToMarkdown(blocks as PortableTextBlock[]).replace(/\n*$/, "");
  return markdown === "" ? "" : `${markdown}\n`;
}
