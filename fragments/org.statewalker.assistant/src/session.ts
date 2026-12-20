// One turn of a session on the fake model (apps/assistant's, system.agents' README "The fake
// model"): `tools` lists the tools it is offered; `call <command> [<json>]` calls one; anything
// else gets the help; with the model proxy set (an endpoint and a key), the provider takes the
// step instead (A5). Tools are only the commands exposed to agents. A call runs as the user, and
// only as the policy says for its access level: allow runs it, ask shows the user a dialog (Allow
// or Deny; with no page to ask, it is denied), block refuses it. The same policy is the runtime's
// `AgentGate` (`gate`): an MCP client's tool calls pass it, their approvals asked in band, as input
// requests, when the client answers that way (statewalker/statewalker-root#921).

import { asAgent } from "@statewalker/core.access";
import {
  type CommandScope,
  commandToken,
  Settings as SettingsApi,
  validate,
  withCaller,
} from "@statewalker/core.kernel";
import { ModelProxy, type StepAnswer } from "@statewalker/fragment.model-proxy/api";
import type { AgentTool, AgentTurnHost } from "@statewalker/system.agents/api";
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
import type { Settings } from "./server.js";

const DEFAULTS: Settings = {
  "policy-read": "allow",
  "policy-write": "ask",
  "policy-admin": "block",
};

/** The commands exposed to agents: the session's tools. */
export function toolsOf(scope: CommandScope) {
  const registry = scope.workspace.registry;
  return registry.commands().flatMap(({ id }) => {
    const c = registry.command(id);
    return c?.expose.includes("agent") ? [c] : [];
  });
}

const HELP = "I am a fake model: say `tools`, `plugins`, or `call <tool> <json arguments>`.";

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

/** The policy for a level: the owner's (their profile), else the default; the runtime's own
 * setting may only make it stricter, since an editor of the runtime writes it (gate of #302). */
