// The commit a page is written from (statewalker/statewalker-root#1199): each source names it and
// the lines of its words, so that they are found again when the file changed since. A page written
// before keeps its own: another commit writes no page again.

import type { Workspace } from "@statewalker/core.sdk";
import { GetStatus, ListRemotes } from "@statewalker/fragment.git/api";
import type { SectionPlace } from "@statewalker/system.files/api";
import type { Corpus } from "./corpus.js";
import type { Fact } from "./page.js";
import { plain } from "./words.js";

/** The last commit of a site's project. */
export interface CommitNow {
  id: string;
  /** Where the site that hosts the repository shows its files at that commit; none: nobody else
   * has the commit, or it is not known how. */
  web?: string;
  /** Whether the commit has a file as it is now. */
  has(path: string): boolean;
}

/** The runtime, as it runs commands. */
export interface Runs {
  // biome-ignore lint/suspicious/noExplicitAny: a command's arguments and reply are its own
  run(command: any, args: any): Promise<any>;
}

/** Where sites that host repositories show a file at a commit. */
const HOSTS: Record<string, string> = {
  "github.com": "blob",
  "codeberg.org": "src/commit",
  "gitlab.com": "-/blob",
};

/** The address of the files of the commit `id` of the repository at `remote`: never what the address
 * of a remote may hold of a key. */
export function webOf(remote: string, id: string): string | undefined {
  const found =
    /^(?:https?:\/\/(?:[^/@\s]*@)?|ssh:\/\/git@|git@)([\w.-]+)[/:]([\w.~/-]+?)(?:\.git)?\/?$/i.exec(
      remote.trim(),
    );
  const [, host = "", path = ""] = found ?? [];
  const kind = HOSTS[host.toLowerCase()];
  if (!kind || !/^[\w~-][\w.~-]*(?:\/[\w~-][\w.~-]*)+$/.test(path)) return undefined;
  return `https://${host.toLowerCase()}/${path}/${kind}/${id}`;
}

/** The commit of `project`; undefined: it is no repository, or has none yet. */
export async function commitOf(
  runtime: Runs,
  ws: Workspace,
  project: string,
): Promise<CommitNow | undefined> {
  if (!ws.registry.command(GetStatus.id)) return undefined;
  const status = await runtime.run(GetStatus, { project, ignored: true }).catch(() => undefined);
  if (!/^[0-9a-f]{40,64}$/.test(status?.head ?? "")) return undefined;
  const { head, upstream } = status;
  // a new folder, or an ignored one, stands for all it holds
  const other = new Set<string>(
    [...status.entries.map((e: { path: string }) => e.path), ...(status.ignored ?? [])].map(
      (path) => path.replace(/\/$/, ""),
    ),
  );
  const has = (path: string) => {
    for (let at = path; at; at = at.slice(0, Math.max(0, at.lastIndexOf("/"))))
      if (other.has(at)) return false;
    return true;
  };
  // one that was not pushed is nowhere else
  if (!upstream || upstream.gone || upstream.ahead) return { id: head, has };
  const { remotes } = await runtime
    .run(ListRemotes, { project })
    .catch(() => ({ remotes: [] as { name: string; url: string }[] }));
  const remote = remotes.find((r: { name: string }) => upstream.name.startsWith(`${r.name}/`));
  const web = remote && webOf(remote.url, head);
  return { id: head, has, ...(web && { web }) };
}

/** Where a quote is in its section: the lines of its words, when the section's are known. */
export function placeOf(
  corpus: Pick<Corpus, "passages">,
  { path, section, quote }: Pick<Fact, "path" | "section" | "quote">,
): SectionPlace | undefined {
  const pieces = corpus.passages.filter((p) => p.path === path && p.piece.section === section);
  const [first] = pieces;
  if (!first) return undefined;
  const { place, code, text } = first.piece;
  if (!code || pieces.length > 1 || place.startLine === undefined) return place;
  const lines = text.split("\n");
  if (/^\s*(?:```|~~~)/.test(lines[0] ?? "")) lines.shift();
  const said = quote.split("\n").map(plain).filter(Boolean);
  const from = lines.findIndex((line) => plain(line).includes(said[0] ?? ""));
  if (from < 0 || !said.length) return place;
  // the words between follow it: another line may begin alike
  let to = from;
  for (let i = 1; i < said.length; to++) {
    if (to + 1 >= lines.length) return place;
    if (plain(lines[to + 1] ?? "") === "") continue;
    if (!plain(lines[to + 1] ?? "").includes(said[i++] as string)) return place;
  }
  return { ...place, startLine: place.startLine + from, endLine: place.startLine + to };
}

/** The facts of a page as it is saved: where their words are now, and in which commit. */
export function settle(
  facts: Record<string, Fact>,
  corpus: Pick<Corpus, "passages">,
  commit: CommitNow | undefined,
): void {
  for (const [id, { at: _, ...fact }] of Object.entries(facts)) {
    const place = placeOf(corpus, fact) ?? fact.place;
    const at = commit?.has(fact.path) && {
      commit: commit.id,
      ...(commit.web && { web: commit.web }),
    };
    facts[id] = { ...fact, place, ...(at && { at }) };
  }
}
