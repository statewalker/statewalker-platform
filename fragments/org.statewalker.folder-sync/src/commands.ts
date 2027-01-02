// The fragment's commands. Each acts as its caller: a pair is seen by those who may read both
// folders, and changed by those who may change both.

import {
  Access,
  type ArgsOf,
  byAgent,
  CommandFailure,
  type Ctx,
  childUri,
  command,
  fail,
  Views,
} from "@statewalker/core.sdk";
import { AllowedCalls } from "@statewalker/fragment.assistant/api";
import { ProjectFiles } from "@statewalker/system.files/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { confirmed } from "@statewalker/system.workbench/undo";
import {
  ListPairs,
  PAIRS_TYPE,
  type Pair,
  PairFolders,
  type PairInfo,
  type PairSide,
  PairWith,
  pairsView,
  ResolveConflict,
  SettleDeleted,
  ShowPairs,
  SyncNow,
  UnpairFolders,
} from "./api.js";
import { isLeft, otherSide } from "./engine.js";
import { pairsOf, sayIn } from "./pairs.js";
import { clashOf, filesOf, sideOf, titleOf, uriOf } from "./places.js";
import { changesPair, mayOf, seesPair, writes } from "./rights.js";

/** Who the caller is; "" for the runtime's own work. */
export const whose = (scope: Pick<Ctx, "runtime" | "caller">) =>
  scope.caller ? (scope.runtime.principal({ caller: scope.caller }).user ?? "") : "";

/** Whether a version may be replaced: a person's own act is their answer; an agent's call is asked
 * about, by the agents' policy where there is one (`AllowedCalls`), else here, in its client or on a
 * page of its person. Undefined when there is nobody to ask. */
async function agreed(ctx: Ctx, args: ArgsOf<typeof ResolveConflict>) {
  const { registry } = ctx.workspace;
  if (registry.has(AllowedCalls.id))
    if (ctx.workspace.require(AllowedCalls).take(ResolveConflict.id, args, whose(ctx))) return true;
  if (!byAgent(ctx)) return true;
  try {
    return await confirmed(ctx, {
      title: await ctx.t("ask.keep", "Replace the other version?"),
      message: `${args.uri} (${args.keep})`,
      yes: await ctx.t("ask.keep.yes", "Replace"),
    });
  } catch (e) {
    if (e instanceof CommandFailure && e.code === "nobody-to-ask") return undefined;
    throw e;
  }
}

/** The folder `uri` names, which the caller may change; `missing` when it is to be made. */
async function folder(
  ctx: Ctx,
  uri: string,
  create = false,
): Promise<{ side: PairSide; missing: boolean }> {
  const { workspace } = ctx;
  const missing = () => fail(PairFolders, "not-a-folder", { uri });
  let side: PairSide;
  try {
    side = sideOf(workspace, uri);
  } catch {
    return missing();
  }
  const may = mayOf(ctx);
  const at = uriOf(workspace, side) as string;
  if (may(at) === "hidden") return missing();
  if (!writes(may, at)) return fail(PairFolders, "read-only", { uri });
  if (!side.path) return { side, missing: false };
  const { files } = workspace.mount(side.mount).require(ProjectFiles);
  const stats = await files.stats(`/${side.path}`);
  if (stats?.kind === "file" || (!stats && !create)) return missing();
  return { side, missing: !stats };
}

/** The synchronization changes any file of both folders: refused to whoever may not themselves. (The
 * owner's rules are the owner's to change.) */
async function assertAll(ctx: Ctx, side: PairSide) {
  const { workspace, caller } = ctx;
  if (!caller) return;
  const { level, agent } = ctx.runtime.principal({ caller });
  if (level === "admin" && !agent) return;
  const may = mayOf(ctx);
  const files = filesOf(workspace, side);
  if (files)
    for await (const { path } of files.list("/", { recursive: true })) {
      const uri = uriOf(workspace, side, path) as string;
      // (a refusal names no entry: one hidden from the caller stays unnamed)
      if (!isLeft(path) && !writes(may, uri))
        return fail(PairFolders, "read-only", {
          uri: `everything in ${uriOf(workspace, side)}`,
        });
    }
}

