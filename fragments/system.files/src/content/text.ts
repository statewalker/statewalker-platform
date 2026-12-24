// A text file as a document: its chunks, cut at blank lines, are its sections. Prose gives
// paragraphs; code and data are code blocks.

import type { ContentBlock, ContentDocument } from "../api.js";
import { documentOf, type SectionSource } from "./document.js";

/** A chunk's size, in characters. */
const CHUNK = 1500;
const PROSE = /^(txt|text|log|rst|adoc)?$/;

/** `text` in a fence no line of it closes. */
function fenced(text: string, language: string): string {
  let ticks = 3;
  for (const [run] of text.matchAll(/`{3,}/g)) ticks = Math.max(ticks, run.length + 1);
  const fence = "`".repeat(ticks);
  return `${fence}${language}\n${text}\n${fence}`;
}

const paragraph = (text: string, key: () => string): ContentBlock => ({
  _type: "block",
  _key: key(),
  style: "normal",
  markDefs: [],
  children: [{ _type: "span", _key: key(), text, marks: [] }],
});

/** The document of a text file of this name. */
export function textDocument(name: string, text: string): ContentDocument {
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const prose = PROSE.test(extension);
  const lines = text.split("\n");
  const sources: SectionSource[] = [];
  let start = 0;
  let body: string[] = [];
  let size = 0;
  const close = (end: number) => {
    const chunk = body.join("\n").trimEnd();
    if (chunk.trim())
      sources.push({
        key: `p${sources.length + 1}`,
        title: name,
        level: 0,
        place: { startLine: start + 1, endLine: end },
        blocks: (key) =>
          prose
            ? chunk
                .split(/\n\s*\n/)
                .filter((p) => p.trim())
                .map((p) => paragraph(p, key))
            : [{ _type: "code", _key: key(), language: extension, code: chunk }],
        markdown: () => (prose ? chunk : fenced(chunk, extension)),
      });
    body = [];
    size = 0;
  };
  lines.forEach((line, i) => {
    // a chunk ends at a blank line once it is nearly full
    if (line.trim() === "" && size >= CHUNK - 200) {
      close(i);
      start = i + 1;
      return;
    }
    if (size + line.length > CHUNK && body.length) {
      close(i);
      start = i;
    }
    if (!body.length && line.trim() === "") {
      start = i + 1;
      return;
    }
    body.push(line);
    size += line.length + 1;
  });
  close(lines.length);
  return documentOf(sources, () => (prose ? text : fenced(text.trimEnd(), extension)));
}