async function decide(scope: CommandScope, level: string): Promise<Decision> {
  const key = `policy-${level}` as keyof Settings;
  const scopes = await scope.workspace.require(SettingsApi).inspect(`${ID}/${key}`);
  const own = asDecision(scopes.user) ?? DEFAULTS[key] ?? "ask";
  const runtime = asDecision(scopes.workspace);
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
    const answer = await scope.workspace.require(Workbench).ask({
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
  const decision = await decide(scope, command.access);
  if (decision === "block") throw new Error(`${command.id} is blocked by your policy.`);
  if (decision === "ask" && !(await approve(scope, command.id, args)))
    throw new Error(`You denied ${command.id}.`);
}

/** One tool call, as the policy says: the events it adds. */
async function callTool(scope: CommandScope, id: string, args: unknown): Promise<SessionEvent[]> {
  const say = (t: string): SessionEvent => ({ role: "agent", text: t, at: Date.now() });
  const tool = toolsOf(scope).find((c) => c.id === id);
  if (!tool) return [say(`${id} is not a tool of mine.`)];
  const errors = tool.input ? validate(tool.input, args) : [];
  if (errors.length) return [say(`Invalid arguments: ${errors.join("; ")}`)];
  const decision = await decide(scope, tool.access ?? "write");
  if (decision === "block") return [say(`${id} is blocked by your policy.`)];
  if (decision === "ask" && !(await approve(scope, id, args))) return [say(`You denied ${id}.`)];
  const events: SessionEvent[] = [
    { role: "tool", text: `${id} ${JSON.stringify(args)}`, at: Date.now() },
  ];
  try {
    // as the user's agent: the caller's token narrowed for it, so path rules for agents hold (the
    // runtime's own turn, with no caller, has none to narrow); the run passes the runtime entry's
    // checks as the agent (`withCaller`, statewalker-platform#345): the command's level and the
    // token's own checks, the URIs the arguments name, the reply's redaction
    const agent = withCaller(scope, scope.caller && asAgent(scope.caller, AGENT));
    const result = await agent.runtime.run(commandToken<object, unknown>(id), args as object);
    events.push(say(`${id} answered: ${JSON.stringify(result)}`));
  } catch (e) {
    events.push(say(`${id} failed: ${String((e as Error).message ?? e)}`));
  }
  return events;
}

/** Every `AgentRunHooks` of the runtime's fragments, in order, before a run's first tool call. */
async function beforeRun(scope: CommandScope, text: string) {
  const ws = scope.workspace;
  const user = turnsUser(scope);
  for (const p of ws.registry.match(ws, AgentRunHooks.id))
    await (p.create(ws) as AgentRunHook).before({ text, ...(user ? { user } : {}) });
}

/** The model proxy, when the application has one and the user set it (A5). */
async function provider(scope: CommandScope) {
  const ws = scope.workspace;
  if (!ws.registry.has(ModelProxy.id)) return undefined;
  const proxy = ws.require(ModelProxy);
  return (await proxy.ready()) ? proxy : undefined;
}

/** The fake model's step: `tools`, `call <command> [<json>]`, else the help. */
function fakeStep(scope: CommandScope, text: string): StepAnswer | { error: string } {
  const words = text.trim();
  if (words === "tools") {
    const names = toolsOf(scope).map((c) => `${c.id} (${c.access ?? "write"})`);
    return { text: names.length ? `My tools: ${names.join(", ")}` : "I have no tools." };
  }
  if (words === "plugins") {
    const plugins = pluginsOf(scope).map(
      (p) =>
        `${p.source}: ${p.name} (${p.instructions}${p.skills?.length ? `; skills: ${p.skills.join(", ")}` : ""}${p.agents?.length ? `; agents: ${p.agents.join(", ")}` : ""})`,
    );
    return { text: plugins.length ? `My plugins: ${plugins.join("; ")}` : "I have no plugins." };
  }
  const call = /^call\s+(\S+)\s*([\s\S]*)$/.exec(words);
  if (!call) return { text: HELP };
  try {
    const args = call[2]?.trim() ? JSON.parse(call[2]) : {};
    return { toolCalls: [{ name: call[1] ?? "", args }] };
  } catch {
    return { error: `The arguments are not JSON: ${call[2]}` };
  }
}

/** How long the fake model takes per word when a turn is streamed: it types its answer out, as
 * a model streaming its tokens would. */
const TYPING_MS = 20;

/** The turn's progress, to the listeners of `stream` (`TurnStreams`) of the turn's own member;
 * nothing without one (another member's key included). */
export function progressOf(scope: CommandScope, stream?: string) {
  const ws = scope.workspace;
  if (!stream || !ws.registry.has(TurnStreams.id)) return undefined;
  const streams = ws.require(TurnStreams);
  const user = turnsUser(scope) ?? "";
  return streams.has(stream, user)
    ? (events: SessionEvent[]) => streams.publish(stream, user, events)
    : undefined;
}

/** A turn: the user's text, the model's step (the provider's, else the fake model's), and each
 * tool call it makes, as events. `history` is the session's events before it (the provider sees
 * them; the fake model needs none). `progress` gets the events so far each time they grow (the
 * fake model then types its answer out a word at a time). */
export async function turn(
  scope: CommandScope,
  history: readonly SessionEvent[],
  text: string,
  progress?: (events: SessionEvent[]) => void,
): Promise<SessionEvent[]> {
  const say = (t: string): SessionEvent => ({ role: "agent", text: t, at: Date.now() });
  const events: SessionEvent[] = [{ role: "user", text, at: Date.now() }];
  progress?.(events);
  const proxy = await provider(scope);
  let answer: StepAnswer;
  if (proxy) {
    try {
      answer = await proxy.step({
        messages: [
          // the plugins' instructions first, as the provider's system messages
          ...pluginsOf(scope).map((p) => ({ role: "system" as const, text: p.instructions })),
          ...[...history, ...events].map(({ role, text }) => ({ role, text })),
        ],
        tools: toolsOf(scope).map((c) => ({
          name: c.id,
          ...(c.title ? { description: c.title } : {}),
          ...(c.input ? { input: c.input } : {}),
        })),
      });
    } catch (e) {
      return [...events, say(String((e as Error).message ?? e))];
    }
  } else {
    const step = fakeStep(scope, text);
    if ("error" in step) return [...events, say(step.error)];
    answer = step;
    if (progress && step.text) {
      // typed out: the text grows a word at a time
      const words = step.text.split(/(?<=\s)/);
      const typing = say("");
      events.push(typing);
      for (const word of words) {
        typing.text += word;
        progress(events);
        await new Promise((r) => setTimeout(r, TYPING_MS));
      }
      answer = { ...step, text: "" };
    }
  }
  if (answer.text) events.push(say(answer.text));
  progress?.(events);
  const calls = answer.toolCalls ?? [];
  if (calls.length) {
    try {
      await beforeRun(scope, text);
    } catch (e) {
      return [...events, say(`The run did not start: ${String((e as Error).message ?? e)}`)];
    }
  }
  for (const call of calls) {
    events.push(...(await callTool(scope, String(call.name), call.args ?? {})));
    progress?.(events);
  }
  return events;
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
    answer = await scope.workspace.require(Workbench).ask({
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
export function turnHost(scope: CommandScope, text: string): AgentTurnHost {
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
              return { output: `Invalid arguments: ${errors.join("; ")}`, isError: true };
            try {
              const agent = withCaller(scope, scope.caller && asAgent(scope.caller, AGENT));
              const result = await agent.runtime.run(commandToken<object, unknown>(c.id), args);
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
        const decision = await decide(scope, c.access ?? "write");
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
      const all = pluginsOf(scope).map((p) => `${p.name}: ${p.instructions}`);
      return all.length ? all.join("\n\n") : undefined;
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
