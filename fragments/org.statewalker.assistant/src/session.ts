// One turn of a session on the fake model (apps/assistant's, system.agents' README "The fake
// model"): `tools` lists the tools it is offered; `call <command> [<json>]` calls one; anything
// else gets the help. Tools are only the commands exposed to agents. A call runs as the user, and
// only as the policy says for its access level: allow runs it, ask shows the user a dialog (Allow
// or Deny; with no page to ask, it is denied), block refuses it.

import { type CommandScope, commandToken, validate } from "@statewalker/core.kernel";
import { Workbench } from "@statewalker/system.workbench/api";
import type { Decision, SessionEvent } from "./api.js";
import type { Link, Settings } from "./server.js";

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

const HELP = "I am a fake model: say `tools`, or `call <tool> <json arguments>`.";

async function decide(f: Link, scope: CommandScope, level: string): Promise<Decision> {
  const key = `policy-${level}` as keyof Settings;
  const value = (await f.setting(scope.workspace, key)) ?? DEFAULTS[key];
  return value === "allow" || value === "ask" || value === "block" ? value : "ask";
}

/** Asks the user; Deny, a dismissal or no page to ask all deny. */
async function approve(scope: CommandScope, id: string, args: unknown): Promise<boolean> {
  try {
    const answer = await scope.workspace.require(Workbench).ask({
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

/** The model's answer and the tool call it made, as events. */
export async function turn(f: Link, scope: CommandScope, text: string): Promise<SessionEvent[]> {
  const at = Date.now();
  const say = (t: string): SessionEvent => ({ role: "agent", text: t, at: Date.now() });
  const events: SessionEvent[] = [{ role: "user", text, at }];
  const words = text.trim();
  if (words === "tools") {
    const names = toolsOf(scope).map((c) => `${c.id} (${c.access ?? "write"})`);
    events.push(say(names.length ? `My tools: ${names.join(", ")}` : "I have no tools."));
    return events;
  }
  const call = /^call\s+(\S+)\s*([\s\S]*)$/.exec(words);
  if (!call) return [...events, say(HELP)];
  const id = call[1] ?? "";
  const tool = toolsOf(scope).find((c) => c.id === id);
  if (!tool) return [...events, say(`${id} is not a tool of mine.`)];
  let args: unknown = {};
  try {
    args = call[2]?.trim() ? JSON.parse(call[2]) : {};
  } catch {
    return [...events, say(`The arguments are not JSON: ${call[2]}`)];
  }
  const errors = tool.input ? validate(tool.input, args) : [];
  if (errors.length) return [...events, say(`Invalid arguments: ${errors.join("; ")}`)];
  const decision = await decide(f, scope, tool.access ?? "write");
  if (decision === "block") return [...events, say(`${id} is blocked by your policy.`)];
  if (decision === "ask" && !(await approve(scope, id, args)))
    return [...events, say(`You denied ${id}.`)];
  events.push({ role: "tool", text: `${id} ${JSON.stringify(args)}`, at: Date.now() });
  try {
    const result = await scope.runtime.run(commandToken<object, unknown>(id), args as object);
    events.push(say(`${id} answered: ${JSON.stringify(result)}`));
  } catch (e) {
    events.push(say(`${id} failed: ${String((e as Error).message ?? e)}`));
  }
  return events;
}

export { DEFAULTS };
