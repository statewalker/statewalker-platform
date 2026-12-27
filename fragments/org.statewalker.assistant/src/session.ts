// What a member's turn on statewalker-ai's harness gets from the runtime (system.agents'
// `AgentTurnHost`, statewalker/statewalker-root#941): the commands exposed to agents as its tools,
// run as the member's agent; the owner's policy (a setting per access level) as its gate, approvals
// asked of the member in band or in a dialog; the run hooks before its first tool call; and the
// agent plugins' instructions. The same policy is the runtime's `AgentGate` (`gate`): an MCP
// client's tool calls pass it, their approvals asked in band, as input requests, when the client
// answers that way (statewalker/statewalker-root#921).

import {
  type AdapterToken,
  type CommandScope,
  commandToken,
  Settings as SettingsApi,
  validate,
  withCaller,
} from "@statewalker/core.sdk";
import { asAgent } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import type { AgentEvent, AgentTool, AgentTurnHost } from "@statewalker/system.agents/api";
import { Workbench } from "@statewalker/system.workbench/api";
import {
  AGENT,
  AgentPlugin,
  type AgentPluginApi,
  type AgentRunHook,
  AgentRunHooks,
  type Decision,
  ID,
  type SessionEvent,
  TurnStreams,
} from "./api.js";
/** An adapter acting as `scope`'s caller, as a command's `ctx.get` reaches it: the runtime's
 * `AgentGate` and a turn's host get a plain scope, not a `Ctx`. */
export function use<T>(scope: CommandScope, token: AdapterToken<T>): T {
  const value = scope.workspace.getFor(token, scope.caller);
  if (value === undefined) throw new Error(`No adapter "${token.id}" on ${scope.workspace.uri}`);
  return value;
}

/** The fragment's settings: the policy for each access level. */
export type Settings = {
  "policy-read": Decision;
  "policy-write": Decision;
  "policy-admin": Decision;
};

/** The policy's defaults, as the fragment declares them (`settings` in src/index.ts). */
const DEFAULTS: Settings = {
  "policy-read": "allow",
  "policy-write": "ask",
  "policy-admin": "block",
};

/** The commands exposed to agents: the session's tools. */
export function toolsOf({ workspace: { registry } }: Pick<CommandScope, "workspace">) {
  return registry.commands().flatMap(({ id }) => {
    const c = registry.command(id);
    return c?.expose.includes("agent") ? [c] : [];
  });
}

/** The agent plugins the runtime's fragments carry (A6), with the fragment of each. */
export function pluginsOf(scope: CommandScope): (AgentPluginApi & { source: string })[] {
  const ws = scope.workspace;
  return ws.registry
    .match(ws, AgentPlugin.id)
    .map((p) => ({ ...(p.create(ws) as AgentPluginApi), source: p.source }));
}

const STRICTNESS: Decision[] = ["allow", "ask", "block"];
const asDecision = (v: unknown): Decision | undefined =>
  v === "allow" || v === "ask" || v === "block" ? v : undefined;

/** A command's own policy setting: `<fragment>:<command>`, a setting's key having one "/". */
export const commandSetting = (id: string) => `policy-command-${id.replaceAll("/", ":")}`;

/** The policy for a call: what is chosen for its command (`id`), else for its level. The owner's
 * (their profile), else the default; the runtime's own setting may only make it stricter, since
 * an editor of the runtime writes it (gate of #302). */
async function decide(scope: CommandScope, level: string, id?: string): Promise<Decision> {
  const settings = use(scope, SettingsApi);
  const key = `policy-${level}` as keyof Settings;
  const byLevel = await settings.inspect(`${ID}/${key}`);
  const byCommand = id ? await settings.inspect(`${ID}/${commandSetting(id)}`) : undefined;
  const own = asDecision(byCommand?.user) ?? asDecision(byLevel.user) ?? DEFAULTS[key] ?? "ask";
  const runtime = asDecision(byCommand?.workspace) ?? asDecision(byLevel.workspace);
  return [own, runtime]
    .filter((d): d is Decision => !!d)
    .reduce((a, b) => (STRICTNESS.indexOf(b) > STRICTNESS.indexOf(a) ? b : a));
}

