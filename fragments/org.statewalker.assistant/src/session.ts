// What a member's turn on statewalker-ai's harness gets from the runtime (system.agents'
// `AgentTurnHost`, statewalker/statewalker-root#941): the commands exposed to agents as its tools,
// run as the member's agent; the owner's policy (a setting per access level) as its gate, approvals
// asked of the member in band or in a dialog; the run hooks before its first tool call; and the
// agent plugins' instructions. The same policy is the runtime's `AgentGate` (`gate`): an MCP
// client's tool calls pass it, their approvals asked in band, as input requests, when the client
// answers that way (statewalker/statewalker-root#921).

import {
  type AdapterToken,
  type Command,
  CommandFailure,
  type CommandScope,
  commandToken,
  isUnderTag,
  jsonSchemaOf,
  toolName as mcpName,
  Settings as SettingsApi,
  type ToolsChoice,
  Views,
  validate,
} from "@statewalker/core.sdk";
import { agentOf } from "@statewalker/core.sdk/access";
import { s } from "@statewalker/core.sdk/schema";
import { FindCommands } from "@statewalker/fragment.search/api";
import type { AgentEvent, AgentTool, AgentTurnHost } from "@statewalker/system.agents/api";
import { DRAFT_MODE } from "@statewalker/system.agents/api";
import { EditFile, ListFiles, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  CallPreview,
  type CallPreviewApi,
  CallStop,
  type CallStopApi,
  Workbench,
} from "@statewalker/system.workbench/api";
import {
  AgentCommands,
  type AgentCommandsApi,
  type AgentRunHook,
  AgentRunHooks,
  type AllowedCallsApi,
  ASK_FIRST,
  AskConnection,
  AskUser,
  argsOf,
  type Decision,
  ID,
  linesOf,
  MAX_CALL,
  MAX_WAITING,
  OUTSIDE,
  ReadSkill,
  type RunChanges,
  type SessionEvent,
  TurnStreams,
  WAITS,
  WaitingCalls,
} from "./api.js";
import { draftFiles } from "./drafts.js";
import { ledger } from "./ledger.js";
import { type Outcomes, outcomes } from "./outcomes.js";
import { connections } from "./outside.js";
import { readsOf, watched } from "./reads.js";
import { RESTRICTED, restrictions } from "./restricted.js";
import { inSeries } from "./series.js";
import { shellCommands, shellInstructions } from "./shell.js";
import { pluginsOf, skillsInstructions } from "./skills.js";
import {
  OUTSIDE_TOOLS,
  RUN,
  RUN_INPUT,
  runDescription,
  TOOLS,
  toolsInstructions,
  turnTools,
} from "./tools.js";

/** An adapter acting as `scope`'s caller, as a command's `ctx.get` reaches it: the runtime's
 * `AgentGate` and a turn's host get a plain scope, not a `Ctx`. */
export function use<T>(scope: CommandScope, token: AdapterToken<T>): T {
  const value = scope.workspace.getFor(token, scope.caller);
  if (value === undefined) throw new Error(`No adapter "${token.id}" on ${scope.workspace.uri}`);
  return value;
}

/** The fragment's settings: the policy for each access level, and the tools. */
export type Settings = Record<`policy-${"read" | "write" | "admin"}`, Decision> & {
  /** Which tools a turn starts with (tools.ts). */
  [TOOLS]: ToolsChoice;
  /** The folders whose files must not get out (restricted.ts). */
  [RESTRICTED]: string;
  /** … and which an outside agent's list holds. */
  [OUTSIDE_TOOLS]: ToolsChoice;
};

/** The settings' defaults, as the fragment declares them (`settings` in src/index.ts). */
const DEFAULTS: Settings = {
  "policy-read": "allow",
  "policy-write": "ask",
  "policy-admin": "block",
  [TOOLS]: "find",
  [RESTRICTED]: "",
  [OUTSIDE_TOOLS]: "find",
};

/** A workspace, and whose turn it is when it is a member's. */
type Turn = Pick<CommandScope, "workspace"> & Partial<Pick<CommandScope, "runtime" | "caller">>;

export const isOutside = ({ tags }: Command) => !!tags?.some((tag) => isUnderTag(OUTSIDE, tag));

/** The commands exposed to agents: the session's tools. Those of the member's own (`Command.only`)
 * are in their turns alone. An agent held to chosen files (`RunTurn`'s `within`) gets none that
 * answers with outside text: it answers from those files. One that plans gets those that read. */
export function toolsOf({ workspace: { registry }, runtime, caller }: Turn) {
  const { user, agent = "" } = (caller && runtime?.principal({ caller })) || {};
  const { within, reads } = agentOf(agent);
  const held = within.length > 0;
  const outside = (c: Command) => isOutside(c) || c.id === AskConnection.id;
  return registry.commands(user).flatMap(({ id }) => {
    const c = registry.command(id);
    if (!c?.expose.includes("agent") || (held && outside(c))) return [];
    return reads && c.access !== "read" ? [] : [c];
  });
}

/** Whether the turn's agent is held to chosen files: it has nothing outside. */
const isHeld = ({ runtime, caller }: Turn): boolean =>
  !!caller && agentOf(runtime?.principal({ caller }).agent ?? "").within.length > 0;

/** Whether the turn's agent only reads (`RunTurn`'s `plan`): its token says so. */
const isPlanning = ({ runtime, caller }: Turn): boolean =>
  !!caller && !!agentOf(runtime?.principal({ caller }).agent ?? "").reads;
/** Why nothing is changed in such a turn, as its agent is told. */
const PLANNING =
  "This turn is a plan: nothing is changed in it. Say in your plan what is to be done instead.";
