// The helper that chooses commands for a request (`ChooseCommands`): one request of the owner's model
// apart from the session, which reads what each command does and names those that fit. The session's
// agent keeps only the few chosen, not the whole list. It runs nothing, and what it names counts only
// when it is one of the commands it was given.

import type { Command } from "@statewalker/core.sdk";
import type { ModelStep } from "@statewalker/system.agents/api";

/** The most commands the helper is given to read, and the most it may choose. */
export const MAX_READ = 200;
export const MAX_CHOSEN = 8;

const SYSTEM = `You choose commands of an application for an assistant that will run them. You get the assistant's task and the list of commands, one a line: its id, what it does, and [its category; whether it reads, writes or administers].
Answer with the ids of the commands the task needs, in the order to run them, one a line, each followed by ": " and what it is for in a few words. Name at most ${MAX_CHOSEN}. Leave out those that are only loosely related. When a command needs something the task doesn't give, such as a file's address, name the command that finds it too. If no command fits, answer NONE. Write nothing else, and don't do the task.`;

const line = (c: Command) =>
  `${c.id}: ${c.title ?? c.id}. ${c.description ?? ""} [${[...(c.categories ?? []), c.access].join("; ")}]`;

/** The model's request: the task, and what each of `commands` does. */
export const chooseStep = (task: string, commands: readonly Command[]): ModelStep => ({
  messages: [
    { role: "system", text: SYSTEM },
    { role: "user", text: `Commands:\n${commands.map(line).join("\n")}\n\nTask:\n${task}` },
  ],
});

/** The commands the answer names, in its order, each once, with what it says of them. */
export function chosenOf<C extends Pick<Command, "id">>(
  answer: string,
  commands: readonly C[],
): { command: C; why?: string }[] {
  const known = new Map(commands.map((c) => [c.id, c]));
  const chosen = new Map<string, { command: C; why?: string }>();
  for (const row of answer.split("\n")) {
    // a list's mark or number, and quotes, are no part of the id
    const [, id = "", rest = ""] =
      /^\s*(?:[-*•]|\d+[.)])?\s*[`"*]*([\w.-]+\/[\w-]+)[`"*]*(.*)$/.exec(row) ?? [];
    const command = known.get(id);
    if (!command || chosen.has(id) || chosen.size >= MAX_CHOSEN) continue;
    const why = rest.replace(/^[\s:–—-]+/, "").trim();
    chosen.set(id, { command, ...(why ? { why } : {}) });
  }
  return [...chosen.values()];
}
