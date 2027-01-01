// The line of a page that leads to others about the same things ("See also: …"). A person or their
// agent accepted each of them; the runtime writes the line, before the page's sources, and takes
// none of its pages for a person's text (`oursOf`).

import type { Contents } from "./contents.js";
import { escaped } from "./page.js";
import type { PageRecord } from "./state.js";
import { hashOf } from "./words.js";

/** The pages a page leads to, and the line as it stands on it. */
export interface Also {
  files: string[];
  line: string;
}

/** The pages of the site a text links, by their files. */
export function pagesLinked(text: string): Set<string> {
  const files = new Set<string>();
  for (const [, href] of text.matchAll(/\]\(<?(?:\.\/)?([^()\s>/:#]+\.md)(?:#[^()\s>]*)?>?/gi))
    try {
      files.add(decodeURIComponent(href as string).normalize());
    } catch {
      // no address
    }
  return files;
}

/** The line that leads to `files`; "": none of them is a page of the site. `linked`: those a
 * person's own text leads to already. */
export function alsoLine(
  files: readonly string[],
  contents: Pick<Contents, "pages">,
  words: (pages: string) => string,
  linked: ReadonlySet<string> = new Set(),
): string {
  const links = contents.pages
    .filter((p) => files.includes(p.file) && !linked.has(p.file))
    .map((p) => `[${escaped(p.title)}](${encodeURIComponent(p.file)})`);
  return links.length ? words(links.join(", ")) : "";
}

/** The page with the line in place of the one `before`, or else before its list of sources. */
export function withAlso(
  text: string,
  before: string | undefined,
  line: string,
  sources: string,
): string {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const lines = text.split(/\r?\n/);
  const old = before ? lines.lastIndexOf(before) : -1;
  if (old >= 0) {
    if (line) lines[old] = line;
    else lines.splice(old, lines[old + 1]?.trim() === "" ? 2 : 1);
    return lines.join(eol);
  }
  if (!line) return text;
  const at = lines.findLastIndex((l) => l.trim() === `## ${sources}`);
  if (at >= 0) lines.splice(at, 0, line, "");
  else {
    while (lines.length && !lines.at(-1)?.trim()) lines.pop();
    lines.push("", line, "");
  }
  return lines.join(eol);
}

/** The fingerprints of the blocks of a page the runtime wrote. */
export const oursOf = (record: PageRecord | undefined): string[] => [
  ...(record?.saved?.blocks ?? []),
  ...(record?.also?.line ? [hashOf(record.also.line)] : []),
];
