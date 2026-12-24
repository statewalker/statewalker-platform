// Markdown as a document: a section for each heading, its Portable Text through
// @portabletext/markdown; and blocks a reader of another format made, as Markdown.

import { markdownToPortableText, portableTextToMarkdown } from "@portabletext/markdown";
import type { ContentBlock, ContentDocument } from "../api.js";
import { documentOf, type SectionSource, sectionKeys, Unreadable } from "./document.js";

type Blocks = Parameters<typeof portableTextToMarkdown>[0];

/** The Markdown of `blocks`, with no line end after it. */
export function blocksToMarkdown(blocks: readonly ContentBlock[]): string {
  if (!blocks.length) return "";
  try {
    return portableTextToMarkdown(blocks as unknown as Blocks).trimEnd();
  } catch (e) {
    // one line with hundreds of thousands of signs to escape is more than the library's stack holds
    if (e instanceof RangeError) throw new Unreadable("too-large");
    throw e;
  }
}

/** The end of the YAML properties at the top of `lines`, as a count of lines; 0 for none. */
function propertiesEnd(lines: readonly string[]): number {
  if (!/^---[ \t]*$/.test(lines[0] ?? "")) return 0;
  const end = lines.findIndex((line, i) => i > 0 && /^---[ \t]*$/.test(line));
  return end < 0 ? 0 : end + 1;
}

/** The document of a Markdown text, its lines ending with "\n". Its sections are its source, letter
 * for letter; the properties at its top are in no block. */
export function markdownDocument(name: string, text: string): ContentDocument {
  const lines = text.split("\n");
  const properties = propertiesEnd(lines);
  const nextKey = sectionKeys();
  // what links name (`[a]: https://…`) may stand in any section
  const definitions: string[] = [];
  const sources: SectionSource[] = [];
  const open = (key: string, title: string, level: number, first: number, end: number) => {
    const source = lines.slice(first, end);
    if (key === "" && !source.some((l) => l.trim())) return;
    sources.push({
      key,
      title,
      level,
      place: { startLine: first + 1, endLine: end },
      markdown: () => source.join("\n").trimEnd(),
      blocks: (keyGenerator) => {
        const body = lines.slice(Math.max(first, properties), end).join("\n");
        return markdownToPortableText(`${body}\n\n${definitions.join("\n")}`, {
          keyGenerator,
        }) as unknown as ContentBlock[];
      },
    });
  };
  let current = { key: "", title: name, level: 0, first: 0 };
  let fence: { mark: string; length: number } | undefined;
  for (let i = properties; i < lines.length; i++) {
    const line = lines[i] as string;
    const mark = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (mark) {
      const [, run = "", rest = ""] = mark;
      // a fence is closed by one of its kind, as long or longer, with nothing after it
      if (!fence) {
        if (run[0] === "~" || !rest.includes("`"))
          fence = { mark: run[0] ?? "", length: run.length };
      } else if (run[0] === fence.mark && run.length >= fence.length && !rest.trim())
        fence = undefined;
      continue;
    }
    if (fence) continue;
    if (/^ {0,3}\[[^\]^][^\]]{0,998}\]:[ \t]*\S/.test(line)) definitions.push(line);
    const heading = /^ {0,3}(#{1,6})(?:[ \t]+(.*))?$/.exec(line);
    if (!heading) continue;
    open(current.key, current.title, current.level, current.first, i);
    const title = (heading[2] ?? "")
      .trim()
      .replace(/(^|[ \t])#+$/, "")
      .trim();
    current = {
      key: nextKey(title),
      title,
      level: (heading[1] ?? "#").length,
      first: i,
    };
  }
  open(current.key, current.title, current.level, current.first, lines.length);
  return documentOf(sources, () => text);
}