/** What the agent of such a turn is asked for. */
const PLAN = `The user chose "Plan": they want to read what you would do before anything is done. You can read files and run the commands that read; whatever would change something is refused.
Look at what is there first. Then answer with the plan alone: what will be there when it is done, the steps in order, each with the files it changes and how, and how to check that it works. Say what you are not sure of, and ask with the command that asks the user when the answer changes the plan. Write it so that somebody who has not read this conversation can carry it out: the user may edit it, and it is then sent to you as a message, with the right to change things.`;

/** Waits for the commands that fragments add while the runtime runs. A fragment that fails to add its
 * own leaves the turn the others. */
async function commandsReady({ workspace }: Turn): Promise<void> {
  await Promise.all(
    workspace.registry.match(workspace, AgentCommands.id).map((p) =>
      (p.create(workspace) as AgentCommandsApi).ready().catch((e) => {
        console.error(`${p.source}: its commands were not added:`, e);
      }),
    ),
  );
}

/** What the fragment that added the command `id` says of it (`AgentCommandsApi.choiceOf`). */
export const choiceWith = ({ workspace }: Pick<CommandScope, "workspace">, id: string) =>
  workspace.registry
    .match(workspace, AgentCommands.id)
    .map((p) => (p.create(workspace) as AgentCommandsApi).choiceOf?.(id))
    .find((choice) => choice !== undefined);

const STRICTNESS: Decision[] = ["allow", "review", "ask", "block"];
const asDecision = (v: unknown): Decision | undefined => STRICTNESS.find((d) => d === v);

/** A command's own policy setting: `<fragment>:<command>`, a setting's key having one "/". */
export const commandSetting = (id: string) => `policy-command-${id.replaceAll("/", ":")}`;

/** The policy for a call: what is chosen for its command (`id`), else where the command was added
 * (`choiceWith`), else for its level, and at least Ask
 * for a command that asks first (`ASK_FIRST`). The owner's
 * (their profile), else the default; the runtime's own setting may only make it stricter, since
 * an editor of the runtime writes it (gate of #302). A read is not kept for review: its answer is all
 * there is to it, so it asks. */
export async function decide(scope: CommandScope, level: string, id?: string): Promise<Decision> {
  if (level !== "read" && isPlanning(scope)) return "block";
  return chosenPolicy(scope, level, id);
}
/** The same, whether the turn plans or not. */
async function chosenPolicy(scope: CommandScope, level: string, id?: string): Promise<Decision> {
  const settings = use(scope, SettingsApi);
  const key = `policy-${level}` as Exclude<
    keyof Settings,
    typeof TOOLS | typeof OUTSIDE_TOOLS | typeof RESTRICTED
  >;
  const byLevel = await settings.inspect(`${ID}/${key}`);
  const byCommand = id ? await settings.inspect(`${ID}/${commandSetting(id)}`) : undefined;
  const chosen = asDecision(byCommand?.user);
  const added = id ? asDecision(choiceWith(scope, id)) : undefined;
  const own = chosen ?? added ?? asDecision(byLevel.user) ?? DEFAULTS[key] ?? "ask";
  const runtime = asDecision(byCommand?.workspace) ?? asDecision(byLevel.workspace);
  const asks = id && scope.workspace.registry.command(id)?.tags?.includes(ASK_FIRST);
  const decided = [own, runtime, asks && !chosen ? ("ask" as const) : undefined]
    .filter((d): d is Decision => !!d)
    .reduce((a, b) => (STRICTNESS.indexOf(b) > STRICTNESS.indexOf(a) ? b : a));
  return decided === "review" && level === "read" ? "ask" : decided;
}

/** Who answers an approval: the user whose turn it is (none for the runtime's own). */
export const turnsUser = (scope: CommandScope) =>
  scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;

/** What stands between an approval's question and the changes it is about, in its text. */
const CHANGES = "\n\nThe changes:\n";

/** What tells the changes a call of the command `id` would make. */
export const previewOf = ({ workspace: ws }: CommandScope, id: string) =>
  ws.registry
    .match(ws, CallPreview.id)
    .map((p) => p.create(ws) as CallPreviewApi)
    .find((p) => p.command === id);

/** This fragment's texts in the interface language: a gate's scope and a turn's have no `t`. */
export const textsOf = (scope: CommandScope) => use(scope, L10n).translator(ID);

/** What a command is called, to a person: in the texts of the fragment that has it, the title of its
 * entry in a menu where it has no other. */
async function titleOf(scope: Pick<CommandScope, "workspace">, id: string): Promise<string> {
  const { registry } = scope.workspace;
  const c = registry.command(id);
  if (!c?.title) return id;
  if (!registry.has(L10n.id)) return c.title;
  const t = await scope.workspace.require(L10n).translator(c.source);
  const local = id.startsWith(`${c.source}/`) ? id.slice(c.source.length + 1) : id;
  return t(`commands.${local}.title`, c.title);
}

/** The question of whether a call may run: the command by its title and its id, and the changes it
 * would make where it has a `CallPreview`, else its arguments. Throws when the preview says that the
 * call would fail. */
async function question(scope: CommandScope, id: string, args: unknown): Promise<string> {
  const changes = await previewOf(scope, id)?.changes(args as Record<string, unknown>, {
    caller: scope.caller,
  });
  const t = await textsOf(scope);
  const asks = t("approve.message", 'An agent asks to run "{command}" ({id}).', {
    command: await titleOf(scope, id),
    id,
  });
  if (changes) return `${asks}${CHANGES}${changes}`;
  const values = linesOf(args);
  return values ? `${asks}\n\n${values}` : asks;
}
/** Told when what a call changes is no longer what its approval showed. */
const changedSince = (id: string) =>
  `Nothing was run: what ${id} would change is no longer what the user was asked about. Read again what is there now, and call it again.`;

/** The questions that calls on the harness wait on, by the call: what the user allowed is what
 * may run. The oldest are forgotten, and asked again. */