async function pair(ctx: Ctx, input: { a: string; b: string; create?: boolean; show?: boolean }) {
  const { workspace } = ctx;
  const pairs = pairsOf(workspace);
  const { side: a } = await folder(ctx, input.a);
  const { side: b, missing } = await folder(ctx, input.b, input.create);
  const clash = clashOf(workspace, await pairs.list(), { id: "", a, b });
  if (clash) return fail(PairFolders, clash, {});
  const access = ctx.get(Access);
  // any file of the two, no rule names it alone: those that one does are left out one by one
  const [x, y] = [a, b].map((side) => uriOf(workspace, side, "file") as string) as [string, string];
  if (access.covers && !(access.covers(x, y) && access.covers(y, x)))
    return fail(PairFolders, "readers", {});
  await Promise.all([assertAll(ctx, a), assertAll(ctx, b)]);
  if (missing) {
    await workspace.mount(b.mount).require(ProjectFiles).files.mkdir(`/${b.path}`);
    workspace.changed(uriOf(workspace, b) as string);
  }
  const made = await pairs.add(a, b);
  // how it goes, and what it leaves to choose, are told there
  if (input.show) {
    const user = whose(ctx);
    ctx.get(Workbench).focus(await opened(ctx), user ? { user } : undefined);
  }
  return { pair: (await pairs.status(made)).info };
}

/** The caller's own view of the pairs. */
const opened = (ctx: Ctx): Promise<string> => {
  const user = whose(ctx);
  return ctx
    .get(Views)
    .open({ id: pairsView(user), type: PAIRS_TYPE, params: user ? { user } : {} });
};

/** The pair `id` the caller may change. */
async function own(
  ctx: Ctx,
  token: typeof UnpairFolders | typeof SettleDeleted,
  id: string,
): Promise<Pair> {
  const { workspace } = ctx;
  const found = await pairsOf(workspace).get(id);
  const may = mayOf(ctx);
  if (!found || !seesPair(workspace, may, found)) return fail(token, "no-pair", {});
  if (!changesPair(workspace, may, found))
    return fail(token, "read-only", {
      uri: Object.values(pairsOf(workspace).uris(found)).join(", "),
    });
  return found;
}

