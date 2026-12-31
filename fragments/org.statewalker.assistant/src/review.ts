// The calls that wait for their member's review (statewalker/statewalker-root#1241): shown to them, and
// run or discarded as they say. `turnHost` (session.ts) keeps them; the server part stores them.

import {
  type CommandScope,
  type Ctx,
  command,
  commandToken,
  type Workspace,
  withCaller,
} from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { AGENT, DecideCalls, type KeptCall, ListWaiting, WaitingCalls, waitingOf } from "./api.js";
import { allow, beforeRun, decide, previewOf, toolsOf } from "./session.js";

/** The longest answer kept, for the agent to be told. */
const MAX_SAID = 2000;

/** The calls that run now, so that accepting one twice (two pages) runs it once. */
const running = new WeakMap<Workspace, Set<string>>();
const runningOf = (workspace: Workspace) => {
  const known = running.get(workspace) ?? new Set<string>();
  running.set(workspace, known);
  return known;
};

const whose = (scope: CommandScope) => (scope.caller ? (scope.runtime.principal().user ?? "") : "");

type Became = Pick<KeptCall, "state" | "said" | "changes">;

/** Runs an accepted call, as the agent that made it: what became of it. */
async function perform(ctx: Ctx, call: KeptCall): Promise<Became> {
  const { caller } = ctx;
  const held = caller && call.within.reduce((token, files) => withinFiles(token, files), caller);
  const scope = withCaller(ctx, held && asAgent(held, AGENT));
  const failed = (said: string): Became => ({ state: "failed", said: said.slice(0, MAX_SAID) });
  try {
    const c = toolsOf(scope).find(({ id }) => id === call.command);
    if (!c) return failed(await ctx.t("review.gone", "This command is no longer here."));
    if ((await decide(ctx, c.access ?? "write", c.id)) === "block")
      return failed(await ctx.t("review.blocked", "Your policy blocks this command now."));
    const args = JSON.parse(call.args) as Record<string, unknown>;
    if (call.changes !== undefined) {
      const changes = await previewOf(scope, c.id)?.changes(args, { caller: scope.caller });
      if (changes !== call.changes)
        return {
          ...failed(
            await ctx.t(
              "review.changed",
              "What it would change is not what it was: look at it again before you accept it.",
            ),
          ),
          ...(changes ? { changes } : {}),
        };
    }
    allow(scope, c.id, args);
    const result = await scope.runtime.run(
      commandToken(c.id, { title: "Command", input: s.json<object>({ type: "object" }) }),
      args,
    );
    return { state: "done", said: JSON.stringify(result ?? null).slice(0, MAX_SAID) };
  } catch (e) {
    return failed(String((e as Error)?.message ?? e));
  }
}

export const reviewCommands = () => [
  command(ListWaiting, async (ctx, { thread }) => {
    const kept = await ctx.get(WaitingCalls).calls(whose(ctx), thread);
    return { calls: waitingOf(kept, (id) => ctx.workspace.registry.command(id)?.title) };
  }),
  command(DecideCalls, async (ctx, { ids, accept }) => {
    const user = whose(ctx);
    const calls = ctx.get(WaitingCalls);
    const now = runningOf(ctx.workspace);
    const keyOf = (id: string) => JSON.stringify([user, id]);
    const decided: { id: string; state: "done" | "failed" | "discarded"; said?: string }[] = [];
    const asked = (await calls.calls(user)).filter(
      ({ id, state }) =>
        ids.includes(id) && (state === "waiting" || state === "failed") && !now.has(keyOf(id)),
    );
    if (!asked.length) return { decided };
    for (const { id } of asked) now.add(keyOf(id));
    try {
      // as before a turn's first call: the git fragment's checkpoint
      if (accept) await beforeRun(ctx, "");
      for (const { id } of asked) {
        const call = await calls.take(user, id);
        if (!call) continue;
        const became: Became = accept ? await perform(ctx, call) : { state: "discarded" };
        await calls.settle(user, id, became);
        const { state, said } = became;
        if (state !== "waiting") decided.push({ id, state, ...(said ? { said } : {}) });
        // those after it may rest on it
        if (state === "failed") break;
      }
    } finally {
      for (const { id } of asked) now.delete(keyOf(id));
    }
    return { decided };
  }),
];
