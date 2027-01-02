// Two or three folders in one tree, drawn as git's viewers draw a merge: every file of any of them
// once, and beside its name what each side did to it since the base. The page asks for the files as
// its member, at first by their sizes alone, then batch by batch as their bytes are compared.

import { childUri, nameOf, shownPath } from "@statewalker/core.sdk";
import type { ClientContext, EditorTool } from "@statewalker/core.sdk/client";
import { PAGE, runOn, useDocument, useModel, useViewState } from "@statewalker/core.shell.browser";
import {
  Alert,
  AlertDescription,
  Button,
  cn,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  fileIconName,
  Icon,
  PointMenu,
  Toggle,
  Tree,
  TreeGroup,
  TreeItem,
  TreeItemContent,
} from "@statewalker/core.ui.view-shadcn";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Compare,
  type ComparedFile,
  CompareFolders,
  type Folders,
  MAX_PATHS,
  type Side,
} from "../src/api.js";
import { FOLDER_LABELS, type FolderKey } from "../src/labels.js";
import {
  type Filter,
  type FolderNode,
  openedAt,
  type Pair,
  pairOf,
  treeOf,
} from "./folder-tree.js";

let page: ClientContext | undefined;
export const startFolders = (context: ClientContext) => {
  page = context;
};

interface Model {
  left?: string;
  right?: string;
  /** "" when the right folder is the base. */
  base?: string;
  /** All of them. */
  folders?: string[];
  rev?: number;
  labels?: Partial<Record<FolderKey, string>>;
}
type Role = "left" | "base" | "right";
type Text = (key: FolderKey, vars?: Record<string, string | number>) => string;

interface Found {
  /** By their paths. A file with neither a state nor an error is still being compared. */
  files: ReadonlyMap<string, ComparedFile>;
  ignored: number;
  error?: string;
}

/** Changes that come together are read once they rest (ms). */
const REST = 400;