/** Who answers an approval: the user whose turn it is (none for the runtime's own). */
const turnsUser = (scope: CommandScope) =>
  scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;

/** Asks the user: in band when the call's caller answers that way (an MCP client's input
 * request), else in a dialog; Deny, a dismissal or no page to ask all deny. */
async function approve(scope: CommandScope, id: string, args: unknown): Promise<boolean> {
  const title = `Allow ${id}?`;
  const message = `An agent asks to run ${id} with ${JSON.stringify(args)}.`;
  // outside the try: a question not answered yet stops the call, and the stop must reach the runtime
  if (scope.ask) return (await scope.ask({ title, message })).accepted;
  try {
    const by = turnsUser(scope);
    const answer = await use(scope, Workbench).ask({
      // the call runs as the turn's user: only they answer, not whoever else is connected
      ...(by ? { answeredBy: by } : {}),
      title,
      message,
      choices: [
        { id: "allow", label: "Allow", variant: "primary" },
        { id: "deny", label: "Deny" },
      ],
    });
    return answer.choice === "allow";
  } catch {
    return false;
  }
}

/** The policy as the runtime's `AgentGate`: a blocked level, or an approval asked and denied,
 * refuses the call (the reason reaches the agent). */
export async function gate(
  scope: CommandScope,
  command: { id: string; access: string },
  args: unknown,
): Promise<void> {
  const decision = await decide(scope, command.access, command.id);
  if (decision === "block") throw new Error(`${command.id} is blocked by your policy.`);
  if (decision === "ask" && !(await approve(scope, command.id, args)))
    throw new Error(`You denied ${command.id}.`);
}

/** Every `AgentRunHooks` of the runtime's fragments, in order, before a run's first tool call. */
async function beforeRun(scope: CommandScope, text: string) {
  const ws = scope.workspace;
  const user = turnsUser(scope);
  for (const p of ws.registry.match(ws, AgentRunHooks.id))
    await (p.create(ws) as AgentRunHook).before({ text, ...(user ? { user } : {}) });
}

/** The turn's progress, to the listeners of `stream` (`TurnStreams`) of the turn's own member;
 * nothing without one (another member's key included). */
