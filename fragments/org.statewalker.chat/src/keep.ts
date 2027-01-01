// An answer of a chat kept as a page of a project: its question as the title, the answer as it was
// written, its links to the documents and their sections with it.

import { fewOf, type SessionEvent } from "@statewalker/fragment.assistant/api";

/** The folder of a project such pages go to. */
export const ANSWERS = "answers";

/** What names the page: the question's first line, short. */
export const titleOf = (text: string) => {
  const line = text.trim().split("\n")[0]?.trim() ?? "";
  return line.length > 60 ? `${line.slice(0, 59)}…` : line;
};

/** The name of the page's file, in any script; `n`: the next one, where that name is taken. */
export function pageName(title: string, n = 1): string {
  const name = title
    .normalize()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return `${name || "answer"}${n > 1 ? `-${n}` : ""}.md`;
}

/** The resources a text names: as a tool is asked and answers, and in links. */
const namedIn = (text: string) => [
  ...[...text.matchAll(/["<](resource:\/\/[^"\\<>\n]+)/g)].map((m) => m[1] as string),
  ...[...text.matchAll(/\]\((resource:\/\/[^\s)]+)/g)].map((m) => m[1] as string),
];

/** The files that the agent knew of when it gave the answer `at` that place, since its session
 * began: those that its turns opened (`read`, on a turn's last event) and those they name. The root
 * of a storage stands for files of it that were too many to name. */
export function filesNamed(events: readonly SessionEvent[], at: number): string[] {
  const start = Math.max(
    0,
    events.slice(0, at + 1).findLastIndex((e) => e.anew),
  );
  const next = events.findIndex((e, i) => i > at && e.role === "user");
  const uris = events
    .slice(start, next < 0 ? undefined : next)
    .flatMap(({ role, text, read = [] }) => [...read, ...(role === "user" ? [] : namedIn(text))]);
  return [...new Set(uris.map((uri) => uri.replace(/#.*$/s, "")))];
}

/** The newest `most` events; the first of them tells the files known from those dropped. */
export function keptOf(events: SessionEvent[], most: number): SessionEvent[] {
  const [first, ...rest] = events.slice(-most);
  const cut = events.length - most;
  if (!first || cut <= 0 || first.anew) return events.slice(-most);
  const read = fewOf([...filesNamed(events.slice(0, cut), cut - 1), ...(first.read ?? [])]);
  return [read.length ? { ...first, read } : first, ...rest];
}

/** The page of the answer `at` that place of `events`, and its title; undefined when there is no
 * answer there. The front matter says that an agent wrote it: the page may be a source one day. */
export function pageOfAnswer(
  events: readonly SessionEvent[],
  at: number,
): { title: string; text: string } | undefined {
  const answer = events[at];
  if (answer?.role !== "agent" || !answer.text.trim()) return undefined;
  const question =
    events
      .slice(0, at)
      .reverse()
      .find((e) => e.role === "user")
      ?.text.trim() ?? "";
  const title = titleOf(question);
  // one that the title does not say whole
  const whole = question === title ? [] : [question.replace(/^/gm, "> ")];
  return {
    title,
    text: [
      `---\nwritten-by: agent\ndate: ${new Date(answer.at).toISOString().slice(0, 10)}\n---`,
      ...(title ? [`# ${title}`] : []),
      ...whole,
      `${answer.text.trim()}\n`,
    ].join("\n\n"),
  };
}