/** The files of the folders, compared again at each `stamp`; what was there stays shown meanwhile. */
function useFound({ left, right, base }: Folders, stamp: unknown): Found | undefined {
  const [found, setFound] = useState<Found>();
  const shown = useRef("");
  useEffect(() => {
    if (!left || !right) return;
    let live = true;
    const folders: Folders = { left, right, ...(base ? { base } : {}) };
    const ask = (more: object) =>
      page?.run(CompareFolders.id, { ...folders, all: true, ...more }) as Promise<{
        files: ComparedFile[];
        ignored: number;
      }>;
    const key = JSON.stringify(folders);
    const again = shown.current === key;
    if (!again) setFound(undefined);
    const read = async () => {
      const first = await ask({});
      const files = new Map(first.files.map((f) => [f.path, f]));
      const tell = () => {
        if (!live) return;
        shown.current = key;
        setFound({ files: new Map(files), ignored: first.ignored });
      };
      const waiting = () => [...files.values()].filter((f) => !f.state && !f.error);
      // (a folder compared again changes at once, not file by file)
      if (!again) tell();
      for (let left = waiting(); live && left.length; left = waiting()) {
        const paths = left.slice(0, MAX_PATHS).map((f) => f.path);
        for (const file of (await ask({ paths })).files) files.set(file.path, file);
        if (!again) tell();
      }
      tell();
    };
    const timer = setTimeout(
      () =>
        void read().catch(
          (e: Error) => live && setFound({ files: new Map(), ignored: 0, error: e.message }),
        ),
      again ? REST : 0,
    );
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [left, right, base, stamp]);
  return found;
}

/** The colours of what became of a file, as the Git view has them. */
const COLOURS: Record<string, string> = {
  changed: "text-amber-700 dark:text-amber-400",
  new: "text-green-700 dark:text-green-400",
  deleted: "text-red-700 dark:text-red-400",
  conflict: "text-destructive",
};
/** The column of a row's menu button, which is larger under a finger, and a row's height there. */
const MENU = "flex w-7 shrink-0 justify-center pointer-coarse:w-11";
const ROW = "group pe-1 pointer-coarse:min-h-11";
/** The names of two folders by the state of what is in one of them alone: neither comes from the
 * other, so that nothing was made or deleted, as it was since a base. */
interface SideNames {
  new: string;
  deleted: string;
}
const ALONE = {
  new: "text-sky-700 dark:text-sky-400",
  deleted: "text-violet-700 dark:text-violet-400",
};
/** What is said of a file of two folders, in words: each name is one of theirs. */
const SAID = "max-w-[45%] shrink-0 truncate pe-2 text-end";
const LETTERS: Record<string, string> = { changed: "M", new: "A", deleted: "D" };

/** What the comparison of files needs of the folders' names: the last part, or the whole path where
 * two have the same. */
function namesOf(uris: readonly string[]): (uri: string) => string {
  const names = uris.map(nameOf);
  return (uri) =>
    names.filter((n) => n === nameOf(uri)).length > 1 ? shownPath(uri) : nameOf(uri);
}

export function FolderComparison({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId) as Model;
  const { left = "", right = "", base = "", folders = [], labels } = model;
  const t: Text = (key, vars = {}) =>
    (labels?.[key] ?? FOLDER_LABELS[key]).replace(/\{(\w+)\}/g, (all, n) => String(vars[n] ?? all));
  const [asked, setAsked] = useState(0);
  const found = useFound({ left, right, base }, `${model.rev}.${asked}`);
  const roles = (next: Partial<Folders>) =>
    runOn(client, surfaceId, "roles", { left, right, base, ...next });
  const swap = useRef(() => {});
  // (with two folders, the right one is the base: the files' states turn round)
  swap.current = () => roles({ left: right, right: left });
  const [swapLabel, refreshLabel] = [t("folders.swap"), t("folders.refresh")];
  const tools = useMemo<EditorTool[]>(
    () => [
      {
        id: "compare-again",
        label: refreshLabel,
        icon: "refresh-cw",
        group: "folders",
        menu: "view",
        run: () => setAsked((n) => n + 1),
      },
      {
        id: "swap-folders",
        label: swapLabel,
        icon: "arrow-left-right",
        group: "folders",
        menu: "view",
        run: () => swap.current(),
      },
    ],
    [swapLabel, refreshLabel],
  );
  useDocument(surfaceId, { tools });
  if (!left || !right) return null;
  const name = namesOf(folders);
  return (
    <div className="sw-fill sw-flush flex min-w-0 flex-col overflow-hidden text-sm">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-0.5 border-b px-3 py-1">
        {(folders.length > 2
          ? (["left", "base", "right"] as const)
          : (["left", "right"] as const)
        ).map((role) => (
          <RoleMenu
            key={role}
            role={role}
            roles={{ left, right, base }}
            folders={folders}
            name={name}
            t={t}
            onRoles={roles}
          />
        ))}
      </div>
      {found?.error ? (
        <Alert variant="destructive">
          <AlertDescription>{found.error}</AlertDescription>
        </Alert>
      ) : !found ? (
        <p role="status" className="p-3 text-muted-foreground">
          {t("folders.loading")}
        </p>
      ) : (
        <Files
          surfaceId={surfaceId}
          found={found}
          threeWay={!!base}
          sideNames={{ new: name(left), deleted: name(right) }}
          t={t}
          onOpen={(file, pair) => {
            const side = (role: Role): Side => {
              const folder = { left, right, base: base || right }[role];
              return { uri: childUri(folder, file.path), label: name(folder) };
            };
            const roles = pair === "sides" ? ["left", "right"] : pair.split("-");
            const [before, after] = roles as [Role, Role];
            void page
              ?.run(Compare.id, { before: side(before), after: side(after), page: PAGE })
              .catch((e) => console.error("The files were not compared:", e));
          }}
        />
      )}
    </div>
  );
}

/** Which folder is on one side, or the base; choosing another swaps the two. */
function RoleMenu({
  role,
  roles,
  folders,
  name,
  t,
  onRoles,
}: {
  role: Role;
  roles: Required<Folders>;
  folders: readonly string[];
  name(uri: string): string;
  t: Text;
  onRoles(next: Partial<Folders>): void;
}) {
  const now = roles[role];
  const take = (uri: string) => {
    const had = (["left", "base", "right"] as const).find((r) => roles[r] === uri);
    // (with no base there is none to swap: the side it leaves takes the folder left over)
    const free = now || folders.find((f) => !Object.values(roles).includes(f)) || "";
    onRoles({ [role]: uri, ...(had && uri && had !== role ? { [had]: free } : {}) });
  };
  const said = now ? name(now) : t("folders.base.none");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          title={now ? shownPath(now) : undefined}
          className="-ms-2 min-w-0 max-w-full gap-1.5 px-2 font-normal"
        >
          <span className="text-muted-foreground">{t(`folders.${role}`)}</span>
          <span className="truncate font-medium">{said}</span>
          <Icon name="chevron-down" plain className="size-3.5 text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start">
        {folders.map((uri) => (
          <DropdownMenuItem key={uri} onSelect={() => take(uri)}>
            {uri === now ? <Icon name="check" plain /> : <span className="size-4" />}
            {shownPath(uri)}
          </DropdownMenuItem>
        ))}
        {role === "base" ? (
          <DropdownMenuItem onSelect={() => take("")}>
            {now ? <span className="size-4" /> : <Icon name="check" plain />}
            {t("folders.base.none")}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The filters in the order of what a person looks for first. */
const FILTERS: readonly Filter[] = ["all", "conflict", "changed", "new", "deleted", "same"];

function Files({
  surfaceId,
  found,
  threeWay,
  sideNames,
  t,
  onOpen,
}: {
  surfaceId: string;
  found: Found;
  threeWay: boolean;
  sideNames: SideNames;
  t: Text;
  onOpen(file: ComparedFile, pair: Pair): void;
}) {
  const [filter, setFilter] = useViewState<Filter>(surfaceId, "filter", "all", (v) =>
    FILTERS.includes(v as Filter),
  );
  /** The folders a person opened or closed; the others are open while they hold a change. */
  const [turned, setTurned] = useViewState<Record<string, boolean>>(surfaceId, "folders", {});
  const { files } = found;
  const counts = useMemo(() => {
    const out: Partial<Record<Filter, number>> = { all: files.size };
    for (const { state } of files.values()) if (state) out[state] = (out[state] ?? 0) + 1;
    return out;
  }, [files]);
  const tree = useMemo(() => treeOf(files.values(), filter), [files, filter]);
  const expanded = useMemo(() => {
    const open = new Set(openedAt(tree));
    for (const [path, is] of Object.entries(turned)) is ? open.add(path) : open.delete(path);
    return [...open].map((path) => `${path}/`);
  }, [tree, turned]);
  const turn = useCallback(
    (now: readonly string[]) => {
      const [was, is] = [new Set(expanded), new Set(now)];
      const next: Record<string, boolean> = {};
      for (const path of is) if (!was.has(path)) next[path.slice(0, -1)] = true;
      for (const path of was) if (!is.has(path)) next[path.slice(0, -1)] = false;
      setTurned((last) => ({ ...last, ...next }));
    },
    [expanded, setTurned],
  );
  const [menu, setMenu] = useState<{ x: number; y: number; file: ComparedFile }>();
  const done = [...files.values()].filter((f) => f.state || f.error).length;
  const differ = done - (counts.same ?? 0);
  const said =
    done < files.size
      ? t("folders.progress", { done, total: files.size })
      : !files.size
        ? t("folders.empty")
        : !differ
          ? t("folders.equal")
          : "";
  const sides = threeWay ? (["left", "right"] as const) : (["left"] as const);
  const alone = threeWay ? undefined : sideNames;
  return (
    <>
      <div className="flex items-center gap-1 overflow-x-auto border-b px-2 py-1 [scrollbar-width:none]">
        <fieldset aria-label={t("folders.filter")} className="flex items-center gap-0.5">
          {FILTERS.filter((f) => f !== "conflict" || threeWay).map((f) => (
            <Toggle
              key={f}
              size="sm"
              pressed={filter === f}
              onPressedChange={() => setFilter(f)}
              className="h-7 gap-1 px-2 font-normal"
            >
              {!threeWay && (f === "new" || f === "deleted") ? (
                <span className="max-w-48 truncate">
                  {t("folders.only", { folder: sideNames[f] })}
                </span>
              ) : (
                t(`folders.${f}`)
              )}
              <span
                className={cn(
                  "tabular-nums",
                  (counts[f] && (alone ? { ...COLOURS, ...ALONE } : COLOURS)[f]) ||
                    "text-muted-foreground",
                )}
              >
                {counts[f] ?? 0}
              </span>
            </Toggle>
          ))}
        </fieldset>
      </div>
      {said || found.ignored ? (
        <div className="flex flex-wrap gap-x-4 px-3 py-1 text-muted-foreground text-xs">
          <span role="status">{said}</span>
          {found.ignored ? <span>{t("folders.ignored", { count: found.ignored })}</span> : null}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-auto px-1 pb-2">
        <div className="sticky top-0 z-10 flex items-center gap-1 border-b bg-background py-1 ps-3 pe-1 text-muted-foreground text-xs">
          <span className="flex-1">{t("folders.name")}</span>
          {sides.map((side) => (
            <span
              key={side}
              className={alone ? SAID : "w-14 shrink-0 text-center pointer-coarse:w-10"}
            >
              {alone ? "" : t(`folders.${side}`)}
            </span>
          ))}
          {threeWay ? <span className={MENU} /> : null}
        </div>
        {files.size && !tree.files.length && !tree.folders.length ? (
          <p className="px-3 py-2 text-muted-foreground">{t("folders.none")}</p>
        ) : null}
        <Tree
          aria-label={t("folders.title")}
          expanded={expanded}
          onExpandedChange={turn}
          onActivate={(value) => {
            const file = files.get(value);
            if (file) return onOpen(file, pairOf(file));
            const is = new Set(expanded);
            if (!is.delete(value)) is.add(value);
            turn([...is]);
          }}
        >
          <Folder
            node={tree}
            sides={sides}
            alone={alone}
            t={t}
            onMenu={threeWay ? setMenu : undefined}
          />
        </Tree>
      </div>
      {menu ? (
        <PointMenu
          label={t("folders.more")}
          at={menu}
          items={(["base-left", "base-right", "sides"] as const).map((pair) => ({
            label: t(`folders.${pair}`),
            icon: "columns-2",
            onSelect: () => onOpen(menu.file, pair),
          }))}
          onClose={() => setMenu(undefined)}
        />
      ) : null}
    </>
  );
}

type RowProps = {
  sides: readonly ("left" | "right")[];
  /** With two folders, their names. */
  alone: SideNames | undefined;
  t: Text;
  /** Offers the pairs of versions there are of a file, when there are several. */
  onMenu?(at: { x: number; y: number; file: ComparedFile }): void;
};

/** A folder's entries, the folders first. */
function Folder({ node, ...p }: RowProps & { node: FolderNode }): ReactNode {
  const { sides, alone, t } = p;
  const colours = alone ? { ...COLOURS, ...ALONE } : COLOURS;
  return (
    <>
      {node.folders.map((folder) => (
        <TreeItem key={`${folder.path}/`} value={`${folder.path}/`}>
          <TreeItemContent className={ROW}>
            <Icon name="folder" />
            <span className={cn("truncate", folder.state && colours[folder.state])}>
              {folder.name}
            </span>
            <span className="flex-1" />
            {folder.conflicts ? <Conflict count={folder.conflicts} t={t} /> : null}
            {sides.map((side) => (
              <span
                key={side}
                aria-hidden="true"
                className={cn(
                  alone ? SAID : "w-14 shrink-0 text-center pointer-coarse:w-10",
                  "text-amber-700 dark:text-amber-400",
                )}
              >
                {folder[side] ? "•" : ""}
              </span>
            ))}
            {p.onMenu ? <span className={MENU} /> : null}
          </TreeItemContent>
          <TreeGroup>{() => <Folder node={folder} {...p} />}</TreeGroup>
        </TreeItem>
      ))}
      {node.files.map((file) => (
        <FileRow key={file.path} file={file} {...p} />
      ))}
    </>
  );
}

const Conflict = ({ count, t }: { count?: number; t: Text }) => (
  <span
    role="img"
    aria-label={t("state.conflict")}
    title={t("state.conflict")}
    className="flex items-center gap-0.5 text-destructive text-xs"
  >
    <Icon name="split" plain className="size-3.5" />
    {count}
  </span>
);

function FileRow({ file, sides, alone, t, onMenu }: RowProps & { file: ComparedFile }) {
  const { path, state, merges, error } = file;
  const colours = alone ? { ...COLOURS, ...ALONE } : COLOURS;
  const name = path.slice(path.lastIndexOf("/") + 1);
  return (
    <TreeItem value={path}>
      <TreeItemContent
        className={cn(ROW, !state && "opacity-60")}
        title={error ? `${path}: ${error}` : path}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu?.({ x: e.clientX, y: e.clientY, file });
        }}
      >
        <Icon name={fileIconName(name)} />
        <span
          className={cn(
            "truncate",
            state === "same" ? "text-muted-foreground" : state && colours[state],
            state === "deleted" && !alone && "line-through",
          )}
        >
          {name}
        </span>
        <span className="flex-1" />
        {error ? <Icon name="alert" plain className="size-3.5 text-destructive" /> : null}
        {state === "conflict" ? <Conflict t={t} /> : null}
        {merges ? (
          <span role="img" aria-label={t("state.merges")} title={t("state.merges")}>
            <Icon name="git-merge" plain className="size-3.5 text-muted-foreground" />
          </span>
        ) : null}
        {sides.map((side) => {
          const is = file[side] ?? "same";
          if (alone)
            return (
              <span key={side} className={cn(SAID, "text-xs", colours[is])}>
                {!state || is === "same"
                  ? ""
                  : is === "new" || is === "deleted"
                    ? t("state.only", { folder: alone[is] })
                    : t(`state.${is}`)}
              </span>
            );
          const says = `${t(`folders.${side}`)}: ${t(`state.${is}`)}`;
          return (
            <span
              key={side}
              {...(state ? { role: "img", "aria-label": says, title: says } : {})}
              className={cn(
                "w-14 shrink-0 text-center pointer-coarse:w-10 font-medium font-mono text-xs",
                COLOURS[is],
              )}
            >
              {LETTERS[is] ?? ""}
            </span>
          );
        })}
        {onMenu ? (
          <span className={MENU}>
            <Button
              size="icon-xs"
              variant="ghost"
              tabIndex={-1}
              aria-label={t("folders.more")}
              title={t("folders.more")}
              className="opacity-0 focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 [[aria-selected=true]>*>*>&]:opacity-100"
              onClick={(e) => {
                e.stopPropagation();
                const at = e.currentTarget.getBoundingClientRect();
                onMenu({ x: at.left, y: at.bottom, file });
              }}
            >
              <Icon name="ellipsis" plain />
            </Button>
          </span>
        ) : null}
      </TreeItemContent>
    </TreeItem>
  );
}