export function progressOf(scope: CommandScope, stream?: string) {
  const ws = scope.workspace;
  if (!stream || !ws.registry.has(TurnStreams.id)) return undefined;
  const streams = use(scope, TurnStreams);
  const user = turnsUser(scope) ?? "";
  if (!streams.has(stream, user)) return undefined;
  const named = withCommands(scope);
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

/** A turn's events, each tool's call with the command it runs. */
export function withCommands(scope: Pick<CommandScope, "workspace">) {
  const commands = new Map(toolsOf(scope).map((c) => [toolName(c.id), c]));
  return (events: readonly AgentEvent[]): SessionEvent[] =>
    events.map((event) => {
      const c = event.tool?.name === undefined ? undefined : commands.get(event.tool.name);
      if (!c) return event;
      return {
        ...event,
        tool: { ...event.tool, command: c.id, ...(c.title ? { title: c.title } : {}) },
      };
    });
}

const EMPTY = { type: "object", properties: {}, additionalProperties: false };
/** The file tools that only read: the read policy decides them, the write policy the others. */
const FILE_READS = new Set(["read", "ls", "list", "glob", "grep", "find", "stat"]);

/** Asks the turn's member in band or in a dialog: undefined when there is no page to ask (the
 * approval then waits, and `AnswerApproval` takes it later). */
async function ask(scope: CommandScope, title: string, message: string) {
  if (scope.ask) return (await scope.ask({ title, message })).accepted;
  const by = turnsUser(scope);
  let answer: { choice?: string };
  try {
    answer = await use(scope, Workbench).ask({
      ...(by ? { answeredBy: by } : {}),
      title,
      message,
      choices: [
        { id: "allow", label: "Allow", variant: "primary" },
        { id: "deny", label: "Deny" },
      ],
    });
  } catch {
    return undefined;
  }
  return answer.choice === "allow";
}

/** What a member's turn on the harness gets from the runtime (statewalker/statewalker-root#941):
 * the commands exposed to agents as its tools, run as the member's agent; the policy as its gate
 * (a command by its level; a file tool only when reads are allowed, and one that may change files
 * not when writes are blocked, the harness asking about changes unless writes are allowed); the run hooks before its
 * first tool call; the agent plugins' instructions; and its approvals asked of the member. */
export function turnHost(scope: CommandScope, text: string, thread?: string): AgentTurnHost {
  const commands = () => new Map(toolsOf(scope).map((c) => [toolName(c.id), c]));
  return {
    async tools() {
      return [...commands()].map(
        ([name, c]): AgentTool => ({
          name,
          description: `${c.title ?? c.id} (the command ${c.id}, a ${c.access ?? "write"})`,
          parameters: (c.input as Record<string, unknown> | undefined) ?? EMPTY,
          parallel: c.access === "read",
          async run(args) {
            const errors = c.input ? validate(c.input, args) : [];
            if (errors.length)
              return {
                output: `Invalid arguments: ${errors.map((e) => `${e.at}: ${e.message}`).join("; ")}`,
                isError: true,
              };
            try {
              const agent = withCaller(scope, scope.caller && asAgent(scope.caller, AGENT));
              const result = await agent.runtime.run(
                commandToken(c.id, { title: "Command", input: s.json<object>({ type: "object" }) }),
                args,
              );
              return { output: JSON.stringify(result ?? null) };
            } catch (e) {
              return { output: String((e as Error).message ?? e), isError: true };
            }
          },
        }),
      );
    },
    async gate(call) {
      if (call.kind === "host") {
        const c = commands().get(call.tool);
        if (!c) return { decision: "deny", reason: `${call.tool} is no longer a tool here.` };
        const decision = await decide(scope, c.access ?? "write", c.id);
        if (decision === "block")
          return { decision: "deny", reason: `${c.id} is blocked by your policy.` };
        if (decision === "ask")
          return {
            decision: "ask",
            reason: `An agent asks to run ${c.id} with ${JSON.stringify(call.args)}.`,
          };
        return { decision: "allow" };
      }
      if (call.kind === "files") {
        // a file tool cannot wait on the member's approval: reads run only when the policy
        // allows them (Ask refuses them); a change the policy does not block waits on the
        // harness's own approvals (unless writes are allowed: the mode). The shell and any other
        // tool may read and write: both decide.
        const reads = await decide(scope, "read");
        if (reads !== "allow")
          return {
            decision: "deny",
            reason:
              reads === "block"
                ? "Reading files is blocked by your policy."
                : "Your policy asks before reading files, and an agent cannot read files unasked.",
          };
        if (!FILE_READS.has(call.tool) && (await decide(scope, "write")) === "block")
          return { decision: "deny", reason: "Changing files is blocked by your policy." };
      }
      return undefined;
    },
    beforeTools: () => beforeRun(scope, text),
    async instructions() {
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
      return all.flat().join("\n\n") || undefined;
    },
    approve: (approval) =>
      ask(
        scope,
        approval.action ? `Allow ${approval.action.method}?` : "Allow the agent's call?",
        approval.reason || "An agent asks to go on.",
      ),
  };
}

/** The harness mode for the member's turns: file changes run without asking when their policy
 * allows writes, else they wait on the member's approval. */
export async function modeOf(scope: CommandScope): Promise<string> {
  return (await decide(scope, "write")) === "allow" ? "acceptEdits" : "default";
}
