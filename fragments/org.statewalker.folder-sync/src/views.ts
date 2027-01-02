// The Synchronized Folders view, one per member (`params.user`): the pairs whose folders they may
// both read, where each stands, and what waits for a person with its choices. A viewer's page only
// reads, so its rows have no buttons.

import { Access, type Ctx, childUri, viewType } from "@statewalker/core.sdk";
import { act, bind, type Component, column, list, text } from "@statewalker/core.sdk/a2ui";
import { Compare } from "@statewalker/fragment.compare/api";
import { L10n } from "@statewalker/system.l10n/api";
import {
  PAIRS_TYPE,
  type Pair,
  type PairInfo,
  PairsChanged,
  ResolveConflict,
  SettleDeleted,
  SyncNow,
  UnpairFolders,
} from "./api.js";
import { shown } from "./commands.js";
import { otherSide, type PendingFile, SIDES } from "./engine.js";
import { type PairStatus, pairsOf, sayIn } from "./pairs.js";
import { comparedOf, filesOf, titleOf } from "./places.js";
import { changesPair, type May, seesPair } from "./rights.js";
import type { Say } from "./texts.js";

/** The files shown of each pair that wait for a person. */
const SHOWN = 20;
/** The view that keeps a folder the same on two machines, where an application has it. */
const OTHER_SERVER = "org.statewalker.file-sync/show";

/** What the view's member may do now; undefined once they are no longer one. */
function rightsOf(ctx: Ctx, user: string): { may: May; acts: boolean } | undefined {
  if (!user) return { may: () => "admin", acts: true };
  try {
    const { level } = ctx.runtime.member(user);
    const may = ctx.get(Access).ofMember?.(user);
    return { may: (uri) => may?.(uri) ?? level, acts: level !== "read" };
  } catch {
    return undefined;
  }
}

const detailOf = (say: Say, info: PairInfo) =>
  info.state === "error" && !info.error
    ? say("status.failed.text", { count: info.failed.length })
    : say(info.state === "syncing" && !info.total ? "view.looking" : `view.${info.state}`, {
        ...info,
        error: info.error,
      });

/** A line of what waits, with its buttons: `go` names what a button does, `at` with what. */
interface Line {
  text: string;
  buttons: { label: string; go: string; pair: string; at: string }[];
}

/** The two versions of a file, each with when it was changed and its size. */
async function versionsOf(ctx: Ctx, say: Say, { pair }: PairStatus, path: string) {
  const { workspace } = ctx;
  const locale = workspace.registry.has(L10n.id) ? await workspace.require(L10n).locale() : "en";
  const stats = await Promise.all(
    SIDES.map((side) =>
      Promise.resolve(
        filesOf(workspace, pair[side])
          ?.stats(`/${path}`)
          .then((x) => (x?.kind === "file" ? x : undefined)),
      ).catch(() => undefined),
    ),
  );
  const newest = Math.max(...stats.map((x) => x?.lastModified ?? 0));
  const alike = stats.every((x) => x?.lastModified === stats[0]?.lastModified);
  return SIDES.flatMap((side, i) => {
    const { lastModified: at = 0, size = 0 } = stats[i] ?? {};
    if (!at) return [];
    return say(at === newest && !alike ? "view.version.newer" : "view.version", {
      folder: titleOf(workspace, pair[side]),
      date: new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" }).format(at),
      size: sizeOf(locale, size),
    });
  });
}
const sizeOf = (locale: string, bytes: number) => {
  const [value, unit] =
    bytes < 1024
      ? [bytes, "byte"]
      : bytes < 1048576
        ? [bytes / 1024, "kilobyte"]
        : [bytes / 1048576, "megabyte"];
  return new Intl.NumberFormat(locale, {
    style: "unit",
    unit,
    unitDisplay: "short",
    maximumFractionDigits: 1,
  }).format(value);
};

