// An answer of a chat kept as a page of a project: its question as the title, the answer as it was
// written, its links to the documents and their sections with it.

import type { SessionEvent } from "@statewalker/fragment.assistant/api";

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

/** The files that the turn of the answer `at` that place names: what its tools were asked and
 * answered, and its links. */
export function filesNamed(events: readonly SessionEvent[], at: number): string[] {
  const start = events.slice(0, at).findLastIndex((e) => e.role === "user");
  const texts = events
    .slice(start + 1, at + 1)
    .flatMap(({ text }) => [
      ...[...text.matchAll(/["<](resource:\/\/[^"\\<>\n]+)/g)].map((m) => m[1] as string),
      ...[...text.matchAll(/\]\((resource:\/\/[^\s)]+)/g)].map((m) => m[1] as string),
    ]);
  return [...new Set(texts.map((uri) => uri.replace(/#.*$/s, "")))];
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
