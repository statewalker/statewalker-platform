// The agents core fragment's public contract (statewalker/statewalker-root#940; ADR
// platform-ai-on-statewalker-ai), in the fragment declaration API (ADR fragment-declaration-api;
// its commands' schemas in Valibot, plain JSON Schema at run time): statewalker-ai's agent
// harness, bound in the application's
// Worker, as the runtime's other fragments reach it. A member's agent session: send to it (the
// answer's events come in parts while the turn runs), read it, and start a new one. The model is
// the owner's: its provider kind, endpoint and model from their own settings (the user scope),
// its key from their vault. A host that does not bind the harness's Durable Objects (plain Node)
// leaves it unavailable, and every call says so.

import { type CommandAccess, type Ctx, changeWhen, SettingChanged } from "@statewalker/core.sdk";
import { declare, type Infer, s } from "@statewalker/core.sdk/schema";
import type { FilesApi } from "@statewalker/webrun-files";

export const ID = "system.agents";
const { adapter, change, command, key } = declare(ID);

/** The settings group where the owner chooses the model (`ShowSettings`' `group`). */
export const MODEL_SETTINGS = key("model");

/** Where the owner keeps the model provider's key, in their vault. */
export const VAULT_KEY = key("api-key");

/** The settings' row that says whether that key is there, and sets it. */
export const MODEL_KEY_TYPE = key("model-key");
/** The key was set, or forgotten. */
export const KeyChanged = change<Record<string, never>>("key-changed");

/** The local names of the harness's Durable Object classes (`bindings.objects`). */
export const OBJECT_NAMES = [
  "ISSUER",
  "WORKSPACE",
  "USER",
  "PROFILES",
  "AGENT",
  "DATABASE",
] as const;

/** One step of a member's session, as the assistant shows it: what they said, what the agent
 * answered, a tool's call or its result. */
export interface AgentEvent {
  role: "user" | "agent" | "tool";
  text: string;
  at: number;
  /** The tool call it is, or whose answer it is. */
  tool?: AgentToolEvent;
}

/** A tool's call (its `name`; its arguments are in the event's text, as JSON after the name), or its
 * answer (`ok`: whether it did not fail). */
export interface AgentToolEvent {
  /** The call's id, the same on its answer. */
  id?: string;
  /** The approval the call waited on: its answer then names this, not the call's id. */
  approval?: string;
  name?: string;
  ok?: boolean;
}

/** Whether the harness runs here, and whether the owner has chosen a model and set its key. */
export interface AgentsStatus {
  /** The host binds the harness's Durable Objects (CellB, workerd, Cloudflare; not plain Node). */
  available: boolean;
  /** The owner's settings name a provider whose endpoint and model are known, and their vault has
   * its key. */
  configured: boolean;
  /** What the owner has still to give: the model, or its key. */
  needs?: "model" | "key";
  /** Why the agent cannot answer now, when it cannot. */
  reason?: string;
}

/** Who a turn is for: a member, and their level here (the runtime's principal). */
export interface AgentMember {
  user: string;
  level: CommandAccess;
  /** The member's token: their files are read through it, narrowed for an agent. One held to chosen
   * files (`withinFiles`) holds the turn's agent to them. */
  caller: string;
  /** The agent that token names already (the runtime's principal), if any. */
  agent?: string;
}

/** A tool of the runtime's the member's agent may call beside the harness's own (statewalker/
 * statewalker-root#941): the assistant offers the commands exposed to agents. It runs in the
 * runtime's realm; `signal` aborts when the turn is stopped. */
export interface AgentTool {
  /** Unique among the session's tools; letters, digits, `_` and `-` only. */
  name: string;
  description: string;
  /** A closed JSON Schema object for its arguments. */
  parameters: Record<string, unknown>;
  /** A read: it may run beside the others of its batch. */
  parallel?: boolean;
  run(
    args: Record<string, unknown>,
    signal: AbortSignal,
  ): Promise<{ output: string; isError?: boolean }>;
}

/** One run of a command of the shell's. */
export interface AgentShellRun {
  /** The words after its name. */
  args: string[];
  /** What is piped into it. */
  stdin?: string;
  /** The shell's folder: `/<project>/…`. */
  cwd: string;
}

/** A command of the agent's `bash` tool that the runtime runs (statewalker/statewalker-root#1190):
 * its output pipes into the shell's others. It runs in the runtime's realm and decides itself
 * whether it may: the gate sees the `bash` call alone. */