export const commands = () => [
  command(PairFolders, pair),

  command(PairWith, async (ctx, { uri }) => {
    const { workspace } = ctx;
    const { side } = await folder(ctx, uri);
    const say = await sayIn(workspace);
    const may = mayOf(ctx);
    // both folders are written in: no deployment, nor another storage that takes no file
    const mounts = workspace
      .mounts()
      .filter((mount) => may(mount.root) !== "hidden" && !mount.require(ProjectFiles).readOnly);
    const name = side.path.split("/").pop() || workspace.mount(side.mount).title;
    const user = whose(ctx);
    // another storage first: that is what a person pairs a folder with
    const first = mounts.find((mount) => mount.name !== side.mount) ?? mounts[0];
    let problem: string | undefined;
    let values: Record<string, string | boolean> = { mount: first?.name ?? "", folder: name };
    for (;;) {
      const answer = await ctx.get(Workbench).ask({
        ...(user && { answeredBy: user }),
        title: say("with.title", { folder: name }),
        message: say("with.message"),
        ...(problem && { problem }),
        inputs: [
          {
            name: "mount",
            label: say("with.storage"),
            type: "select",
            value: String(values.mount),
            options: mounts.map((mount) => ({ value: mount.name, label: mount.title })),
          },
          {
            name: "folder",
            label: say("with.folder"),
            value: String(values.folder),
            help: say("with.folder.help"),
          },
        ],
        choices: [
          { id: "ok", label: say("with.do"), variant: "primary" },
          { id: "cancel", label: say("cancel") },
        ],
      });
      if (answer.choice !== "ok") return { cancelled: true as const };
      values = answer.values;
      const mount = mounts.find((m) => m.name === values.mount);
      if (!mount) return { cancelled: true as const };
      const path = String(values.folder ?? "")
        .split("/")
        .map((x) => x.trim())
        .filter(Boolean)
        .join("/");
      const b = childUri(mount.root, path);
      const made = await ctx.command(PairFolders).settle({ a: uri, b, create: true, show: true });
      if ("value" in made) return made.value;
      problem = made.error.message;
    }
  }),

  command(UnpairFolders, async (ctx, { id, confirm = true }) => {
    const found = await own(ctx, UnpairFolders, id);
    const pairs = pairsOf(ctx.workspace);
    const { a = "", b = "" } = pairs.uris(found);
    const say = await sayIn(ctx.workspace);
    const user = whose(ctx);
    const names = { a: titleOf(ctx.workspace, found.a), b: titleOf(ctx.workspace, found.b) };
    if (
      confirm &&
      !(await confirmed(ctx, {
        title: say("stop.title", names),
        message: say("stop.message"),
        yes: say("stop.yes"),
      }))
    )
      return { cancelled: true as const };
    await pairs.remove(found);
    ctx.get(Workbench).notify("info", say("notice.stopped", names), user ? { user } : {});
    return { a, b };
  }),

  command(ListPairs, async (ctx) => {
    const { workspace } = ctx;
    const pairs = pairsOf(workspace);
    const may = mayOf(ctx);
    const seen = (await pairs.list()).filter((p) => seesPair(workspace, may, p));
    return { pairs: await Promise.all(seen.map(async (p) => shown(await pairs.status(p), may))) };
  }),

  command(SyncNow, async (ctx, { uri }) => {
    const { workspace } = ctx;
    const pairs = pairsOf(workspace);
    const may = mayOf(ctx);
    const asked =
      uri === undefined ? await pairs.list() : (await pairs.at(uri)).map(({ pair }) => pair);
    const seen = [...new Set(asked)].filter((p) => seesPair(workspace, may, p));
    if (uri !== undefined && !seen.length) return fail(SyncNow, "no-pair", { uri });
    const theirs = seen.filter((p) => changesPair(workspace, may, p));
    if (uri !== undefined && !theirs.length) return fail(SyncNow, "read-only", { uri });
    await Promise.all(theirs.map((p) => pairs.look(p)));
    return { pairs: theirs.length };
  }),

  command(ResolveConflict, async (ctx, args) => {
    const { uri, keep, pair: id } = args;
    const { workspace } = ctx;
    const pairs = pairsOf(workspace);
    const may = mayOf(ctx);
    for (const { pair: found, side, path } of await pairs.at(uri)) {
      if ((id !== undefined && found.id !== id) || !seesPair(workspace, may, found)) continue;
      const { pending, uris } = await pairs.status(found);
      if (!pending.some((p) => p.path === path && p.state === "conflict")) continue;
      for (const folder of Object.values(uris))
        if (folder && !writes(may, childUri(folder, path)))
          return fail(ResolveConflict, "read-only", { uri });
      const yes = await agreed(ctx, args);
      if (yes === undefined) return fail(ResolveConflict, "nobody-to-ask", { uri });
      if (!yes) return { uri, cancelled: true };
      await pairs.keep(found, path, keep === "this" ? side : otherSide(side));
      return { uri };
    }
    return fail(ResolveConflict, "no-conflict", { uri });
  }),

  command(SettleDeleted, async (ctx, { id, do: choice }) => {
    const found = await own(ctx, SettleDeleted, id);
    return { files: await pairsOf(ctx.workspace).settle(found, choice) };
  }),

  command(
    ShowPairs,
    async (ctx) => {
      return { surfaceId: await opened(ctx) };
    },
    { menu: { menu: "view", order: 1, icon: "folder-sync" } },
  ),
];

/** A pair as someone may see it: without the names of the files hidden from them. */
export function shown(
  { info, uris }: { info: PairInfo; uris: Record<"a" | "b", string | undefined> },
  may: (uri: string) => string,
): PairInfo {
  const seen = (path: string) =>
    [uris.a, uris.b].every((folder) => !folder || may(childUri(folder, path)) !== "hidden");
  return {
    ...info,
    conflicts: info.conflicts.filter(seen),
    failed: info.failed.filter(({ path }) => seen(path)),
  };
}