async function linesOf(
  ctx: Ctx,
  say: Say,
  status: PairStatus,
  info: PairInfo,
  acts: boolean,
): Promise<Line[]> {
  const { pair, uris, pending } = status;
  const title = (side: "a" | "b") => titleOf(ctx.workspace, pair[side]);
  const button = (label: string, go: string, at = "") => ({ label, go, pair: pair.id, at });
  const lines: Line[] = [];
  for (const side of SIDES) {
    const count = pending.filter((p) => p.state === "held" && p.side === side).length;
    if (count)
      lines.push({
        text: say("view.deleted", { count, folder: title(side), other: title(otherSide(side)) }),
        buttons: acts
          ? [
              button(say("view.deleted.delete"), "delete"),
              button(say("view.deleted.restore"), "restore"),
            ]
          : [],
      });
  }
  const seen = new Set(info.conflicts);
  const files: PendingFile[] = pending.filter((p) => seen.has(p.path));
  const compares = !!ctx.workspace.registry.command(Compare.id);
  for (const { path, state } of files.slice(0, SHOWN)) {
    if (state === "kinds") {
      lines.push({ text: say("view.kinds", { path }), buttons: [] });
      continue;
    }
    const versions = await versionsOf(ctx, say, status, path);
    lines.push({
      text: [say("view.conflict", { path }), ...versions].join("\n\n"),
      buttons: [
        ...(compares && acts ? [button(say("view.compare"), "compare", path)] : []),
        ...(acts
          ? SIDES.map((side) =>
              button(
                say("view.keep", { folder: title(side) }),
                "keep",
                childUri(uris[side] ?? "", path),
              ),
            )
          : []),
      ],
    });
  }
  for (const { path, error } of info.failed.slice(0, SHOWN))
    lines.push({ text: say("view.failed", { path, error }), buttons: [] });
  const more = [files, info.failed].reduce((n, x) => n + Math.max(0, x.length - SHOWN), 0);
  if (more) lines.push({ text: say("view.more", { count: more }), buttons: [] });
  return lines;
}

/** A row of the buttons of a pair, or of a line of it. */
const buttons = (id: string): Component => ({
  id,
  component: "Row",
  align: "center",
  children: { path: "buttons", componentId: "go" },
});

export const pairsType = viewType({
  type: PAIRS_TYPE,
  title: "Synchronized Folders",
  icon: "folder-sync",
  place: { zone: "side" },
  on: [PairsChanged],
  data: ["pairs", "none", "status"],
  async load({ data, params }, ctx) {
    const { workspace } = ctx;
    const say = await sayIn(workspace);
    const rights = rightsOf(ctx, String(params?.user ?? ""));
    const pairs = pairsOf(workspace);
    const seen = rights
      ? (await pairs.list()).filter((pair) => seesPair(workspace, rights.may, pair))
      : [];
    data.pairs = await Promise.all(
      seen.map(async (pair: Pair) => {
        const { may, acts } = rights as NonNullable<typeof rights>;
        const status = await pairs.status(pair);
        const info = shown(status, may);
        const changes = acts && changesPair(workspace, may, pair);
        const button = (label: string, go: string) => ({ label, go, pair: pair.id, at: "" });
        return {
          title: `${titleOf(workspace, pair.a)} ⇄ ${titleOf(workspace, pair.b)}`,
          detail: detailOf(say, info),
          lines: await linesOf(ctx, say, status, info, changes),
          buttons: changes
            ? [button(say("view.now"), "now"), button(say("view.stop"), "stop")]
            : [],
        };
      }),
    );
    const others = workspace.registry.command(OTHER_SERVER);
    data.none = seen.length
      ? ""
      : rights?.acts
        ? [say("view.none"), ...(others ? [say("view.none.server")] : [])].join(" ")
        : say("view.none.read");
    data.status ??= "";
  },
  components: () => [
    column("root", ["none", "pairs", "status"]),
    text("none", bind("/none"), "caption"),
    list("pairs", "pair", "/pairs"),
    column("pair", ["title", "detail", "lines", "buttons"]),
    text("title", bind("title"), "h5"),
    text("detail", bind("detail"), "caption"),
    list("lines", "line", "lines"),
    column("line", ["line.text", "line.buttons"]),
    text("line.text", bind("text"), "caption"),
    buttons("line.buttons"),
    buttons("buttons"),
    ...act("go", bind("label"), "go", { go: bind("go"), pair: bind("pair"), at: bind("at") }),
    text("status", bind("/status"), "caption"),
  ],
  actions: {
    async go({ object, input, ctx }) {
      const [go, id, at] = [String(input.go), String(input.pair), String(input.at)];
      const run = async () => {
        switch (go) {
          case "now": {
            const pair = await pairsOf(ctx.workspace).get(id);
            const uri = pair && Object.values(pairsOf(ctx.workspace).uris(pair)).find(Boolean);
            return ctx.command(SyncNow).settle(uri ? { uri } : {});
          }
          case "stop":
            return ctx.command(UnpairFolders).settle({ id });
          case "compare": {
            const pair = await pairsOf(ctx.workspace).get(id);
            return ctx.command(Compare).settle(comparedOf(ctx.workspace, pair as Pair, at));
          }
          case "keep":
            return ctx.command(ResolveConflict).settle({ uri: at, keep: "this", pair: id });
          default:
            return ctx
              .command(SettleDeleted)
              .settle({ id, do: go === "delete" ? "delete" : "restore" });
        }
      };
      const r = await run();
      object.data.status = "value" in r ? "" : r.error.message;
    },
  },
});