export interface AgentShellCommand {
  /** Letters, digits, `.`, `_` and `-`; a name the shell has already is left out. */
  name: string;
  run(run: AgentShellRun): Promise<{ stdout?: string; stderr?: string; exitCode?: number }>;
}

/** The rule for one tool call: nothing (or allow) leaves it to the harness. */
export type AgentRule =
  | { decision: "allow" }
  | { decision: "deny"; reason: string }
  | { decision: "ask"; reason: string };

/** One tool call of the member's agent, as the rules decide it: whose tool it is (`kind`: `host`
 * for an `AgentTool`, `files` for the file and shell tools, `harness` for its own). */
export interface AgentCall {
  tool: string;
  kind: string;
  args: Record<string, unknown>;
}

/** An approval a member's turn waits on. */
export interface AgentApproval {
  id: string;
  /** Why it is asked. */
  reason: string;
  /** What waits: the tool (or file method) and its target. */
  action?: { method: string; path?: string };
}

/** The harness mode in which an agent changes and deletes files unasked, and is asked before anything
 * else: for a turn whose `files` keep what it does aside. */
export const DRAFT_MODE = "draft";

/** What the runtime gives a member's turn beside the owner's model (statewalker/statewalker-root#941):
 * its tools, its rules, its run hooks and its instructions, and who answers its approvals. */
export interface AgentTurnHost {
  tools?(): Promise<AgentTool[]>;
  /** The runtime's commands of the agent's shell. */
  commands?(): Promise<AgentShellCommand[]>;
  gate?(call: AgentCall): Promise<AgentRule | undefined>;
  /** Once before the turn's first tool call; a throw refuses that call with its message. */
  beforeTools?(): Promise<void>;
  /** Added to the agent's instructions at every turn. */
  instructions?(): Promise<string | undefined>;
  /** Answers an approval the turn waits on: true allows it once, false denies it; undefined
   * leaves it waiting (`answer` takes it later, even after the runtime slept). */
  approve?(approval: AgentApproval): Promise<boolean | undefined>;
  /** The files the turn's agent works on, over `base`, those the member's agent may reach: a draft
   * of what it writes, say (statewalker/statewalker-root#1243). Asked once a turn; `base` when
   * absent. */
  files?(base: FilesApi): Promise<FilesApi>;
  /** The harness mode the member's agent runs in (`default`: file changes wait on approvals;
   * `acceptEdits`: they do not, but deletions do; `DRAFT_MODE`: neither does). */
  mode?: string;
}

export interface AgentsApi {
  status(): Promise<AgentsStatus>;
  /** Sends `text` to the member's session (a new one when they have none) and follows the turn
   * to its end: the events it added, the user's first. `progress` gets the events so far each
   * time they grow. A turn waiting on an approval asks `host.approve`, and goes on when it is
   * answered. Throws "unavailable" where the harness does not run. `thread` names another of the
   * member's sessions, kept apart from their current one (a chat's, statewalker-root#943): each
   * thread is a harness session of its own, which the harness compacts as it grows. */
  send(
    member: AgentMember,
    text: string,
    progress?: (events: AgentEvent[]) => void,
    host?: AgentTurnHost,
    thread?: string,
  ): Promise<AgentEvent[]>;
  /** The approvals the member's turns wait on: not those of a conversation held to chosen files
   * (`withinFiles`), which only its own turn asks (`host.approve`), so that no answer given later
   * lets it go on held to nothing. */
  approvals(member: AgentMember): Promise<AgentApproval[]>;
  /** Answers an approval of the member's and follows the turn it continues: its events. */
  answer(
    member: AgentMember,
    approval: string,
    allow: boolean,
    progress?: (events: AgentEvent[]) => void,
    host?: AgentTurnHost,
  ): Promise<AgentEvent[]>;
  /** Stops the member's running turn, if any: `thread`'s when it is named, else their own
   * session's. */
  stop(member: AgentMember, thread?: string): Promise<boolean>;
  /** The member's current session's events (or `thread`'s), oldest first (none without one). */
  history(member: AgentMember, thread?: string): Promise<AgentEvent[]>;
  /** Whether the member's `thread` has a harness session yet. */
  hasThread(user: string, thread: string): Promise<boolean>;
  /** The member's next message starts a new session (or `thread`'s); the old one stays in the
   * harness. */
  clear(user: string, thread?: string): Promise<void>;
}