const waiting = new WeakMap<object, Map<string, string>>();
const MOST_WAITING = 1000;
function waitingOf({ workspace }: CommandScope): Map<string, string> {
  const known = waiting.get(workspace) ?? new Map<string, string>();
  waiting.set(workspace, known);
  return known;
}

/** The calls that go outside after a restricted read, and whose person is asked: what they allow may
 * run. In memory alone, so that it is asked again once the runtime slept. */
const askedOut = new WeakMap<object, Set<string>>();
function outAsked({ workspace }: CommandScope): Set<string> {
  const known = askedOut.get(workspace) ?? new Set<string>();
  askedOut.set(workspace, known);
  if (known.size > MOST_WAITING) known.clear();
  return known;
}

/** The calls let through and not run yet (`AllowedCalls`): until when each may run. */
const allowed = new WeakMap<object, Map<string, number>>();
const ALLOWED_FOR = 60_000;
const allowedKey = (user: string, id: string, args: unknown) => JSON.stringify([user, id, args]);

/** Lets a call of an `ASK_FIRST` command run, right after the policy passed it. */
export function allow(scope: CommandScope, id: string, args: unknown) {
  if (!scope.workspace.registry.command(id)?.tags?.includes(ASK_FIRST)) return;
  const now = Date.now();
  const calls = allowed.get(scope.workspace) ?? new Map<string, number>();
  allowed.set(scope.workspace, calls);
  for (const [key, until] of calls) if (until < now) calls.delete(key);
  calls.set(allowedKey(turnsUser(scope) ?? "", id, args), now + ALLOWED_FOR);
}

export const allowedCalls = (workspace: object): AllowedCallsApi => ({
  take(command, args, user) {
    const calls = allowed.get(workspace);
    const key = allowedKey(user, command, args);
    const until = calls?.get(key);
    calls?.delete(key);
    return until !== undefined && until >= Date.now();
  },
});

/** The question as a dialog shows it. */
const shown = (question: string) => {
  const at = question.indexOf(CHANGES);
  return at < 0
    ? { message: question }
    : { message: question.slice(0, at), changes: question.slice(at + CHANGES.length) };
};

/** Asks the user: in band when the call's caller answers that way (an MCP client's input
 * request), else in a dialog; Deny, a dismissal or no page to ask all deny. */
async function approve(scope: CommandScope, id: string, args: unknown): Promise<boolean> {
  const t = await textsOf(scope);
  const title = t("approve.title", 'Allow "{command}"?', {
    command: await titleOf(scope, id),
  });
  const message = await question(scope, id, args);
  // outside the try: a question not answered yet stops the call, and the stop must reach the runtime
  if (scope.ask) return (await scope.ask({ title, message })).accepted;
  try {
    const by = turnsUser(scope);
    const answer = await use(scope, Workbench).ask({
      // the call runs as the turn's user: only they answer, not whoever else is connected
      ...(by ? { answeredBy: by } : {}),
      interrupts: true,
      title,
      ...shown(message),
      choices: [
        { id: "allow", label: t("approve.allow", "Allow"), variant: "primary" },
        { id: "deny", label: t("approve.deny", "Deny") },
      ],
    });
    if (answer.choice !== "allow") return false;
  } catch {
    return false;
  }
  // the dialog may have stood open while someone else changed what it is about
  if ((await question(scope, id, args)) !== message) throw new Error(changedSince(id));
  return true;
}

/** May anyone answer an approval of this call now: its client, in band, or a page of the turn's
 * user that is open. */
const reachable = (scope: CommandScope) =>
  !!scope.ask || scope.workspace.require(Views).connections(turnsUser(scope)) > 0;

/** The policy as the runtime's `AgentGate`: a blocked level, an approval nobody is there to give,
 * or one asked and denied, refuses the call. The reason and its code reach the agent, so that it
 * tells a person who said no from one who was never asked. */
export async function gate(
  scope: CommandScope,
  command: { id: string; access: string },
  args: unknown,
  client?: string,
): Promise<undefined | (() => void)> {
  const { id } = command;
  const refuse = (code: string, message: string) => new CommandFailure(id, { code, message });
  const decision = await decide(scope, command.access, id);
  if (decision === "block")
    throw refuse(
      "blocked",
      isPlanning(scope)
        ? PLANNING
        : `${id} is blocked by the policy in the assistant's settings. Nothing ran.`,
    );
  // an outside agent has no conversation here that could show a list: Review asks, as Ask does
  if (decision !== "allow") {
    if (!reachable(scope))
      throw refuse(
        "nobody-to-ask",
        `${id} needs a person's approval, and nobody could be asked: no page of the application is open, and this client takes no questions. Nothing ran. Ask the person to open the application and call it again, or to allow this command in the assistant's settings.`,
      );
    if (!(await approve(scope, id, args)))
      throw refuse("denied", `The person denied ${id}. Nothing ran.`);
  }
  // what it writes from now on can be taken back in one step
  const done = command.access === "read" ? undefined : await inSeries(scope, client);
  allow(scope, id, args);
  return done;
}

/** The `AgentRunHooks` of the runtime's fragments, in order, with the fragment of each. */
const runHooks = ({ workspace: ws }: CommandScope) =>
  ws.registry
    .match(ws, AgentRunHooks.id)
    .map((p) => ({ by: p.source, hook: p.create(ws) as AgentRunHook }));

/** The hook of the fragment `by`, which kept what a turn changed. */
export const hookOf = (scope: CommandScope, by: string): AgentRunHook | undefined =>
  runHooks(scope).find((h) => h.by === by && h.hook.undo)?.hook;

