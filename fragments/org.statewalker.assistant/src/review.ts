// The calls and files that wait for their member's review (statewalker/statewalker-root#1241): shown to
// them, and run, written or discarded as they say. `turnHost` (session.ts) keeps them; the server part stores them.

import {
  Access,
  type CommandScope,
  type Ctx,
  command,
  commandToken,
  fail,
  provide,
  type Workspace,
  withCaller,
} from "@statewalker/core.sdk";
import { asAgent, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { Compare, VersionSource } from "@statewalker/fragment.compare/api";
import {
  AGENT,
  DecideCalls,
  type DraftEntry,
  Drafts,
  ID,
  isFolderEntry,
  type KeptCall,
  ListWaiting,
  ShowWaitingFile,
  WaitingCalls,
  waitingFiles,
  waitingOf,
} from "./api.js";
import { AGAIN_NOW, CHANGED_NOW, chosenEntries, draftWrites } from "./drafts.js";
import { restrictions } from "./restricted.js";
import {
  allow,
  beforeRun,
  changesOf,
  decide,
  isOutside,
  overOf,
  previewOf,
  toolsOf,
} from "./session.js";

/** The longest answer kept, for the agent to be told. */
const MAX_SAID = 2000;

/** The calls that run now, so that accepting one twice (two pages) runs it once. */
const running = new WeakMap<Workspace, Set<string>>();
const runningOf = (workspace: Workspace) => {
  const known = running.get(workspace) ?? new Set<string>();
  running.set(workspace, known);
  return known;
};

/** The drafts' files are accepted one request after the other, whichever conversation's: two may hold
 * the same file. */
const queues = new WeakMap<Workspace, Promise<unknown>>();
function inTurn<T>(workspace: Workspace, task: () => Promise<T>): Promise<T> {
  const done = (queues.get(workspace) ?? Promise.resolve()).then(task, task);
  queues.set(
    workspace,
    done.catch(() => {}),
  );
  return done;
}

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
    // as in the turn: what is selected, and who marked what, may have changed since
    const restricted = restrictions(scope, whose(ctx), call.thread);
    await restricted.call(c, args);
    const as = isOutside(c) ? scope : await restricted.hold(c, scope);
    const result = await as.runtime.run(
      commandToken(c.id, { title: "Command", input: s.json<object>({ type: "object" }) }),
      args,
    );
    await restricted.call(c, args, { from: undefined, result });
    return { state: "done", said: JSON.stringify(result ?? null).slice(0, MAX_SAID) };
  } catch (e) {
    return failed(String((e as Error)?.message ?? e));
  }
}

/** Accepts or discards files of a draft: what became of each, or those changed since. */
async function decideFiles(
  ctx: Ctx,
  user: string,
  {
    thread,
    uris,
    over = [],
    shown = Number.POSITIVE_INFINITY,
  }: { thread: string; uris: string[]; over?: string[]; shown?: number },
  accept: boolean,
  before: () => Promise<void>,
): Promise<{ since: string[] } | { files: { uri: string; failed?: string }[] }> {
  const drafts = ctx.get(Drafts);
  const entries = chosenEntries(await drafts.entries(user, thread), uris);
  const told = (decided: { entry: DraftEntry; failed?: string }[]) => ({
    files: decided.flatMap(({ entry: { uri }, failed }) =>
      uris.includes(uri) ? [{ uri, ...(failed ? { failed } : {}) }] : [],
    ),
  });
  if (!entries.length) return { files: [] };
  if (!accept) {
    await drafts.decide(
      user,
      thread,
      entries.map(({ path, at }) => ({ path, at, state: "discarded" })),
    );
    return told(entries.map((entry) => ({ entry })));
  }
  if ((await decide(ctx, "write")) === "block") {
    const failed = await ctx.t("review.blockedFiles", "Your policy blocks changing files now.");
    return told(entries.map((entry) => ({ entry, failed })));
  }
  // the agent went on, and changed them after they were shown: they are shown anew
  const again = await ctx.t(
    "review.later",
    "The agent changed it again meanwhile: look at it again before you accept it.",
  );
  const later = entries.filter((entry) => entry.at > shown && !isFolderEntry(entry));
  if (later.length) {
    const failed = again;
    await drafts.decide(
      user,
      thread,
      later.map(({ path, at }) => ({ path, at, state: "waiting", failed })),
    );
    return told(later.map((entry) => ({ entry, failed })));
  }
  const writes = draftWrites(ctx, user, thread, entries);
  const since = (await writes.since()).filter((uri) => !over.includes(uri));
  if (since.length) return { since };
  await before();
  const changedNow = await ctx.t(
    "review.changedNow",
    "Somebody changed this file just now: it was not replaced.",
  );
  const worded: Record<string, string> = { [CHANGED_NOW]: changedNow, [AGAIN_NOW]: again };
  const written = (await writes.write(over)).map(({ entry, failed }) => ({
    entry,
    ...(failed ? { failed: worded[failed] ?? failed } : {}),
  }));
  await drafts.decide(
    user,
    thread,
    written.map(({ entry: { path, at }, failed }) =>
      failed
        ? { path, at, state: "waiting", failed: failed.slice(0, MAX_SAID) }
        : { path, at, state: "accepted" },
    ),
  );
  return told(written);
}