/** The runtime's agents, on the workspace. */
export const Agents = adapter<AgentsApi>("agents");

/** The longest model provider key the owner keeps, in characters. */
export const MAX_KEY = 4096;

const Ok = s.object({ ok: s.literal(true) });

/** Where the agents stand here: available (the host runs the harness), configured (the owner's
 * model). Read by anyone; no secret is in it. */
export const GetAgentsStatus = command("status", {
  title: "Agents Status",
  access: "read",
  input: {},
  output: s.object({
    available: s.boolean({ description: "The host runs the agent harness" }),
    configured: s.boolean({ description: "The owner has chosen a model and set its key" }),
    needs: s.optional(
      s.enum(["model", "key"], { description: "What the owner has still to give" }),
    ),
    reason: s.optional(s.string({ description: "Why the agent cannot answer now" })),
  }),
});

/** Why nothing that needs the model can work here yet, in the words of whoever asks, and the button
 * that changes it, for who may. Views show it where the work would start. */
const MISSING = {
  why: s.string({ description: "What is missing, in the language of whoever asks" }),
  /** What they can do about it (the workbench's `NotificationAction`s): none for who is no owner. */
  actions: s.optional(
    s.array(
      s.object({
        label: s.string(),
        command: s.string(),
        args: s.optional(s.record(s.unknown())),
      }),
    ),
  ),
};
const MissingSchema = s.object(MISSING);
export type MissingModel = Infer<typeof MissingSchema>;

export const GetMissingModel = command("missing", {
  title: "What the Model Lacks",
  access: "read",
  input: {
    user: s.optional(
      s.string({ description: "Whom it is told, where the runtime asks (a view's `load`)" }),
    ),
  },
  output: s.object({ missing: s.optional(MissingSchema) }),
});

/** The error of a command that can't start without a model (`missingModel` is its data): the
 * workbench shows its text with its button. */
export const NoModel = s.object(MISSING, { description: "{why}" });

/** What is missing for a model to answer here, for `ctx`'s caller, or for `user` where the runtime
 * asks; undefined when one answers. Ask it before the work starts, and before anything is typed for
 * nothing. */
export async function missingModel(ctx: Ctx, user?: string): Promise<MissingModel | undefined> {
  if (!ctx.workspace.registry.command(GetMissingModel.id)) return undefined;
  return (await ctx.runtime.run(GetMissingModel, user ? { user } : {})).missing;
}

/** What changes what is missing: a view that shows it listens to these (`on`). */
export const modelMoves = () => [
  KeyChanged,
  changeWhen(SettingChanged, ({ key: changed }) => changed.startsWith(`${ID}/`)),
];

/** The data of a command's `NoModel`, once its model said it is not ready. */
export const noModel = async (ctx: Ctx): Promise<MissingModel> =>
  (await missingModel(ctx)) ?? { why: "No model answers here now" };

/** Keeps the model provider's key in the owner's vault (the owner's own command: never exposed). */
export const SetProviderKey = command("set-key", {
  title: "Set the Model's Key…",
  access: "admin",
  input: {
    key: s.optional(
      s.string({
        pattern: /\S/,
        maxLength: MAX_KEY,
        description:
          "The model provider's key; kept in the owner's vault, never shown again. Without it, a dialog asks the person for it",
      }),
    ),
  },
  output: s.object({
    ok: s.boolean({ description: "A key was kept; false when the person gave none" }),
  }),
});

/** Forgets the key: the agent cannot answer until another is set. */
export const ClearProviderKey = command("clear-key", {
  title: "Forget the Model's Key",
  access: "admin",
  input: {},
  output: Ok,
});

/** One request of the model for a fragment's own loop (statewalker/statewalker-root#944): the
 * messages so far and the tools the fragment offers, as text. No harness session, no harness
 * tools: the fragment runs the tools the model calls. `system` messages are the instructions. */
export interface ModelStep {
  messages: { role: "system" | "user" | "agent" | "tool"; text: string }[];
  tools?: { name: string; description?: string; input?: unknown }[];
}

/** The model's answer: some text, tool calls, or both. */
export interface ModelStepAnswer {
  text?: string;
  toolCalls?: { name: string; args?: unknown }[];
  /** The answer reached the length asked for: it ends where it was cut off. */
  cut?: true;
}

