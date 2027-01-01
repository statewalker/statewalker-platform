// What the explorer shows of a pair, for whoever may read both folders: an icon on each folder
// whose box names the other one, the run's progress, what waits for a person as badges on the
// folders and on the files, and in the context menus what starts, checks and ends a pair.

import { childUri, plainUri, provide, type Workspace } from "@statewalker/core.sdk";
import { Compare } from "@statewalker/fragment.compare/api";
import { Reveal } from "@statewalker/system.explorer/api";
import {
  type FileAction,
  FileActions,
  FileDeletes,
  type FileInfoSource,
  FileMarks,
  FileProgress,
  FileStatus,
  type FileStatusEntry,
  type InfoAsked,
  type Mark,
  type Progress,
  ProjectFiles,
} from "@statewalker/system.files/api";
import {
  PairFolders,
  PairWith,
  ResolveConflict,
  ShowPairs,
  SyncNow,
  UnpairFolders,
} from "./api.js";
import { otherSide, type Side } from "./engine.js";
import { type PairStatus, pairsOf, sayIn } from "./pairs.js";
import { comparedOf, sideOf, titleOf } from "./places.js";
import { changesPair, type May, mayOf, seesPair, writes } from "./rights.js";
import type { Say } from "./texts.js";

interface Found extends PairStatus {
  side: Side;
  /** The file in the folder; "" for the folder itself. */
  path: string;
}

/** Answers for the files of the pairs the asker sees. */
async function about<T>(
  workspace: Workspace,
  uris: readonly string[],
  asked: InfoAsked,
  tell: (found: Found, say: Say, may: May) => T[],
): Promise<Record<string, T[]>> {
  const pairs = pairsOf(workspace);
  const out: Record<string, T[]> = {};
  if (!(await pairs.list()).length) return out;
  const may = mayOf({ workspace, ...asked });
  const say = await sayIn(workspace);
  const statuses = new Map<string, Promise<PairStatus>>();
  await Promise.all(
    uris.map(async (uri) => {
      const told: T[] = [];
      for (const { pair, side, path } of await pairs.at(uri)) {
        if (!seesPair(workspace, may, pair)) continue;
        const status = statuses.get(pair.id) ?? pairs.status(pair);
        statuses.set(pair.id, status);
        told.push(...tell({ ...(await status), side, path }, say, may));
      }
      if (told.length) out[uri] = told;
    }),
  );
  return out;
}

