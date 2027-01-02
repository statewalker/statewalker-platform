// The commands of the summaries. What the files are about is told to each caller as they may read them
// (overview.ts); the rest is an owner's.

import { type Ctx, command, fail, isFail, plainUri, Views } from "@statewalker/core.sdk";
import { noModel } from "@statewalker/system.agents/no-model";
import { openAbout } from "./about.js";
import {
  type Choice,
  Overview,
  type ProjectSummaries,
  ShowAbout,
  ShowSummaries,
  Status,
  Store,
  SUMMARIES_TYPE,
  SummariesChanged,
  summariesView,
  TurnOff,
  TurnOn,
  Update,
} from "./api.js";
import { overview } from "./overview.js";
import { summariesOf } from "./summaries.js";
import { fileKey } from "./tree.js";
import { PIECES, REQUESTS } from "./write.js";

/** About how many tokens a piece of a text is: its most letters, four a token. */
const PIECE_TOKENS = 500;

/** The runtime's own store: only an owner's command comes here. */
const store = (ctx: Ctx) => ctx.workspace.requireFor(Store, undefined);

/** Every project, with the files it takes and what reading those without a summary asks of the
 * model; as the chain has them now: a project nobody has looked into yet shows none. */
async function status(ctx: Ctx): Promise<ProjectSummaries[]> {
  const own = summariesOf(ctx.workspace);
  const chosen = new Map(await own.chosen());
  const all = [...(await own.places())].sort(([a], [b]) => (a < b ? -1 : 1));
  return Promise.all(
    all.map(async ([project, name]) => {
      const choice = chosen.get(project);
      const files = await own.files(project, choice ?? {}, true);
      const contents = new Map(files.map((f) => [fileKey(f.hash), f.pieces]));
      const kept = await own.kept([...contents.keys()]);
      const left = [...contents].filter(([key]) => !kept.has(key));
      return {
        project,
        name,
        on: !!choice,
        ...choice,
        files: files.length,
        waiting: files.filter((f) => !kept.has(fileKey(f.hash))).length,
        tokens: left.reduce((n, [, p]) => n + Math.min(p, PIECES * REQUESTS) * PIECE_TOKENS, 0),
        failed: files.filter((f) => kept.get(fileKey(f.hash))?.failed).length,
      };
    }),
  );
}

/** The project an owner named, as the chain names it. */
async function projectAt(ctx: Ctx, uri: string): Promise<string | undefined> {
  const at = plainUri(uri).replace(/\/+$/, "");
  return (await summariesOf(ctx.workspace).places()).has(at) ? at : undefined;
}
const trimmed = (all: string[] | undefined, clean: (one: string) => string) => {
  const some = [...new Set((all ?? []).map((one) => clean(one.trim())).filter(Boolean))];
  return some.length ? some : undefined;
};

/** Whose view a command opens: its caller's; the runtime's own work has its own, "". */
const whose = (ctx: Ctx) =>
  ctx.caller ? (ctx.runtime.principal({ caller: ctx.caller }).user ?? "") : "";

export const commands = () => [
  command(Overview, (ctx, asked) => overview(ctx, asked)),

  command(Status, async (ctx) => {
    const own = summariesOf(ctx.workspace);
    const stopped = await store(ctx).stopped();
    return {
      projects: await status(ctx),
      working: await own.working(),
      ...(stopped ? { stopped: stopped.why } : {}),
      model: !!(await own.model()),
    };
  }),

  command(TurnOn, async (ctx, { project: uri, extensions, exclude }) => {
    const own = summariesOf(ctx.workspace);
    const project = await projectAt(ctx, uri);
    if (project === undefined) return fail(TurnOn, "no-project", {});
    if (!(await own.model())) return fail(TurnOn, "no-model", await noModel(ctx));
    const only = trimmed(extensions, (e) => e.replace(/^\./, "").toLowerCase());
    const without = trimmed(exclude, (f) => f.replace(/^\/+|\/+$/g, ""));
    const choice: Choice = {
      ...(only ? { extensions: only } : {}),
      ...(without ? { exclude: without } : {}),
    };
    await store(ctx).choose(project, choice);
    await own.refresh();
    await own.start();
    ctx.workspace.publish(SummariesChanged, {});
    return { ok: true as const };
  }),

  command(TurnOff, async (ctx, { project: uri }) => {
    const own = summariesOf(ctx.workspace);
    const at = plainUri(uri).replace(/\/+$/, "");
    // one that is gone can be turned off too
    if (!(await own.chosen()).some(([project]) => project === at))
      return fail(TurnOff, "no-project", {});
    await store(ctx).choose(at, null);
    await own.refresh();
    // the job drops what is no longer used; one that works now does at its end
    if (!(await own.working())) await own.start();
    ctx.workspace.publish(SummariesChanged, {});
    return { ok: true as const };
  }),

  command(Update, async (ctx) => {
    const own = summariesOf(ctx.workspace);
    if (!(await own.model())) return fail(Update, "no-model", await noModel(ctx));
    await store(ctx).forgetFailed();
    return { started: await own.start() };
  }),

  command(
    ShowAbout,
    async (ctx, { uri }) => {
      try {
        return { surfaceId: await openAbout(ctx, whose(ctx), uri) };
      } catch (e) {
        if (isFail(e, Overview, "nothing-there")) return fail(ShowAbout, "nothing-there", {});
        throw e;
      }
    },
    { menu: { menu: "view", icon: "scroll-text" } },
  ),

  command(
    ShowSummaries,
    async (ctx) => {
      const user = whose(ctx);
      const surfaceId = await ctx
        .get(Views)
        .open({ id: summariesView(user), type: SUMMARIES_TYPE, params: { user } });
      return { surfaceId };
    },
    { menu: { menu: "settings", icon: "align-left" } },
  ),
];
