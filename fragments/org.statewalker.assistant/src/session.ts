// One turn of a session on the fake model (apps/assistant's, system.agents' README "The fake
// model"): `tools` lists the tools it is offered; `call <command> [<json>]` calls one; anything
// else gets the help; with the model proxy set (an endpoint and a key), the provider takes the
// steps instead (A5): it sees what its tool calls answered and steps again, until it calls none
// (at most MAX_STEPS steps a turn), with the agent plugins' instructions and each project's
// AGENTS.md as its instructions (statewalker-platform#389). Tools are only the commands exposed to agents. A call runs as the user, and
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

/** One tool call, as the policy says: the events it adds (its call, then its result). */
async function callTool(scope: CommandScope, id: string, args: unknown): Promise<SessionEvent[]> {
  const say = (t: string): SessionEvent => ({
    role: "agent",
    text: t,
    at: Date.now(),
    result: true,
  });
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

/** The most steps a provider takes in one turn: each that calls tools is followed by another. */
export const MAX_STEPS = 10;

/** A project's AGENTS.md: its instructions for agents, at the project's root. */
export const AGENTS_MD = "AGENTS.md";
/** How much of one AGENTS.md goes to the provider, and from how many projects. */
const AGENTS_MD_CHARS = 32_000;
const AGENTS_MD_PROJECTS = 8;
const PROJECTS_COMMAND = "system.files/projects";
const READ_COMMAND = "system.files/read";

/** Each project's AGENTS.md the turn's agent may read, as instructions: listed and read as the
 * user's agent (the runtime's own turn as the runtime), so path rules for agents hold; none
 * without the files fragment. A project without one, or one the agent may not read, adds none. */
export async function projectInstructions(scope: CommandScope): Promise<string[]> {
  const registry = scope.workspace.registry;
  if (!registry.command(PROJECTS_COMMAND) || !registry.command(READ_COMMAND)) return [];
  const agent = withCaller(scope, scope.caller && asAgent(scope.caller, AGENT));
  const run = <T>(id: string, args: object) =>
    agent.runtime.run(commandToken<object, T>(id), args) as Promise<T>;
  let projects: { uri: string; name: string }[];
  try {
    ({ projects } = await run<{ projects: { uri: string; name: string }[] }>(PROJECTS_COMMAND, {}));
  } catch {
    return [];
  }
  const found: string[] = [];
  for (const p of projects.slice(0, AGENTS_MD_PROJECTS)) {
    const uri = `${p.uri.replace(/\/+$/, "")}/${AGENTS_MD}`;
    let text: string | undefined;
    try {
      ({ text } = await run<{ text?: string }>(READ_COMMAND, { uri, encoding: "text" }));
    } catch {
      continue;
    }
    if (!text?.trim()) continue;
    const cut = text.length > AGENTS_MD_CHARS;
    found.push(
      `The instructions of the project "${p.name}" (${uri}):\n\n${cut ? text.slice(0, AGENTS_MD_CHARS) : text}${cut ? `\n\n(cut at ${AGENTS_MD_CHARS} characters; read ${uri} for the rest)` : ""}`,
    );
  }
  return found;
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
  let started = false;
  /** The answer's text, then each call it makes; false when the run could not start. */
  const act = async (answer: StepAnswer) => {
    if (answer.text) events.push(say(answer.text));
    progress?.(events);
    const calls = answer.toolCalls ?? [];
    if (calls.length && !started) {
      try {
        await beforeRun(scope, text);
        started = true;
      } catch (e) {
        events.push(say(`The run did not start: ${String((e as Error).message ?? e)}`));
        return false;
      }
    }
    for (const call of calls) {
      events.push(...(await callTool(scope, String(call.name), call.args ?? {})));
      progress?.(events);
    }
    return calls.length > 0;
  };
  if (proxy) {
    const instructions = [
      // the plugins' instructions first, then the projects', as the provider's system messages
      ...pluginsOf(scope).map((p) => p.instructions),
      ...(await projectInstructions(scope)),
    ].map((t) => ({ role: "system" as const, text: t }));
    const tools = toolsOf(scope).map((c) => ({
      name: c.id,
      ...(c.title ? { description: c.title } : {}),
      ...(c.input ? { input: c.input } : {}),
    }));
    for (let step = 1; ; step++) {
      let answer: StepAnswer;
      try {
        answer = await proxy.step({
          messages: [
            ...instructions,
            ...[...history, ...events].map(({ role, text, result }) => ({
              role: result ? ("result" as const) : role,
              text,
            })),
          ],
          tools,
        });
      } catch (e) {
        return [...events, say(String((e as Error).message ?? e))];
      }
      if (!(await act(answer))) break;
      if (step >= MAX_STEPS) {
        events.push(say(`I stopped after ${MAX_STEPS} steps; say "continue" to go on.`));
        progress?.(events);
        break;
      }
    }
    return events;
  }
  const step = fakeStep(scope, text);
  if ("error" in step) return [...events, say(step.error)];
  let answer: StepAnswer = step;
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
  await act(answer);
  return events;
}

export { DEFAULTS };