const fileMarks = () =>
  provide(FileMarks, {
    level: "workspace",
    create: (workspace): FileInfoSource<Mark[]> => ({
      read: (uris, asked) =>
        about(workspace, uris, asked, ({ pair, side, path, uris, info }, say, may): Mark[] => {
          if (path) return [];
          const [other, uri] = [pair[otherSide(side)], uris[otherSide(side)]];
          const folder = titleOf(workspace, other);
          const changes = changesPair(workspace, may, pair);
          return [
            {
              icon: "arrow-left-right",
              title: say("mark.name", { folder }),
              lines: [
                {
                  title: say("mark.folder"),
                  value: uri ? plainUri(uri).replace(/^resource:\//, "") : folder,
                  ...(uri && { run: { command: Reveal.id, args: { uri } } }),
                },
                info.at
                  ? { title: say("mark.at"), time: info.at }
                  : { title: say("mark.at"), value: say("mark.never") },
              ],
              actions: [
                ...(changes
                  ? [{ title: say("action.now"), command: SyncNow.id, args: { uri: uris[side] } }]
                  : []),
                { title: say("action.show"), command: ShowPairs.id },
              ],
            },
          ];
        }),
    }),
  });

const fileProgress = () =>
  provide(FileProgress, {
    level: "workspace",
    create: (workspace): FileInfoSource<Progress> => ({
      async read(uris, asked) {
        const told = await about(workspace, uris, asked, ({ path, info }, say): Progress[] =>
          path || !(info.state === "looking" || info.state === "syncing")
            ? []
            : info.state === "looking" || !info.total
              ? [{ label: say("progress.looking") }]
              : [{ label: say("progress.syncing"), done: info.done, total: info.total }],
        );
        return Object.fromEntries(
          Object.entries(told).flatMap(([uri, [first]]) => (first ? [[uri, first]] : [])),
        );
      },
    }),
  });

const fileStatus = () =>
  provide(FileStatus, {
    level: "workspace",
    create: (workspace): FileInfoSource<FileStatusEntry[]> => ({
      read: (uris, asked) =>
        about(workspace, uris, asked, (found, say) =>
          found.path ? ofFile(workspace, found, say) : ofFolder(workspace, found, say),
        ),
    }),
  });

function ofFolder(ws: Workspace, { pair, side, info }: Found, say: Say): FileStatusEntry[] {
  const other = titleOf(ws, pair[otherSide(side)]);
  const run = { title: say("action.show"), command: ShowPairs.id };
  const out: FileStatusEntry[] = [];
  if (info.error)
    out.push({
      severity: "error",
      word: say("status.error"),
      text: say("status.error.text", { folder: other, error: info.error }),
      run,
    });
  const waiting = (key: "conflicts" | "deleted" | "failed", severity: "conflict" | "warning") => {
    const of = info[key];
    const count = typeof of === "number" ? of : of.length;
    if (count)
      out.push({
        severity,
        word: say(`status.${key}`, { count }),
        text: say(`status.${key}.text`, { count }),
        run,
      });
  };
  waiting("conflicts", "conflict");
  waiting("deleted", "conflict");
  waiting("failed", "warning");
  if (info.leftOut)
    out.push({ severity: "ok", word: "", text: say("status.left.text", { count: info.leftOut }) });
  return out;
}

function ofFile(ws: Workspace, found: Found, say: Say): FileStatusEntry[] {
  const { pair, side, path, pending, info } = found;
  const waits = pending.find((p) => p.path === path);
  if (waits?.state === "conflict" || waits?.state === "kinds")
    return [
      {
        severity: "conflict",
        word: say("file.conflict"),
        text:
          waits.state === "kinds"
            ? say("file.kinds.text")
            : say("file.conflict.text", { folder: titleOf(ws, pair[otherSide(side)]) }),
        ...(waits.state === "conflict" && {
          run: { title: say("action.show"), command: ShowPairs.id },
        }),
      },
    ];
  const failed = info.failed.find((f) => f.path === path);
  return failed
    ? [
        {
          severity: "warning",
          word: say("file.failed"),
          text: `${say("file.failed")}: ${failed.error}`,
        },
      ]
    : [];
}

const fileActions = () =>
  provide(FileActions, {
    level: "workspace",
    create: (workspace) => ({
      async offer(uris, asked) {
        const [uri, second] = uris;
        if (!uri || uris.length > 2) return [];
        const say = await sayIn(workspace);
        const may = mayOf({ workspace, ...asked });
        const isFolder = async (at: string) => {
          if (!writes(may, at)) return false;
          const { mount, path } = sideOf(workspace, at);
          const { files } = workspace.mount(mount).require(ProjectFiles);
          return !path || (await files.stats(`/${path}`))?.kind === "directory";
        };
        if (second !== undefined)
          return (await isFolder(uri)) && (await isFolder(second))
            ? [
                {
                  title: say("action.two"),
                  icon: "arrow-left-right",
                  group: "transfer",
                  command: PairFolders.id,
                  args: { a: uri, b: second, show: true },
                },
              ]
            : [];
        const pairs = pairsOf(workspace);
        const out: FileAction[] = [];
        for (const { pair, side, path } of await pairs.at(uri)) {
          if (!changesPair(workspace, may, pair)) continue;
          if (path) {
            const { pending } = await pairs.status(pair);
            if (!pending.some((p) => p.path === path && p.state === "conflict")) continue;
            const other = pairs.uris(pair)[otherSide(side)];
            if (other && workspace.registry.command(Compare.id))
              out.push({
                title: say("action.compare"),
                icon: "file-diff",
                group: "transfer",
                command: Compare.id,
                args: comparedOf(workspace, pair, path, side),
              });
            for (const keep of ["this", "other"] as const)
              out.push({
                title: say(`action.keep.${keep}`),
                icon: "split",
                group: "transfer",
                command: ResolveConflict.id,
                args: { uri, keep, pair: pair.id },
              });
            continue;
          }
          if (!out.length)
            out.push({
              title: say("action.now"),
              icon: "folder-sync",
              group: "transfer",
              command: SyncNow.id,
              args: { uri },
            });
          out.push({
            title: say("action.stop.with", {
              folder: titleOf(workspace, pair[otherSide(side)]),
            }),
            icon: "unplug",
            group: "transfer",
            command: UnpairFolders.id,
            args: { id: pair.id },
          });
        }
        if (await isFolder(uri))
          out.push({
            title: say("action.with"),
            icon: "arrow-left-right",
            group: "transfer",
            command: PairWith.id,
            args: { uri },
          });
        return out;
      },
    }),
  });

/** A file deleted in one of the folders goes from the other one too, a moment later. */
const fileDeletes = () =>
  provide(FileDeletes, {
    level: "workspace",
    create: (workspace) => ({
      async also(uris, asked) {
        const pairs = pairsOf(workspace);
        if (!(await pairs.list()).length) return [];
        const may = mayOf({ workspace, ...asked });
        const out: string[] = [];
        for (const uri of uris)
          for (const { pair, side, path } of await pairs.at(uri)) {
            const other = pairs.uris(pair)[otherSide(side)];
            // a whole folder of the pair that goes stops it: its other one stays
            if (path && other && seesPair(workspace, may, pair)) out.push(childUri(other, path));
          }
        return out;
      },
    }),
  });

export const fileInfo = () => [
  fileDeletes(),
  fileMarks(),
  fileProgress(),
  fileStatus(),
  fileActions(),
];
