// The wiki's citations as pure functions (wiki.core's citation form): a citation names a section
// as `[[/<path>#<section>]]`, its path relative to the wiki. Its sections, their index and their
// ranking are the search fragment's (statewalker/statewalker-root#862): a section is one of its
// blocks, and a section's key is its block's.

import type { SectionPlace } from "@statewalker/system.files/api";

/** Read as text everywhere. */
export const TEXT_EXTENSIONS = ["md", "markdown", "txt", "text"];

/** The files of a wiki its search covers: Markdown and text, PDF, e-books, and the files of Word, Excel,
 * PowerPoint and OpenDocument. Code and data are not documents. A kind is read when a fragment of
 * the application reads it (system.files' `MarkdownAdapter`); the search leaves the others out. */
export const WIKI_EXTENSIONS = [
  ...TEXT_EXTENSIONS,
  "pdf",
  "epub",
  ...["docx", "docm", "dotx", "dotm", "xlsx", "xlsm", "xltx", "xltm"],
  ...["pptx", "pptm", "ppsx", "potx", "odt", "ott", "ods", "ots", "odp", "otp"],
];

const DOCUMENT = new RegExp(`\\.(${WIKI_EXTENSIONS.join("|")})$`, "i");

/** Whether a file of the wiki is one of its documents, never under a dot folder. */
export const indexable = (path: string) =>
  DOCUMENT.test(path) && !path.split("/").some((part) => part.startsWith("."));

/** A section's citation: `[[/<path>#<key>]]`, its path relative to the wiki. The marks of a
 * citation are encoded in a path ("Budget [v2].xlsx"), or it would not be read back. */
export const citation = (path: string, key: string) =>
  `[[/${path.replace(/[%#[\]]/g, encodeURIComponent)}${key ? `#${key}` : ""}]]`;

/** A section as a Markdown link, which opens the document at it wherever the text is: for who writes
 * outside a wiki (an agent in a chat, whose answer may be kept as a note). */
export const linkOf = ({
  uri,
  section,
  title,
  path,
}: Record<"uri" | "section" | "title" | "path", string>) => {
  const name = (title || path.slice(path.lastIndexOf("/") + 1)).replace(/\s+/g, " ");
  const address = `${uri}${section ? `#${section}` : ""}`;
  return `[${name.replace(/[[\]\\]/g, "\\$&")}](${address.replace(/[()\s]/g, (c) => `%${c.charCodeAt(0).toString(16)}`)})`;
};

/** The citations a text holds, in order, their paths as written. */
export const parseCitations = (text: string): { path: string; key: string }[] =>
  [...text.matchAll(/\[\[\/([^\]#]+)(?:#([^\]]*))?\]\]/g)].map((m) => ({
    path: m[1] ?? "",
    key: m[2] ?? "",
  }));

/** Where a section is, alone: what it holds of `SectionPlace`. */
export function placeOf({
  startLine,
  endLine,
  page,
  sheet,
  startRow,
  endRow,
  slide,
  time,
}: SectionPlace): SectionPlace {
  const place = { startLine, endLine, page, sheet, startRow, endRow, slide, time };
  return Object.fromEntries(Object.entries(place).filter(([, v]) => v !== undefined));
}