export type Told = () => Promise<RunChanges | undefined>;
/** Runs every hook before a run's first tool call: what tells, once it ended, what it changed. */
export async function beforeRun(
  scope: CommandScope,
  text: string,
  outside?: { title: string; agent?: string },
): Promise<Told[]> {
  const user = turnsUser(scope);
  const { caller } = scope;
  const told: Told[] = [];
  for (const { by, hook } of runHooks(scope)) {
    const after = await hook.before({
      text,
      ...(user ? { user } : {}),
      ...(caller ? { caller } : {}),
      ...(outside ? { outside } : {}),
    });
    if (after)
      told.push(async () => {
        const changes = await after();
        return changes && { by, ...changes };
      });
  }
  return told;
}

/** What was changed since `beforeRun`, by the first hook that knows it. */
export async function changesOf(told: readonly Told[]): Promise<RunChanges | undefined> {
  for (const tell of told) {
    // the work is done, whatever can be told of it
    const changes = await tell().catch((e: unknown) => {
      console.error("What the turn changed is not known:", e);
      return undefined;
    });
    if (changes) return changes;
  }
  return undefined;
}

/** Tells the hooks of a run that failed that it is over. */
export async function overOf(told: readonly Told[]): Promise<void> {
  for (const tell of told) await tell().catch(() => {});
}

/** The turn's progress, to the listeners of `stream` (`TurnStreams`) of the turn's own member;
 * nothing without one (another member's key included). */
export async function progressOf(scope: CommandScope, stream?: string) {
  const ws = scope.workspace;
  if (!stream || !ws.registry.has(TurnStreams.id)) return undefined;
  const streams = use(scope, TurnStreams);
  const user = turnsUser(scope) ?? "";
  if (!streams.has(stream, user)) return undefined;
  const named = await withCommands(scope);
  return (events: AgentEvent[]) => streams.publish(stream, user, named(events));
}

export { DEFAULTS };

/** A command's name as a tool of the harness: letters, digits, `_` and `-` (providers refuse
 * others), at most 64 characters. */
export function toolName(id: string): string {
  const name = id.replace(/[^A-Za-z0-9_-]+/g, "_");
  if (name.length <= 64) return name;
  let h = 0;
  for (const c of id) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  return `${name.slice(0, 55)}_${(h >>> 0).toString(36)}`;
}

/** What a call of `RUN` asks for: the command, as its id or its tool's name, and its arguments. */
const asked = (commands: ReadonlyMap<string, Command>, call: unknown) => {
  const { command, args } = (call ?? {}) as { command?: unknown; args?: unknown };
  const c = typeof command === "string" ? commands.get(toolName(command)) : undefined;
  return { c, id: String(command), args: (args ?? {}) as Record<string, unknown> };
};

const noCommand = (id: string) =>
  `There is no command ${id} for agents here. Find the commands first, and use an id you were given.`;

/** A turn's events, each tool's call with the command it runs: a call of `RUN` as a call of that
 * command. */
export async function withCommands(scope: Turn) {
  const commands = new Map(toolsOf(scope).map((c) => [toolName(c.id), c]));
  const titles = new Map(
    await Promise.all(
      [...commands.values()].map(async (c) => [c.id, await titleOf(scope, c.id)] as const),
    ),
  );
  return (events: readonly AgentEvent[]): SessionEvent[] =>
    events.map((given) => {
      const run = given.tool?.name === RUN ? asked(commands, argsOf(given)) : undefined;
      const event = run?.c
        ? {
            ...given,
            text: `${toolName(run.c.id)} ${JSON.stringify(run.args)}`,
            tool: { ...given.tool, name: toolName(run.c.id) },
          }
        : given;
      const c = event.tool?.name === undefined ? undefined : commands.get(event.tool.name);
      if (!c) return event;
      return {
        ...event,
        tool: { ...event.tool, command: c.id, ...(c.title ? { title: titles.get(c.id) } : {}) },
      };
    });
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false };
/** The harness's shell tool. */
const SHELL = "bash";
/** The file tools that only read: the read policy decides them, the write policy the others. */
const FILE_READS = new Set(["read", "ls", "list", "glob", "grep", "find", "stat"]);

/** What members allowed for the rest of a conversation, by member, conversation and command (or file
 * tool): in memory alone, so that it is asked again once the runtime slept. */
const inConversation = new WeakMap<object, Set<string>>();
function allowedOf({ workspace }: CommandScope): Set<string> {
  const known = inConversation.get(workspace) ?? new Set<string>();
  inConversation.set(workspace, known);
  return known;
}

/** Asks the turn's member in band or in a dialog: undefined when there is no page to ask (the
 * approval then waits, and `AnswerApproval` takes it later). `own`: the message is a `question`,
 * whose changes are shown apart. `forAll`: what is allowed for the rest
 * of the conversation when they choose so; it is offered only then. */
async function ask(
  scope: CommandScope,
  title: string,
  message: string,
  { own, forAll }: { own?: boolean; forAll?: string } = {},
) {
  if (scope.ask) return (await scope.ask({ title, message })).accepted;
  const by = turnsUser(scope);
  const t = await textsOf(scope);
  let answer: { choice?: string };
  try {
    answer = await use(scope, Workbench).ask({
      ...(by ? { answeredBy: by } : {}),
      interrupts: true,
      title,
      ...(own ? shown(message) : { message }),
      choices: [
        { id: "allow", label: t("approve.allow", "Allow"), variant: "primary" },
        ...(forAll
          ? [
              {
                id: "conversation",
                label: t("approve.conversation", "Allow in this conversation"),
              },
            ]
          : []),
        { id: "deny", label: t("approve.deny", "Deny") },
      ],
    });
  } catch {
    return undefined;
  }
  if (forAll && answer.choice === "conversation") allowedOf(scope).add(forAll);
  return answer.choice === "allow" || answer.choice === "conversation";
}

/** The agent plugins' instructions for a turn of `thread`, or for an agent with no conversation
 * here. */
