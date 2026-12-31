// A text file as a document. A file of code has a section for each symbol at its top level
// (code.ts); any other, and code with none, has chunks cut at blank lines. Prose gives paragraphs;
// code and data are code blocks.

import type { ContentBlock, ContentDocument } from "../api.js";
import { isCode, symbolsOf } from "./code.js";
import { documentOf, type SectionSource } from "./document.js";

/** A chunk's size, in characters. */
const CHUNK = 1500;
/** The most symbols of a file that are sections of their own: a generated one has thousands. */
const SYMBOLS = 500;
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
  const code = (text: string) => ({
    blocks: (key: () => string): ContentBlock[] => [
      { _type: "code", _key: key(), language: extension, code: text },
    ],
    markdown: () => fenced(text, extension),
  });
  const close = (end: number) => {
    const chunk = body.join("\n").trimEnd();
    if (chunk.trim())
      sources.push({
        key: `p${sources.length + 1}`,
        title: name,
        level: 0,
        place: { startLine: start + 1, endLine: end },
        ...(prose
          ? {
              blocks: (key: () => string) =>
                chunk
                  .split(/\n\s*\n/)
                  .filter((p) => p.trim())
                  .map((p) => paragraph(p, key)),
              markdown: () => chunk,
            }
          : { code: true, ...code(chunk) }),
      });
    body = [];
    size = 0;
  };
  const found = isCode(extension) ? symbolsOf(lines, extension) : [];
  const symbols = found.length > SYMBOLS ? [] : found;
  // what comes before the first symbol: imports, the comment at the head
  lines.slice(0, symbols[0]?.start).forEach((line, i) => {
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
  close(symbols[0]?.start ?? lines.length);
  const keys = new Set(sources.map((s) => s.key));
  for (const { name, start, end } of symbols) {
    const own = lines.slice(start, end).join("\n").trimEnd();
    let key = name;
    // the chunks' own keys are p1, p2…
    for (let n = /^p\d+$/.test(name) ? 1 : 2; keys.has(key) || (key === name && n === 1); n++)
      key = `${name}-${n}`;
    keys.add(key);
    sources.push({
      key,
      title: name,
      level: 0,
      place: { startLine: start + 1, endLine: start + own.split("\n").length },
      code: true,
      ...code(own),
    });
  }
  return documentOf(sources, () => (prose ? text : fenced(text.trimEnd(), extension)));
}
