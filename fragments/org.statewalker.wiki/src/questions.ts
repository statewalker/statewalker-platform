// First questions about the wikis, from their documents' names alone (sandclaw's first-steps
// prototype): the names are known at once, long before anything is indexed. Only documents the
// search covers count, so that each question can be answered, and only those the caller may read.

import type { Workspace } from "@statewalker/core.sdk";
import type { AgentContextScope } from "@statewalker/fragment.assistant/api";
import { MarkdownAdapter, ProjectFiles } from "@statewalker/system.files/api";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import { ID, WikiStore } from "./api.js";
import { indexable, TEXT_EXTENSIONS } from "./index-core.js";
import { wikisOf } from "./indexer.js";

/** At most this many names are kept, a share for each folder: enough to tell. */
const MAX_NAMES = 500;
/** At most this many are read of a folder to find its share: those hidden from the caller count. */
const MAX_READ = 5000;
/** How many are asked about at once. */
const BATCH = 200;

const nameOf = (path: string) =>
  (path.split("/").at(-1) ?? path).replace(/\.[^.]+$/, "").normalize();

/** "Dupont - offer" -> "Dupont": documents about a client or a job are named that way. */
const topicOf = (name: string) => /^(.+?)\s+[—–-]\s+\S/.exec(name)?.[1]?.trim();

/** What at least two documents are about, most documents first (ties: first seen first). */
export function topics(names: readonly string[]): string[] {
  const counts = new Map<string, number>();
  for (const name of names) {
    const topic = topicOf(name);
    if (topic) counts.set(topic, (counts.get(topic) ?? 0) + 1);
  }
  return [...counts]
    .filter(([, n]) => n > 1)
    .sort((a, b) => b[1] - a[1])
    .map(([topic]) => topic);
}

/** The latest quarter named ("2026-Q3", "Q3 2026"), as "Q3 2026". */
export function latestQuarter(names: readonly string[]): string | undefined {
  const found = names.flatMap((name) => {
    const m =
      /\b(?<y>\d{4})[-_ ]?Q(?<q>[1-4])\b/i.exec(name) ??
      /\bQ(?<q>[1-4])[-_ ]?(?<y>\d{4})\b/i.exec(name);
    return m?.groups ? [`${m.groups.y} ${m.groups.q}`] : [];
  });
  const [year, quarter] = found.sort().at(-1)?.split(" ") ?? [];
  return year && `Q${quarter} ${year}`;
}

/** The latest meeting note's day ("meeting 2026-10-02", "2026-10-02 meeting"). */
export function latestMeeting(names: readonly string[]): Date | undefined {
  const days = names
    .filter((name) => /\bmeeting\b/i.test(name))
    .flatMap((name) => /\b\d{4}-\d{2}-\d{2}\b/.exec(name)?.[0] ?? [])
    .map((day) => new Date(`${day}T00:00:00Z`))
    .filter((day) => !Number.isNaN(day.getTime()));
  return days.sort((a, b) => a.getTime() - b.getTime()).at(-1);
}

/** The questions documents' names suggest, the most telling first. Names that say nothing give one
 * question about each folder; no document, no question. */
export function questionsOf(
  paths: readonly string[],
  folders: readonly string[],
  t: Translate,
): string[] {
  if (!paths.length) return [];
  const names = paths.map(nameOf);
  const [first, second] = topics(names);
  const quarter = latestQuarter(names);
  const meeting = latestMeeting(names);
  const date =
    meeting &&
    new Intl.DateTimeFormat(t.locale, { dateStyle: "long", timeZone: "UTC" }).format(meeting);
  const questions = [
    first && t("question.status", "What's the status of {topic}?", { topic: first }),
    quarter && t("question.figures", "Summarise the {quarter} figures", { quarter }),
    date && t("question.meeting", "What did we agree at the meeting on {date}?", { date }),
    second && t("question.about", "What do we have on {topic}?", { topic: second }),
    names.some((n) => /^to-?do$/i.test(n)) &&
      t("question.todo", "What's still open on my todo list?"),
  ].filter((q): q is string => !!q);
  return questions.length
    ? questions
    : folders.map((title) => t("question.folder", "What is {title} about?", { title }));
}

/** The first of `uris` that `visible` keeps, `share` at most. What is hidden takes none of the
 * share, so a large hidden folder leaves room for the next. */
export async function firstVisible(
  uris: AsyncIterable<string>,
  visible: (uris: string[]) => Promise<string[]>,
  share: number,
): Promise<string[]> {
  const kept: string[] = [];
  let batch: string[] = [];
  let read = 0;
  for await (const uri of uris) {
    batch.push(uri);
    read++;
    if (batch.length < BATCH && read < MAX_READ) continue;
    kept.push(...(await visible(batch)));
    batch = [];
    if (kept.length >= share || read >= MAX_READ) break;
  }
  if (batch.length) kept.push(...(await visible(batch)));
  return kept.slice(0, share);
}

/** The first questions about the wikis the caller of `ctx` may read. */
export async function suggest(workspace: Workspace, ctx: AgentContextScope): Promise<string[]> {
  const store = ctx.get(WikiStore);
  const all = await wikisOf(workspace);
  const readable = new Set(await store.visible(all.map((w) => w.uri)));
  const wikis = all.filter((w) => readable.has(w.uri));
  const share = Math.ceil(MAX_NAMES / Math.max(1, wikis.length));
  const paths: string[] = [];
  const folders: string[] = [];
  // a kind of file that nothing here reads (a PDF without its fragment) is not searched either
  const kinds = new Map<string, boolean>();
  const read = (uri: string) => {
    const kind = (/\.([^./]+)$/.exec(uri)?.[1] ?? "").toLowerCase();
    let known = kinds.get(kind);
    if (known === undefined) {
      // system.files reads any file as text: only a reader that names its kinds knows this one
      known =
        TEXT_EXTENSIONS.includes(kind) ||
        workspace.registry
          .match(workspace.resource(uri), MarkdownAdapter.id)
          .some((p) => p.mime || p.extensions);
      kinds.set(kind, known);
    }
    return known;
  };
  for (const project of workspace.storages()) {
    const files = project.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = project.root.replace(/\/+$/, "");
    for (const wiki of wikis.filter((w) => w.uri.startsWith(`${root}/`))) {
      const documents = async function* () {
        for await (const e of files.list(`/${wiki.title}`, { recursive: true }))
          if (e.kind === "file" && indexable(e.path)) {
            const uri = `${root}${e.path.replace(/[%#?]/g, encodeURIComponent)}`;
            if (read(uri)) yield uri;
          }
      };
      const found = await firstVisible(documents(), (uris) => store.visible(uris), share);
      if (!found.length) continue;
      paths.push(...found.map((uri) => decodeURIComponent(uri)));
      folders.push(wiki.title);
    }
  }
  return questionsOf(paths, folders, await ctx.get(L10n).translator(ID));
}