async function pluginInstructions(scope: CommandScope, thread?: string): Promise<string[]> {
  const { caller } = scope;
  const turn = {
    user: caller ? (scope.runtime.principal().user ?? "") : "",
    ...(caller ? { caller } : {}),
    ...(thread === undefined ? {} : { thread }),
  };
  const all = await Promise.all(
    pluginsOf(scope).map(async ({ name, instructions }) => {
      const own = typeof instructions === "function" ? await instructions(turn) : instructions;
      return own ? [`${name}: ${own}`] : [];
    }),
  );
  return all.flat();
}

/** What an agent from outside must know that no tool's description says. */
const OUTSIDE_AGENT = `These tools are the commands of the application a person works in, on that person's own files. Texts here name a command by its id; its tool has the same name with "_" for "." and "__" for "/": org.example.notes/add is org_example_notes__add.
Files are at resource://<storage>/<path>. List a folder to learn the storages and what is in them. A project is a folder with a manifest; commands take its name or its folder's address.
A command that changes something may ask the person first: you get their question to pass on. An answer with the code nobody-to-ask means that nobody was asked and nothing ran; denied means that the person said no: don't call it again for the same thing.
A command that opens a view, or an error "unavailable: no page", needs a page of the application open in the person's browser.`;

/** The everyday work with files: the assistant has file tools of its own, an outside agent these. */
const FILES = [ListFiles.id, ReadFile.id, WriteFile.id, EditFile.id];

/** The tools of an outside agent's list (an MCP client), and the commands it finds. */
async function outsideTools(
  scope: CommandScope,
  commands: readonly Command[],
  choice?: ToolsChoice,
) {
  const set = await use(scope, SettingsApi).get(`${ID}/${OUTSIDE_TOOLS}`);
  const chosen = choice ?? (set === "all" ? "all" : "find");
  return turnTools(scope, commands, chosen, [
    ReadSkill.id,
    ...FILES,
    ...pluginsOf(scope).flatMap((p) => p.tools ?? []),
  ]);
}

/** The same as the runtime asks for it (`AgentGate`). */
export async function toolList(
  scope: CommandScope,
  commands: readonly Command[],
  choice?: ToolsChoice,
) {
  const { given, others } = await outsideTools(scope, commands, choice);
  if (!others.length) return undefined;
  return {
    given: given.map(({ id }) => id),
    run: runDescription(others.length, mcpName(FindCommands.id)),
  };
}

/** What an outside agent (an MCP client) is told before its first call: how addresses, projects and
 * approvals work here, then the agent plugins' instructions. */
export async function instructions(scope: CommandScope, choice?: ToolsChoice): Promise<string> {
  const { registry } = scope.workspace;
  const all = registry.commands(turnsUser(scope)).flatMap(({ id }) => {
    const c = registry.command(id);
    return c?.expose.includes("mcp") ? [c] : [];
  });
  const { others } = await outsideTools(scope, all, choice);
  const finding = toolsInstructions(others, mcpName, false);
  const [skills, plugins] = await Promise.all([
    skillsInstructions(scope),
    pluginInstructions(scope),
  ]);
  return [
    OUTSIDE_AGENT,
    ...(finding ? [finding] : []),
    ...(skills ? [skills] : []),
    ...plugins,
  ].join("\n\n");
}

/** What an agent is told of its files under Review. */
const DRAFTED = `Your file tools and the shell write to a draft of this conversation: you read your own changes back, and the person's files stay as they are until they accept them. The application's commands do not see the draft: they work on the files as they are. Go on with your work, and say in your answer which files wait for the person's review.`;

/** The same, where the turn is a plan. */
const DRAFT_READ = `What you changed before with your file tools and the shell waits in a draft of this conversation until the person accepts it: you read it with these tools as if it were done. The application's commands do not see the draft. Do not plan again what is there already.`;

/** The calls that run now for the agents of a workspace's members, to end them with their turn. */
interface RunningCall {
  user: string;
  /** Not known where the turn goes on from an approval answered alone. */
  thread: string | undefined | null;
  command: string;
  args: Record<string, unknown>;
}
const running = new WeakMap<object, Set<RunningCall>>();
/** The turns being stopped now. */
const stopping = new WeakMap<object, Set<Pick<RunningCall, "user" | "thread">>>();
/** Has `stop` stop the turn of `user` in `thread`, and ends its calls, where their fragment can
 * (`CallStop`): the harness ends the turn alone, and a call goes on. Until it has, the turn's next
 * calls are refused. */
export async function stopTurn<T>(
  { workspace: ws }: CommandScope,
  { user, thread }: { user: string; thread?: string },
  stop: () => Promise<T>,
): Promise<T> {
  const turns = stopping.get(ws) ?? new Set();
  stopping.set(ws, turns);
  const turn = { user, thread };
  turns.add(turn);
  const stops = ws.registry.match(ws, CallStop.id).map((p) => p.create(ws) as CallStopApi);
  for (const call of running.get(ws) ?? [])
    if (call.user === user && (call.thread === null || call.thread === thread))
      for (const s of stops) if (s.command === call.command) s.stop(call.args, { user });
  try {
    return await stop();
  } finally {
    turns.delete(turn);
  }
}

/** What a member's turn on the harness gets from the runtime (statewalker/statewalker-root#941):
 * the commands exposed to agents as its tools, run as the member's agent; the policy as its gate
 * (a command by its level; a file tool only when reads are allowed, and one that may change files
 * not when writes are blocked, the harness asking about changes unless writes are allowed); the run hooks before its
 * first tool call; the agent plugins' instructions; and its approvals asked of the member. `answering`:
 * the turn goes on from an approval answered alone, in the conversation "" (the member's own) or the
 * one named, if it is known; `approved` is the question that was answered with yes, whose call runs. */
