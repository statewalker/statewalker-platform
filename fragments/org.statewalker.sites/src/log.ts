// The log of a site, `_log.md` of its folder: what was read, written and kept, when and by
// whom, one line each, only ever added to. Only the name of a file that is no longer read, gone or
// hidden from one of the site's readers, is taken out of it.

import { linkTo } from "./addresses.js";
import { CONTENTS, type Contents, KEPT_BY_SITE } from "./contents.js";
import { escaped, unescaped } from "./page.js";
import type { Say } from "./texts.js";

/** How many files or pages a line names. */
const NAMED = 20;

/** Who did it: a member, or the agent that did it for them; nobody: the runtime itself. */
export interface Doer {
  user?: string;
  agent?: string;
}

const listed = (names: readonly string[]) =>
  [...names.slice(0, NAMED), ...(names.length > NAMED ? [`+${names.length - NAMED}`] : [])].join(
    ", ",
  );

const fileLink = (folder: string, path: string) => `[${escaped(path)}](${linkTo(folder, path)})`;
export const filesNamed = (folder: string, paths: readonly string[]) =>
  listed(paths.map((path) => fileLink(folder, path)));
export const pagesNamed = (contents: Contents, files: readonly string[]) => {
  const titles = new Map(contents.pages.map((p) => [p.file, p.title]));
  return listed(files.map((f) => `[${escaped(titles.get(f) ?? f)}](${encodeURIComponent(f)})`));
};

/** The log with one line more. */
export function logged(
  log: string | undefined,
  o: { title: string; at: number; by: Doer; what: readonly string[]; say: Say },
): string {
  const { by, say } = o;
  const who = !by.user
    ? say("log.itself")
    : by.agent
      ? say("log.agent", { agent: by.agent, user: by.user })
      : by.user;
  const when = new Date(o.at).toISOString().slice(0, 16).replace("T", " ");
  const line = `- ${when} UTC, ${escaped(who)}: ${o.what.join(" ")}`;
  const before = log?.trim()
    ? log.trimEnd()
    : `# ${escaped(say("log.title", { site: o.title }))}\n\n[${escaped(o.title)}](${CONTENTS})\n\n${KEPT_BY_SITE}\n`;
  return `${before}\n${line}\n`;
}

/** The log without the names of the files that are not among `files`: a link that leads out of the
 * site's folder is a file's, wherever that folder was when it was written. */
export function unnamed(log: string, files: readonly string[], say: Say): string {
  const known = new Set(files.map((path) => unescaped(escaped(path))));
  // between two of these, a name whole: a bracket within one is escaped
  const parts = log.split(/(?<!\\)\]\(/);
  let out = "";
  parts.forEach((part, i) => {
    const next = parts[i + 1];
    if (next === undefined) {
      out += part;
      return;
    }
    let at = part.lastIndexOf("[");
    while (at > 0 && part[at - 1] === "\\") at = part.lastIndexOf("[", at - 1);
    const end = next.startsWith("../") ? next.indexOf(")") : -1;
    if (at < 0 || end < 0 || known.has(unescaped(part.slice(at + 1)))) out += `${part}](`;
    else {
      out += `${part.slice(0, at)}${say("log.unnamed")}`;
      parts[i + 1] = next.slice(end + 1);
    }
  });
  return out;
}
