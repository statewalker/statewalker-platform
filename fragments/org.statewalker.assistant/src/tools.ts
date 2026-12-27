// The tools a turn starts with. An application may have many commands exposed to agents, and each one
// given as a tool costs a part of every request and makes the choice harder. So where the application
// can search its commands (org.statewalker.search), the agent gets a few tools: to find commands, to
// have a helper choose them for a request (choose.ts), to run one, those that ask the user and see
// what they look at, and those the agent plugins' instructions name. With few commands, with no
// search, or when the setting says so, it gets all of them.

import type { Command, CommandScope } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { FindCommands } from "@statewalker/fragment.search/api";
import { AskUser, ChooseCommands, GetContext } from "./api.js";

/** With at most this many commands, the agent is given them all. */
export const FEW = 20;

/** The setting that says which tools a turn starts with. */
export const TOOLS = "tools";
/** Its values: a few tools and those to find the others with, or every command. */
export type ToolsChoice = "find" | "all";

/** The tool that runs a command by its id. */
export const RUN = "run_command";
export const RUN_INPUT = s.strict({
  command: s.string({ description: "The command's id, as it was found (system.files/move)" }),
  args: s.optional(
    s.json<Record<string, unknown>>({
      type: "object",
      description: "Its arguments, as its `input` says",
    }),
  ),
});

/** What finds commands: of no use to an agent that has them all. */
const FINDING: readonly string[] = [FindCommands.id, ChooseCommands.id];
/** What an agent is always given: what finds the others, and what asks the user or sees their views. */
export const GIVEN: readonly string[] = [...FINDING, AskUser.id, GetContext.id];

export interface TurnTools {
  /** Given as tools of their own. */
  given: Command[];
  /** Those to find, and to run with `RUN`: none when all are given. */
  others: Command[];
}

/** Which of `commands` a turn is given, as `choice` and the plugins' `instructions` say. */
export function turnTools(
  { workspace: { registry } }: Pick<CommandScope, "workspace">,
  commands: readonly Command[],
  choice: ToolsChoice,
  instructions: string,
): TurnTools {
  const useful = commands.filter((c) => !FINDING.includes(c.id));
  if (choice === "all" || useful.length <= FEW || !registry.has(FindCommands.id))
    return { given: useful, others: [] };
  // whole ids: "x/search-all" doesn't name "x/search"
  const named = new Set(instructions.match(/[\w.-]+\/[\w-]+/g));
  const isGiven = (c: Command) => GIVEN.includes(c.id) || named.has(c.id);
  return { given: commands.filter(isGiven), others: commands.filter((c) => !isGiven(c)) };
}

/** What the agent is told of the commands that are not its tools; `tool` names a command's tool. */
export function toolsInstructions(
  others: readonly Command[],
  tool: (id: string) => string,
): string | undefined {
  if (!others.length) return undefined;
  const counts = new Map<string, number>();
  for (const c of others)
    for (const name of c.categories ?? ["Other"]) counts.set(name, (counts.get(name) ?? 0) + 1);
  const categories = [...counts]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, n]) => `${name} (${n})`)
    .join(", ");
  return `Commands: this application has ${others.length} more commands than your tools show. First decide how to handle what the user says:
- Answer at once when you need nothing from the application.
- When you know what you are looking for, find it with ${tool(FindCommands.id)}: a few English words, a category or a tag. The categories: ${categories}.
- When the request is broad or takes several steps, call ${tool(ChooseCommands.id)} with the whole request: a helper reads what every command does and names those that fit.
Then run what you found with ${RUN}: its id, and arguments that follow its \`input\`. Use only ids you were given. If nothing fits after two searches, say so.`;
}
