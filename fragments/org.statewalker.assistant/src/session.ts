// One turn of a session on the fake model (apps/assistant's, system.agents' README "The fake
// model"): `tools` lists the tools it is offered; `call <command> [<json>]` calls one; anything
// else gets the help; with the model proxy set (an endpoint and a key), the provider takes the
// step instead (A5). Tools are only the commands exposed to agents. A call runs as the user, and
// only as the policy says for its access level: allow runs it, ask shows the user a dialog (Allow
// or Deny; with no page to ask, it is denied), block refuses it.

import { AuthError, asAgent, redact, urisIn } from "@statewalker/core.access";
import {
  Access,
  type CommandScope,
  commandToken,
  Settings as SettingsApi,
  validate,
  withCaller,
} from "@statewalker/core.kernel";
import { ModelProxy, type StepAnswer } from "@statewalker/fragment.model-proxy/api";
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
const RANK: Record<string, number> = { read: 1, write: 2, admin: 3 };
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

/** Asks the user; Deny, a dismissal or no page to ask all deny. */
async function approve(scope: CommandScope, id: string, args: unknown): Promise<boolean> {
  try {
    const by = turnsUser(scope);
    const answer = await scope.workspace.require(Workbench).ask({
      // the call runs as the turn's user: only they answer, not whoever else is connected
      ...(by ? { answeredBy: by } : {}),
      title: `Allow ${id}?`,
      message: `An agent asks to run ${id} with ${JSON.stringify(args)}.`,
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
    // runtime's own turn, with no caller, has none to narrow). A call made here does not pass the
    // runtime's entry, so its checks are made here as the entry makes them (the access ADR's
    // layers 1 and 4): the command's level against the agent's, every URI named in the
    // arguments readable, and the reply without what the agent may not see.
    const caller = scope.caller && asAgent(scope.caller, AGENT);
    const agent = withCaller(scope, caller);
    if (caller) {
      const need = tool.access ?? "write";
      if ((RANK[agent.runtime.principal().level] ?? 0) < (RANK[need] ?? 3))
        throw new AuthError(403, `${id} needs ${need} access`);
      const access = scope.workspace.require(Access);
      for (const uri of urisIn(args)) access.assert(uri, "read", { caller });
    }
    const answer = await agent.runtime.run(commandToken<object, unknown>(id), args as object);
    const result = caller
      ? redact(answer, (uri) => scope.workspace.require(Access).of({ caller })(uri) !== "hidden")
      : answer;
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
    await (p.create(ws) as AgentRunHook).before(scope, { text, ...(user ? { user } : {}) });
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

/** A turn: the user's text, the model's step (the provider's, else the fake model's), and each
 * tool call it makes, as events. `history` is the session's events before it (the provider sees
 * them; the fake model needs none). */
export async function turn(
  scope: CommandScope,
  history: readonly SessionEvent[],
  text: string,
): Promise<SessionEvent[]> {
  const say = (t: string): SessionEvent => ({ role: "agent", text: t, at: Date.now() });
  const events: SessionEvent[] = [{ role: "user", text, at: Date.now() }];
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
  }
  if (answer.text) events.push(say(answer.text));
  const calls = answer.toolCalls ?? [];
  if (calls.length) {
    try {
      await beforeRun(scope, text);
    } catch (e) {
      return [...events, say(`The run did not start: ${String((e as Error).message ?? e)}`)];
    }
  }
  for (const call of calls)
    events.push(...(await callTool(scope, String(call.name), call.args ?? {})));
  return events;
}

export { DEFAULTS };
