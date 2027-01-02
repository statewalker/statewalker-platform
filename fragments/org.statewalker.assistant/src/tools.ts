// The tools a turn starts with. An application may have many commands exposed to agents, and each one
// given as a tool costs a part of every request and makes the choice harder. So where the application
// can search its commands (org.statewalker.search), the agent gets a few tools: to find commands, to
// have a helper choose them for a request (choose.ts), to run one, those that ask the user and see
// what they look at, and those the agent plugins ask for (`tools`). With few commands, with no
// search, or when the setting says so, it gets all of them.

import {
  type Command,
  type CommandScope,
  isCapability,
  RUN_TOOL,
  type ToolsChoice,
} from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { FindCommands } from "@statewalker/fragment.search/api";
import { AskConnection, AskUser, ChooseCommands, GetContext } from "./api.js";

/** With at most this many commands, the agent is given them all. */
export const FEW = 20;

/** The setting that says which tools a turn starts with. */
export const TOOLS = "tools";
/** The same for the tool list of an outside agent (an MCP client) that doesn't choose itself. */
export const OUTSIDE_TOOLS = "outside-tools";

/** The tool that runs a command by its id. */
export const RUN = RUN_TOOL;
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
export const GIVEN: readonly string[] = [...FINDING, AskUser.id, AskConnection.id, GetContext.id];

export interface TurnTools {
  /** Given as tools of their own. */
  given: Command[];
  /** Those to find, and to run with `RUN`: none when all are given. */
  others: Command[];
}

/** Which of `commands` a turn is given, as `choice` says; `asked` are the ids agent plugins ask for. */
export function turnTools(
  { workspace: { registry } }: Pick<CommandScope, "workspace">,
  commands: readonly Command[],
  choice: ToolsChoice,
  asked: readonly string[],
): TurnTools {
  const useful = commands.filter((c) => !FINDING.includes(c.id));
  if (choice === "all" || useful.length <= FEW || !registry.has(FindCommands.id))
    return { given: useful, others: [] };
  const isGiven = (c: Command) => GIVEN.includes(c.id) || asked.includes(c.id);
  return { given: commands.filter(isGiven), others: commands.filter((c) => !isGiven(c)) };
}

/** What the agent is told of the commands that are not its tools; `tool` names a command's tool,
 * and `helper` says whether it has `ChooseCommands`. */
export function toolsInstructions(
  others: readonly Command[],
  tool: (id: string) => string,
  helper = true,
): string | undefined {
  if (!others.length) return undefined;
  // each category with its subjects, the first words of its commands' tags: what to ask for by tag
  const found = new Map<string, { n: number; subjects: Set<string> }>();
  for (const c of others)
    for (const name of c.categories ?? ["Other"]) {
      const its = found.get(name) ?? { n: 0, subjects: new Set() };
      found.set(name, its);
      its.n++;
      // one capability names the subject; a broad word beside it repeats the category
      const tag = c.tags?.find(isCapability) ?? c.tags?.[0];
      if (tag) its.subjects.add(tag.split(".")[0] as string);
    }
  const categories = [...found]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, { n, subjects }]) =>
      subjects.size ? `${name} (${n}: ${[...subjects].sort().join(", ")})` : `${name} (${n})`,
    )
    .join("; ");
  return `Commands: this application has ${others.length} more commands than your tools show. First decide how to handle what the user says:
- Answer at once when you need nothing from the application.
- When you know what you are looking for, find it with ${tool(FindCommands.id)}: a few English words, a category or a tag. The categories, each with the tags of its commands: ${categories}. A tag holds those under it: git holds git.read.
${
  helper
    ? `- When the request is broad or takes several steps, call ${tool(ChooseCommands.id)} with the whole request: a helper reads what every command does and names those that fit.
`
    : ""
}Then run what you found with ${RUN}: its id, and arguments that follow its \`input\`. Use only ids you were given. If nothing fits after two searches, say so.`;
}

/** What `RUN` says of itself to an outside agent, which may be told nothing else. */
export const runDescription = (n: number, find: string) =>
  `Runs one of the ${n} commands of this application that are not tools of their own: files, documents, git, search, tables, notes and more. Find it first with ${find}, which gives its id, what it does and its arguments (\`input\`).`;
