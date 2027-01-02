// The headings of a Word document as its engine holds it: what the Outline lists, and where a
// search result's section is.

import type { useDocxEditor } from "@extend-ai/react-docx";
import { headingAt } from "@statewalker/system.files/addresses";

export type Nodes = ReturnType<typeof useDocxEditor>["model"]["nodes"];

/** The document's headings, each with the place of its paragraph among the document's parts. */
export const headingsOf = (nodes: Nodes) =>
  nodes.flatMap((node, i) => {
    const level = node.type === "paragraph" ? node.style?.headingLevel : undefined;
    if (node.type !== "paragraph" || !level) return [];
    const label = node.children
      .map((c) => (c.type === "text" ? c.text : ""))
      .join("")
      .trim();
    return label ? [{ level, label, node: i }] : [];
  });

type Part = Nodes[number];
/** The text of a part of the document: a paragraph's, or all its cells' of a table. */
export const textOf = (node: Part): string =>
  node.type === "paragraph"
    ? node.children.map((c) => (c.type === "text" ? c.text : "")).join("")
    : node.rows.flatMap((row) => row.cells.flatMap((cell) => cell.nodes.map(textOf))).join("\n");

/** Where the section that starts at the part `start` ends: at the next heading. */
export const sectionEnd = (nodes: Nodes, start: number | "start"): number =>
  headingsOf(nodes).find(({ node }) => start === "start" || node > start)?.node ?? nodes.length;

/** The sections the document's content (src/content/word.ts) adds after its text. */
const NOTES = ["Footnotes", "Endnotes"];

/** Where the section `key` starts: a paragraph, the document's "start" or, for its notes, its "end";
 * undefined when the document has no such section (any more). */
export function sectionStart(nodes: Nodes, key: string): number | "start" | "end" | undefined {
  if (!key) return "start";
  const headings = headingsOf(nodes);
  const labels = headings.map((h) => h.label);
  const at = headingAt(key, labels);
  if (at >= 0) return headings[at]?.node;
  return NOTES.some((title) => headingAt(key, [...labels, title]) >= 0) ? "end" : undefined;
}