/** The most tokens an answer has when a step doesn't say, and the most a step may ask for. */
export const ANSWER_TOKENS = 4096;
export const MAX_ANSWER_TOKENS = 32_000;

export interface ModelStepOptions {
  /** Who the request is for. */
  caller?: string;
  /** The id of the fragment that asks, under which the owner sees what it used ("Other" without). */
  for?: string;
  /** Which of the owner's models: `strong` (the default) writes and reasons; `fast` is for many
   * small requests, such as choosing and summing up. The strong one where the owner chose no fast one. */
  use?: "fast" | "strong";
  /** The most tokens the answer may have (`ANSWER_TOKENS` when absent, `MAX_ANSWER_TOKENS` at most). */
  maxTokens?: number;
}

export interface ModelApi {
  /** Whether the owner chose a model and set its key (no key is read). */
  ready(): Promise<boolean>;
  /** One request through the harness's model gateway on the owner's model and key; the key is
   * cut out of what it answers. `askData` (this package's `/data`) asks for data of a schema. Throws why
   * there is no answer. The fragment's server part makes it, so it works on every host, plain Node
   * too. */
  step(step: ModelStep, options?: ModelStepOptions): Promise<ModelStepAnswer>;
}

/** The owner's model for one-shot requests (the wiki's ask, fsm-process's agent steps). */
export const Model = adapter<ModelApi>("model");

/** What the owner's model used, in tokens: `input` is all it read, `cached` the part of it the
 * provider had in its cache (billed for less). */
export interface ModelUse {
  input: number;
  output: number;
  cached: number;
  requests: number;
}

/** What one member's requests used on one day (UTC), for one fragment (`for`: this one's id for the
 * chats, "" when it did not say), of one model. `user` is "" for the runtime's own work. */
export interface UsageLine extends ModelUse {
  day: string;
  user: string;
  for: string;
  model: string;
}

/** A month (UTC) of the owner's model. */
export interface ModelUsage {
  month: string;
  /** What was read and written. */
  tokens: number;
  /** The most of them the owner allows in a month; none when absent. */
  limit?: number;
  /** Why the limit they typed can't be read: nothing is asked of the model until it is put right. */
  problem?: string;
  lines: UsageLine[];
}

export interface UsageApi {
  /** `month` as "2027-03", the current one when absent. */
  month(month?: string): Promise<ModelUsage>;
}

/** What the owner's model used (statewalker/statewalker-root#1187): whom it is shown to is up to who
 * asks, as `GetModelUsage` shows it to the owners alone. */
export const Usage = adapter<UsageApi>("usage");

/** The model was used: the open usage views read it again. */
export const UsageChanged = change<Record<string, never>>("usage-changed");

const tokens = (description: string) => s.integer({ minimum: 0, description });

/** What the owner's model used in a month, by day, member, fragment and model. */
export const GetModelUsage = command("usage", {
  title: "Get the Model Usage",
  access: "admin",
  input: {
    month: s.optional(
      s.string({
        pattern: /^\d{4}-(0[1-9]|1[0-2])$/,
        description: "The month in UTC, such as 2027-03; the current one when absent",
      }),
    ),
  },
  output: s.object({
    month: s.string({ description: "The month, in UTC" }),
    tokens: tokens("The tokens read and written in it"),
    limit: s.optional(tokens("The most tokens the owner allows in a month")),
    problem: s.optional(s.string({ description: "Why the owner's limit can't be read" })),
    lines: s.array(
      s.object({
        day: s.string({ description: "The day, in UTC" }),
        user: s.string({ description: "Who asked; empty for the runtime's own work" }),
        for: s.string({ description: "The fragment that asked; empty when it did not say" }),
        model: s.string({ description: "The model asked" }),
        input: tokens("The tokens read, cached ones included"),
        output: tokens("The tokens written"),
        cached: tokens("The tokens read from the provider's cache"),
        requests: tokens("The requests made"),
      }),
      { description: "One line per day, member, fragment and model" },
    ),
  }),
});

/** Opens the caller's view of the model's usage. */
export const ShowModelUsage = command("show-usage", {
  title: "Model Usage",
  access: "admin",
  input: {},
  output: s.object({ surfaceId: s.string({ description: "The view's id" }) }),
});

/** An owner's view of the model's usage (`params.user`: the runtime serves it to them alone). */
export const USAGE_TYPE = key("usage");
export const usageView = (user: string) => `usage-${encodeURIComponent(user)}`;
