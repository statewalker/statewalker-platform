// Markdown through the Portable Text editor and back (org.statewalker.portable-text/markdown.ts):
// apps/files' portable-text-seed test, with the documents its browser storage was seeded with
// (statewalker-root#827).
import type { PortableTextBlock } from "@portabletext/editor";
import { describe, expect, it } from "vitest";
import {
  blocksToMarkdown,
  markdownToBlocks,
  normalizeMarkdown,
} from "../fragments/org.statewalker.portable-text/markdown.ts";
import { blockTypes, schemaDefinition } from "../fragments/org.statewalker.portable-text/schema.ts";

/** Blocks without their keys (regenerated on every parse): what must survive a round trip. */
function structure(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(structure);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    const markDefs = (value as { markDefs?: { _key: string }[] }).markDefs ?? [];
    const names = new Map(markDefs.map((def, i) => [def._key, `def${i}`]));
    for (const [key, entry] of Object.entries(value)) {
      if (key === "_key") continue;
      if (key === "children" && Array.isArray(entry)) {
        out[key] = entry.map((child) => {
          const marks = (child as { marks?: string[] }).marks?.map((m) => names.get(m) ?? m);
          return { ...(structure(child) as object), ...(marks ? { marks } : {}) };
        });
      } else out[key] = structure(entry);
    }
    return out;
  }
  return value;
}

/** Every type, style, list, mark the blocks use is one the editor's schema declares. */
function checkSchema(blocks: readonly PortableTextBlock[]) {
  const styles = new Set<string>(schemaDefinition.styles.map((s) => s.name));
  const lists = new Set<string>(schemaDefinition.lists.map((s) => s.name));
  const marks = new Set<string>(schemaDefinition.decorators.map((s) => s.name));
  const annotations = new Set<string>(schemaDefinition.annotations.map((s) => s.name));
  for (const block of blocks) {
    expect(blockTypes.has(block._type), block._type).toBe(true);
    if (block._type !== "block") continue;
    const text = block as PortableTextBlock & {
      style?: string;
      listItem?: string;
      markDefs?: { _key: string; _type: string }[];
      children: { marks?: string[] }[];
    };
    if (text.style) expect(styles.has(text.style), text.style).toBe(true);
    if (text.listItem) expect(lists.has(text.listItem), text.listItem).toBe(true);
    const defs = new Set(text.markDefs?.map((d) => d._key));
    for (const def of text.markDefs ?? []) expect(annotations.has(def._type)).toBe(true);
    for (const child of text.children)
      for (const mark of child.marks ?? [])
        expect(marks.has(mark) || defs.has(mark), mark).toBe(true);
  }
}

const SEEDED = ["/welcome.md", "/notes/ideas.md", "/docs/cheatsheet.md"] as const;

/** apps/files' seeded Markdown files. */
const files: Record<string, string> = {
  "/welcome.md": [
    "# Welcome",
    "",
    "A file browser and editors running entirely in the browser, on the StateWalker platform.",
    "",
    "## Getting started",
    "",
    "Open a file from the Explorer, edit it, and save with Ctrl+S.",
    "",
    "## Files",
    "",
    "Browser Storage keeps its files in the browser's private storage (OPFS); Temporary keeps",
    "them in memory until the page reloads. Right-click an entry for its commands.",
    "",
    "## Markdown",
    "",
    "Use *Markdown: Open Preview to the Side* and *Markdown: Show Outline*.",
    "",
  ].join("\n"),
  "/notes/ideas.md": [
    "# Ideas",
    "",
    "- A shell for the mesh",
    "- Components installed at runtime",
    "",
    "Plain line",
    "",
    "Another line",
    "",
  ].join("\n"),
  "/docs/cheatsheet.md": [
    "# Cheatsheet",
    "",
    "| Syntax | Result |",
    "|---|---|",
    "| `**bold**` | **bold** |",
    "| `_italic_` | _italic_ |",
    "| `[link](https://example.com)` | [link](https://example.com) |",
    "",
    "```js",
    "# not a heading",
    "```",
    "",
  ].join("\n"),
};

describe("Markdown round trip", () => {
  for (const path of SEEDED) {
    it(`keeps the structure of the seeded ${path}`, () => {
      const markdown = files[path] as string;
      const blocks = markdownToBlocks(markdown);
      checkSchema(blocks);
      const saved = blocksToMarkdown(blocks);
      expect(structure(markdownToBlocks(saved))).toEqual(structure(blocks));
      // Saved once, the text is a fixpoint: loading and saving it again changes nothing.
      expect(blocksToMarkdown(markdownToBlocks(saved))).toBe(saved);
      expect(normalizeMarkdown(markdown)).toBe(saved);
    });
  }

  it("reads the seeded files' structure", () => {
    const shape = (path: (typeof SEEDED)[number]) =>
      markdownToBlocks(files[path] as string).map((b) => {
        const t = b as { _type: string; style?: string; listItem?: string };
        return t._type === "block" ? (t.listItem ?? t.style) : t._type;
      });
    expect(shape("/welcome.md")).toEqual([
      "h1",
      "normal",
      "h2",
      "normal",
      "h2",
      "normal",
      "h2",
      "normal",
    ]);
    expect(shape("/notes/ideas.md")).toEqual(["h1", "bullet", "bullet", "normal", "normal"]);
    expect(shape("/docs/cheatsheet.md")).toEqual(["h1", "table", "code"]);
  });

  it("keeps what the toolbar makes", () => {
    const markdown = [
      "## Two",
      "",
      "#### Four",
      "",
      "Some **bold**, _italic_, `code`, ~~gone~~ and a [link](https://example.com).",
      "",
      "> quoted",
      "",
      "1. one",
      "2. two",
      "   - nested",
      "",
      "Tasks:",
      "",
      "- [x] done",
      "- [ ] todo",
      "",
      "```ts",
      "const a = 1;",
      "```",
      "",
      "---",
      "",
    ].join("\n");
    const blocks = markdownToBlocks(markdown);
    checkSchema(blocks);
    const saved = blocksToMarkdown(blocks);
    expect(saved).toBe(markdown);
    expect(structure(markdownToBlocks(saved))).toEqual(structure(blocks));
  });

  it("saves an empty document as an empty file", () => {
    expect(blocksToMarkdown([])).toBe("");
    expect(blocksToMarkdown(undefined)).toBe("");
    expect(normalizeMarkdown("")).toBe("");
  });
});
