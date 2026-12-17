// COPIED from statewalker-platform apps/files fragments/org.statewalker.portable-text/client/markdown.ts.
// Markdown ↔ PortableText, through @portabletext/markdown with its default schema (the editor's
// schema, ./schema.js, declares the same types). A file is loaded as blocks and saved as the
// Markdown those blocks give: the first save normalises the spelling (`*a*` for `_a_`, `-` for
// `*` bullets, joined soft wraps), the structure stays.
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

/** The Markdown a file reads as once loaded and saved: what an unchanged editor holds. */
export function normalizeMarkdown(markdown: string): string {
  return blocksToMarkdown(markdownToBlocks(markdown));
}
