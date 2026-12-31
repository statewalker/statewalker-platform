// The log of a site, `site-log.md` of its folder: what was read, written and kept, when and by
// whom, one line each, only ever added to. Only the name of a file that is no longer read, gone or
// hidden from one of the site's readers, is taken out of it.

import { linkTo } from "./addresses.js";
import { CONTENTS, type Contents } from "./contents.js";
import { escaped } from "./page.js";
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
    : `# ${escaped(say("log.title", { site: o.title }))}\n\n[${escaped(o.title)}](${CONTENTS})\n`;
  return `${before}\n${line}\n`;
}

/** The log without the names of `paths`. */
export const unnamed = (log: string, folder: string, paths: readonly string[], say: Say) =>
  paths.reduce((text, path) => text.replaceAll(fileLink(folder, path), say("log.unnamed")), log);
