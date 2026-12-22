// First questions about the wikis, from their documents' names alone (sandclaw's first-steps
// prototype): the names are known at once, long before anything is indexed. Only documents the
// search covers count, so that each question can be answered, and only those the caller may read.

import type { Workspace } from "@statewalker/core.sdk";
import type { AgentContextScope } from "@statewalker/fragment.assistant/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { L10n, type Translate } from "@statewalker/system.l10n/api";
import { ID, WikiStore } from "./api.js";
import { indexable } from "./index-core.js";
import { wikisOf } from "./indexer.js";

/** At most this many names are read: enough to tell, and quick on a large project. */
const MAX_NAMES = 500;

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

/** The first questions about the wikis the caller of `ctx` may read. */
export async function suggest(workspace: Workspace, ctx: AgentContextScope): Promise<string[]> {
  const wikis = await wikisOf(workspace);
  const uris: string[] = [];
  for (const project of workspace.mounts()) {
    const files = project.get(ProjectFiles)?.files;
    if (!files) continue;
    const root = project.root.replace(/\/+$/, "");
    for (const wiki of wikis.filter((w) => w.uri.startsWith(`${root}/`))) {
      const folder = wiki.uri.slice(root.length);
      for await (const e of files.list(folder, { recursive: true })) {
        if (uris.length >= MAX_NAMES) break;
        if (e.kind === "file" && indexable(e.path)) uris.push(`${root}${e.path}`);
      }
    }
  }
  const visible = await ctx.get(WikiStore).visible(uris);
  const folders = wikis.filter((w) => visible.some((uri) => uri.startsWith(`${w.uri}/`)));
  return questionsOf(
    visible,
    folders.map((w) => w.title),
    await ctx.get(L10n).translator(ID),
  );
}