export const reviewCommands = () => [
  command(ListWaiting, async (ctx, { thread }) => {
    const user = whose(ctx);
    const kept = await ctx.get(WaitingCalls).calls(user, thread);
    return {
      calls: waitingOf(kept, (id) => ctx.workspace.registry.command(id)?.title),
      files: waitingFiles(await ctx.get(Drafts).entries(user, thread)),
    };
  }),
  command(DecideCalls, async (ctx, { ids, files, accept }) => {
    const user = whose(ctx);
    const calls = ctx.get(WaitingCalls);
    const now = runningOf(ctx.workspace);
    const keyOf = (id: string) => JSON.stringify([user, id]);
    const decided: { id: string; state: "done" | "failed" | "discarded"; said?: string }[] = [];
    const asked = (await calls.calls(user)).filter(
      ({ id, state }) =>
        ids.includes(id) && (state === "waiting" || state === "failed") && !now.has(keyOf(id)),
    );
    const held = asked.map(({ id }) => keyOf(id));
    for (const key of held) now.add(key);
    // as before a turn's first call: the git fragment's checkpoint, once
    let told: Awaited<ReturnType<typeof beforeRun>> | undefined;
    const before = async () => {
      told ??= await beforeRun(ctx, "");
    };
    try {
      const became =
        files && (await inTurn(ctx.workspace, () => decideFiles(ctx, user, files, accept, before)));
      if (became && "since" in became) return { decided, since: became.since };
      // calls may rest on the files
      const failing = became?.files.some(({ failed }) => failed);
      if (accept && asked.length && !failing) await before();
      for (const { id } of failing ? [] : asked) {
        const call = await calls.take(user, id);
        if (!call) continue;
        const became: Became = accept ? await perform(ctx, call) : { state: "discarded" };
        await calls.settle(user, id, became);
        const { state, said } = became;
        if (state !== "waiting") decided.push({ id, state, ...(said ? { said } : {}) });
        // those after it may rest on it
        if (state === "failed") break;
      }
      const hooks = told ?? [];
      told = undefined;
      const changes = await changesOf(hooks);
      return {
        decided,
        ...(became ? { files: became.files } : {}),
        ...(changes ? { changes } : {}),
      };
    } finally {
      // one that broke off is over for the hooks too
      await overOf(told ?? []);
      for (const key of held) now.delete(key);
    }
  }),
  command(ShowWaitingFile, async (ctx, { thread, uri, page }) => {
    if (!ctx.workspace.registry.command(Compare.id))
      return fail(ShowWaitingFile, "no-comparison", {});
    return ctx.runtime.run(Compare, {
      before: { uri, label: await ctx.t("review.now", "Now") },
      after: {
        uri,
        source: ID,
        version: thread,
        label: await ctx.t("review.draft", "Agent's draft"),
      },
      ...(page ? { page } : {}),
    });
  }),
];

/** The drafts as versions to compare: each member's own alone; a version is a conversation. */
export const draftVersions = provide(VersionSource, {
  level: "workspace",
  create: (workspace) => ({
    id: ID,
    async read(uri, version, { caller, agent }) {
      // no agent: it reads its own draft with its file tools, and no other conversation's
      if (agent) return undefined;
      const user = caller && workspace.require(Access).who?.({ caller })?.user;
      if (!user) return undefined;
      workspace.require(Access).assert(uri, "read", { caller });
      const drafts = workspace.requireFor(Drafts, caller);
      const entry = (await drafts.entries(user, version)).find(
        (e) => e.state === "waiting" && e.uri === uri,
      );
      return (
        (entry?.kind === "file" && (await drafts.content(user, version, entry.path))) || undefined
      );
    },
  }),
});
