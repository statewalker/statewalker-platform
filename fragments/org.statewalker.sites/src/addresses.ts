// Where the links of a page lead: to a file, to lines of it, to a commit of it on the web.

import type { SectionPlace } from "@statewalker/system.files/api";
import { isCode } from "@statewalker/system.files/content";
import type { Fact } from "./page.js";

/** The address of `path` from a page in `folder` (both in the project). */
export function linkTo(folder: string, path: string): string {
  const from = folder.split("/").filter(Boolean);
  const to = path.split("/");
  while (from.length && to.length > 1 && from[0] === to[0]) {
    from.shift();
    to.shift();
  }
  return [
    ...from.map(() => ".."),
    ...to.map((p) =>
      encodeURIComponent(p).replace(/[()']/g, (c) => `%${c.charCodeAt(0).toString(16)}`),
    ),
  ].join("/");
}

/** The lines of a file of code or text, as an address names them. */
export const linesOf = (path: string, { startLine, endLine }: SectionPlace) => {
  const extension = /\.(\w+)$/.exec(path)?.[1]?.toLowerCase() ?? "";
  if (startLine === undefined || !isCode(extension)) return "";
  return `#L${startLine}${endLine && endLine > startLine ? `-L${endLine}` : ""}`;
};

/** Where a commit's files are on the web: nothing in it means anything in a page. */
export const WEB = /^https:\/\/[\w.-]+(?:\/[\w.~-]+)+$/;

/** The address of a fact's words in the commit it was read from, where that is known. */
export function webAddress({ path, place, at }: Pick<Fact, "path" | "place" | "at">) {
  // the state it is kept in can be written by others
  if (!at?.web || !WEB.test(at.web)) return undefined;
  const { startLine, endLine } = place;
  const lines =
    startLine === undefined
      ? ""
      : `#L${startLine}${endLine && endLine > startLine ? `-${at.web.startsWith("https://gitlab.") ? "" : "L"}${endLine}` : ""}`;
  // a text is shown drawn there, without its lines
  const drawn = lines && /\.(?:md|markdown)$/i.test(path) ? "?plain=1" : "";
  return `${at.web}/${linkTo("", path)}${drawn}${lines}`;
}