export function turnHost(
  scope: CommandScope,
  text: string,
  named?: string,
  { answering = false, approved }: { answering?: boolean; approved?: string } = {},
): AgentTurnHost & {
  /** The harness mode of the turn: file changes run without asking when the policy allows writes,
   * and go to the draft under Review; else they wait on the member's approval. */
  modeNow(): Promise<string>;
  /** The turn's events once it ended, the last with the files it changed. */
  ended(events: SessionEvent[]): Promise<SessionEvent[]>;
  /** The turn failed: the hooks are told that it is over. */
  failed(): Promise<void>;
} {
  const thread = named || undefined;
  /** The conversation by its name, "" the member's own; undefined: not known. */
  const conversation = answering ? named : (thread ?? "");
  /** The policy for a call of this turn. What waits for review is told in its conversation: a turn that
   * goes on from an approval alone does not say which one it is in, so it asks. */
  const policy = async (level: string, id?: string): Promise<Decision> => {
    const decision = await decide(scope, level, id);
    return answering && decision === "review" ? "ask" : decision;
  };
  /** What the turn's file changes do: decided once, for its mode and its files must agree. */
  let writes: Promise<Decision> | undefined;
  const writesAre = () => (writes ??= policy("write"));
  /** Whether the agent's files are its draft over the person's. A plan reads the draft that its
   * conversation has, and adds nothing to it: its token writes no file. */
  let drafts: Promise<boolean> | undefined;
  const isDrafting = () =>
    (drafts ??= (async () =>
      (isPlanning(scope) ? await chosenPolicy(scope, "write") : await writesAre()) === "review")());
  /** What the hooks made ready, once for the turn: the harness asks again after each approval. */
  let told: Promise<Told[]> | undefined;
  /** The files its agent opens. */
  const reads = readsOf(scope.workspace, turnsUser(scope) ?? "", thread);
  /** What became of the calls the member reviewed since the last turn: read once a turn, and
   * forgotten when it ended with the agent told. */
  let decided: Promise<Outcomes> | undefined;
  const commands = () => new Map(toolsOf(scope).map((c) => [toolName(c.id), c]));
  const plugins = () => pluginInstructions(scope, thread);
  let known: Promise<string | undefined> | undefined;
  /** What the agent is told of its skills, the same for the whole turn. */
  const skills = () => {
    known ??= skillsInstructions(scope);
    return known;
  };
  const offered = async () => {
    await commandsReady(scope);
    const choice = await use(scope, SettingsApi).get(`${ID}/${TOOLS}`);
    const open = await outside.any();
    const all = [...commands().values()].filter((c) => open || c.id !== AskConnection.id);
    return turnTools(scope, all, choice === "all" ? "all" : "find", [
      ...((await skills()) ? [ReadSkill.id] : []),
      ...pluginsOf(scope).flatMap((p) => p.tools ?? []),
    ]);
  };
  const wrong = (c: Command, args: unknown) => {
    const errors = c.input ? validate(c.input, args) : [];
    return errors.length
      ? `Invalid arguments: ${errors.map((e) => `${e.at}: ${e.message}`).join("; ")}`
      : undefined;
  };
  /** A call of the member's, whichever turn goes on with it. */
  const callKey = (id: string, args: unknown) => JSON.stringify([turnsUser(scope), id, args]);
  /** The commands asked about in this turn, by the question: `RUN` names none in its approval. */
  const askedOf = new Map<string, Command>();
  const outside = connections(scope, answering ? undefined : (thread ?? ""));
  const { acting } = outside;
  const kept = ledger(scope, turnsUser(scope) ?? "", conversation);
  const restricted = restrictions(scope, turnsUser(scope) ?? "", conversation);
  /** What its person is asked about a call; `mark`: the restricted data its conversation read. */
  const reasonOf = async (c: Command, args: unknown, mark: string | undefined) => {
    const asks = await question(await acting(), c.id, args);
    if (!mark) return asks;
    const t = await textsOf(scope);
    const first = t(
      "restricted.asks",
      "This conversation has read restricted data ({by}), and this call may send something outside.",
      { by: mark },
    );
    return `${first}\n\n${asks}`;
  };
  /** Whether this is the call that the turn goes on from: one call, as its question showed it. */
  let yes = approved;
  const wasApproved = async (c: Command, args: unknown, mark: string) => {
    if (yes === undefined || yes !== (await reasonOf(c, args, mark))) return false;
    yes = undefined;
    return true;
  };
  const stops = async (c: Command) => restricted.stops(c, await outside.of(c));
  /** The policy for a call here: one that sends something out asks once restricted data was read. */
  const decides = async (c: Command): Promise<Decision> => {
    const decision = await policy(c.access ?? "write", c.id);
    return decision === "allow" && (await stops(c)) ? "ask" : decision;
  };
  const outKey = (c: Command, args: unknown) =>
    JSON.stringify([turnsUser(scope), thread, callKey(c.id, args)]);
  /** Keeps a call for the member's review: nothing runs, and the agent goes on. */
  const review = async (c: Command, args: Record<string, unknown>) => {
    const refused = (output: string) => ({ output, isError: true });
    const as = await acting();
    // throws when the call would fail
    const changes = await previewOf(scope, c.id)?.changes(args, { caller: as.caller });
    const text = JSON.stringify(args);
    if (text.length > MAX_CALL || (changes?.length ?? 0) > MAX_CALL)
      return refused(`${c.id} was not run: the call is too large to wait for review. Split it.`);
    const { agent = "" } = (as.caller && scope.runtime.principal({ caller: as.caller })) || {};
    const kept = await use(scope, WaitingCalls).keep(turnsUser(scope) ?? "", {
      thread: thread ?? "",
      command: c.id,
      args: text,
      within: agentOf(agent).within.map((files) => [...files]),
      ...(changes ? { changes } : {}),
      at: Date.now(),
    });
    if (!kept)
      return refused(
        `${c.id} was not run: ${MAX_WAITING} changes wait for the person's review already. Stop, and ask them to review those first.`,
      );
    return {
      output: `${WAITS} ${c.id} has not run and nothing changed yet. The person accepts or discards it later, and you are told then. Go on without its result, do not call it again for the same thing, and say in your answer that it waits for their review.`,
    };
  };
  const run = async (c: Command, args: Record<string, unknown>) => {
    const invalid = wrong(c, args);
    if (invalid) return { output: invalid, isError: true };
    try {
      if (c.id === AskConnection.id) return await outside.ask(args);
      const closed = await outside.closed(c);
      if (closed) return { output: closed, isError: true };
      const unnamed = await restricted.unnamed(c, args);
      if (unnamed) return { output: unnamed, isError: true };
      const from = await outside.of(c);
      await restricted.names(c, args);
      if ((await decides(c)) === "review") return await review(c, args);
      // the mark may have come after the call was let through: only one that was asked about runs
      const wasAsked = outAsked(scope).delete(outKey(c, args));
      const mark = wasAsked ? undefined : await restricted.stops(c, from);
      if (mark && !(await wasApproved(c, args, mark)))
        return {
          output: `${c.id} was not run: this conversation has read restricted data (${mark}), and what goes outside asks the person first. Call it again, and they are asked.`,
          isError: true,
        };
      // a call that waited on the user runs only as it was shown
      if (previewOf(scope, c.id) && (await decides(c)) === "ask") {
        const asked = waitingOf(scope);
        const shown = asked.get(callKey(c.id, args));
        asked.delete(callKey(c.id, args));
        if (shown !== (await reasonOf(c, args, await restricted.stops(c, from))))
          return { output: changedSince(c.id), isError: true };
      }
      allow(scope, c.id, args);
      const calls = running.get(scope.workspace) ?? new Set<RunningCall>();
      running.set(scope.workspace, calls);
      const its = conversation === undefined ? null : thread;
      const now = { user: turnsUser(scope) ?? "", thread: its, command: c.id, args };
      for (const turn of stopping.get(scope.workspace) ?? [])
        if (turn.user === now.user && (its === null || turn.thread === its))
          return { output: `${c.id} was not run: the person stopped this turn.`, isError: true };
      calls.add(now);
      const as = await acting();
      // what is outside reaches no files, and an agent held to files has nothing outside
      const result = await (isOutside(c) ? as : await restricted.hold(as)).runtime
        .run(
          commandToken(c.id, { title: "Command", input: s.json<object>({ type: "object" }) }),
          args,
        )
        .finally(() => calls.delete(now));
      await restricted.answered(from);
      kept.call(c, args, result, from);
      return { output: JSON.stringify(result ?? null) };
    } catch (e) {
      return { output: String((e as Error).message ?? e), isError: true };
    }
  };
  /** The tool that runs the commands to find. */
  const runner: AgentTool = {
    name: RUN,
    description: "Runs a command of this application that you found, by its id",
    parameters: jsonSchemaOf(RUN_INPUT, "input") as Record<string, unknown>,
    parallel: false,
    async run(call) {
      const { c, id, args } = asked(commands(), call);
      return c ? run(c, args) : { output: noCommand(id), isError: true };
    },
  };
  /** What a script may run: nothing that waits on the user, nor what answers with outside text,
   * whose mark a pipe would drop. */
  const scripted = () => toolsOf(scope).filter((c) => c.id !== AskUser.id && !isOutside(c));
  return {
    async commands() {
      await commandsReady(scope);
      return shellCommands({
        commands: scripted(),
        async refused(command) {
          const { id } = command;
          const decision = await decides(command);
          if (decision === "block") return `${id} is blocked by your policy.`;
          if (decision === "review")
            return `${id} waits for the user's review before it runs, and a line of the shell cannot go on without it: call it as a tool.`;
          if (decision === "ask")
            return `the user is asked before ${id} runs, and a line of the shell cannot wait for the answer: call it as a tool.`;
          return undefined;
        },
        run,
        mounts: () => scope.workspace.mounts(),
      });
    },
    async tools() {
      const { given, others } = await offered();
      const tools = given.map(
        (c): AgentTool => ({
          name: toolName(c.id),
          description: `${c.title ?? c.id}${c.description ? `. ${c.description}` : ""} (the command ${c.id}, a ${c.access ?? "write"})`,
          parameters: (c.input as Record<string, unknown> | undefined) ?? EMPTY,
          parallel: c.access === "read",
          run: (args) => run(c, args),
        }),
      );
      return others.length ? [...tools, runner] : tools;
    },
    async gate(call) {
      if (call.kind === "host") {
        await commandsReady(scope);
        // a call of `RUN` is decided as a call of the command it runs, and nobody is asked to allow
        // one that would fail on its arguments
        const inner = call.tool === RUN ? asked(commands(), call.args) : undefined;
        const c = inner ? inner.c : commands().get(call.tool);
        if (!c)
          return {
            decision: "deny",
            reason: isPlanning(scope)
              ? PLANNING
              : inner
                ? noCommand(inner.id)
                : `${call.tool} is no longer a tool here.`,
          };
        const args = inner ? inner.args : call.args;
        const invalid = inner && wrong(c, args);
        if (invalid) return { decision: "deny", reason: invalid };
        const decision = await decides(c);
        outAsked(scope).delete(outKey(c, args));
        if (decision === "block")
          return { decision: "deny", reason: `${c.id} is blocked by your policy.` };
        // nobody is asked to allow one that would not run
        const closed = (await outside.closed(c)) ?? (await restricted.unnamed(c, args));
        if (closed) return { decision: "deny", reason: closed };
        // `run` keeps it for review
        if (decision === "ask")
          try {
            const mark = await stops(c);
            const reason = await reasonOf(c, args, mark);
            if (mark) outAsked(scope).add(outKey(c, args));
            if (previewOf(scope, c.id)) {
              const asked = waitingOf(scope);
              asked.delete(callKey(c.id, args));
              asked.set(callKey(c.id, args), reason);
              const [oldest] = asked.keys();
              if (asked.size > MOST_WAITING && oldest !== undefined) asked.delete(oldest);
            }
            askedOf.set(reason, c);
            return { decision: "ask", reason };
          } catch (e) {
            // nobody is asked to allow what would fail
            return { decision: "deny", reason: String((e as Error)?.message ?? e) };
          }
        return { decision: "allow" };
      }
      if (call.kind === "files") {
        // a file tool cannot wait on the member's approval: reads run only when the policy
        // allows them (Ask refuses them); a change the policy does not block waits on the
        // harness's own approvals (unless writes are allowed: the mode). The shell and any other
        // tool may read and write: both decide.
        const reads = await policy("read");
        if (reads !== "allow")
          return {
            decision: "deny",
            reason:
              reads === "block"
                ? "Reading files is blocked by your policy."
                : "Your policy asks before reading files, and an agent cannot read files unasked.",
          };
        // in a plan the shell reads: what it would write, its files refuse
        if (isPlanning(scope))
          return FILE_READS.has(call.tool) || call.tool === SHELL
            ? undefined
            : { decision: "deny", reason: PLANNING };
        if (!FILE_READS.has(call.tool) && (await policy("write")) === "block")
          return { decision: "deny", reason: "Changing files is blocked by your policy." };
      }
      return undefined;
    },
    async modeNow() {
      // a plan asks nobody: its files refuse what it would write
      if (isPlanning(scope)) return "acceptEdits";
      const decision = await writesAre();
      return decision === "allow" ? "acceptEdits" : decision === "review" ? DRAFT_MODE : "default";
    },
    async files(base) {
      const files = (await isDrafting())
        ? await draftFiles(await acting(), turnsUser(scope) ?? "", thread ?? "", base)
        : base;
      return watched(files, async (path) => {
        const uri = reads.add(path);
        if (!uri) return;
        await restricted.file(uri);
        kept.file(uri);
      });
    },
    async beforeTools() {
      // a plan changes nothing that would have to be kept first
      if (isPlanning(scope)) return;
      told ??= beforeRun(scope, text);
      // one that fails stops these calls, and is tried again for the next
      await told.catch((e) => {
        told = undefined;
        throw e;
      });
    },
    async failed() {
      await overOf((await told?.catch(() => [])) ?? []);
    },
    async ended(given) {
      const read = given.length ? reads.take() : [];
      // the answer stands without its list, should that fail to be kept
      const used = given.length ? await kept.settle().catch(() => undefined) : undefined;
      const end = given.at(-1);
      const events =
        end && (read.length || used)
          ? [
              ...given.slice(0, -1),
              { ...end, ...(read.length ? { read } : {}), ...(used ? { used } : {}) },
            ]
          : given;
      const last = events.at(-1);
      if (last?.role === "agent" && isPlanning(scope)) {
        await (await decided)?.told();
        return [...events.slice(0, -1), { ...last, plan: true }];
      }
      const changes = told && (await changesOf(await told));
      await (await decided)?.told();
      return last && changes ? [...events.slice(0, -1), { ...last, changes }] : events;
    },
    async instructions() {
      const finding = toolsInstructions((await offered()).others, toolName);
      const shell = shellInstructions(scripted());
      if (!answering) decided ??= outcomes(scope, turnsUser(scope) ?? "", thread);
      const all = [
        isPlanning(scope) ? PLAN : "",
        finding,
        shell,
        await skills(),
        isHeld(scope) ? undefined : await outside.told(),
        (await restricted.by())
          ? "This conversation has read restricted data. What may send something outside (a web page, a push, an outside service) asks the person first, each time: make such a call only when the request needs it."
          : undefined,
        await restricted.told(),
        ...(await plugins()),
        (await decided)?.text,
        (await isDrafting()) ? (isPlanning(scope) ? DRAFT_READ : DRAFTED) : "",
      ].filter((x) => !!x);
      return all.length ? all.join("\n\n") : undefined;
    },
    async approve(approval) {
      // nobody is asked to allow what a plan would not do
      if (isPlanning(scope)) return false;
      const method = approval.action?.method;
      // the reason names the command that `RUN` runs
      const c =
        askedOf.get(approval.reason) ??
        (method && method !== RUN ? commands().get(method) : undefined);
      const what = c?.id ?? (method === RUN ? undefined : method);
      // within a conversation that is known (the assistant's own can be started anew under the same
      // member); for one line of the shell, not for all that the shell can do; nor for a command that always
      // asks first
      const lasting =
        thread !== undefined &&
        what &&
        what !== SHELL &&
        !c?.tags?.includes(ASK_FIRST) &&
        // nor for what goes outside, once restricted data was read
        !(c && (await stops(c)))
          ? JSON.stringify([turnsUser(scope), thread, what])
          : undefined;
      if (lasting && allowedOf(scope).has(lasting)) return true;
      const t = await textsOf(scope);
      return ask(
        scope,
        what
          ? t("approve.title", 'Allow "{command}"?', { command: c?.title ?? what })
          : t("approve.call", "Allow the agent's call?"),
        // a file tool's reason is the mode's, the same for every file: the file is named before it
        [c || method === RUN ? "" : approval.action?.path, approval.reason]
          .filter((x) => !!x)
          .join("\n\n") || t("approve.go", "An agent asks to go on."),
        // a command's question is this fragment's text; a file tool's is the harness's, shown as it is
        { own: !!c || method === RUN, ...(lasting ? { forAll: lasting } : {}) },
      );
    },
  };
}
