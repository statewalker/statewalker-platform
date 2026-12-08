// A file panel (the `panel` view, one instance per panel): one folder, Midnight-Commander style,
// as the Theia prototype's file panels show it. A breadcrumb from the mount root whose ▾ lists
// each segment's sibling folders (the mounts for the first), columns sorted by a click on their
// header (Name, Size, Modified, Type; folders first both ways), a `..` row, a double click or
// Enter entering a folder or opening a file, Backspace going up, a selection extended with Ctrl
// and Shift, the arrows moving it. The folder and the sort are the panel's input, updated through
// system.workbench's `update-view`, so a panel comes back where it was after a reload. Its
// context menu runs the files commands on its selection (it is the commands' selection source
// while the user works in it), and it takes drops: on a folder row, on its background (its
// folder), on `..` and on a breadcrumb segment.
import { commands } from "@statewalker/client.core";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@statewalker/ui.view.shadcn";
import { ArrowUp, Check, ChevronDown, CornerLeftUp } from "lucide-react";
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { openCommand, report } from "./commands.js";
import { dragUris, isFilesDrag, modifierOp, setDragData } from "./dnd.js";
import { list, onChange, onMountsChange, own, stat } from "./files.js";
import { onLanguage, sizeUnits, t, tp, useLanguage } from "./i18n.js";
import { EntryIcon, iconName } from "./icons.js";
import {
  basenameOf,
  type EntryInfo,
  extensionOf,
  formatSize,
  isMountRoot,
  parentOf,
} from "./model.js";
import type { ViewPanel } from "./panel.js";
import {
  compareEntries,
  crumbsOf,
  formatDate,
  parentWithin,
  type SortColumn,
  type SortState,
  sortOf,
  toggleSort,
} from "./panel-model.js";
import {
  type FilesSelection,
  onSelectRequest,
  releaseSelectionSource,
  setSelectionSource,
} from "./selection.js";
import { dropEntries } from "./transfers.js";

interface PanelInput {
  readonly uri?: string;
  readonly sort?: SortState;
}

const COLUMNS: readonly { id: SortColumn; title: () => string }[] = [
  { id: "name", title: () => t("panel.column.name", {}, "Name") },
  { id: "size", title: () => t("panel.column.size", {}, "Size") },
  { id: "modified", title: () => t("panel.column.modified", {}, "Modified") },
  { id: "type", title: () => t("panel.column.type", {}, "Type") },
];

const GRID = "grid grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_3.5rem] items-center gap-x-2";

/** A row's type column: the extension, "Folder" for a folder. */
const typeOf = (entry: EntryInfo) =>
  entry.kind === "directory"
    ? t("panel.type.folder", {}, "Folder")
    : extensionOf(entry.name).slice(1).toUpperCase() || t("panel.type.file", {}, "File");

export function FilePanelView({ panel }: { panel: ViewPanel }) {
  const language = useLanguage();
  const input = (panel.input ?? {}) as PanelInput;
  const [mounts, setMounts] = useState<EntryInfo[]>([]);
  const folder = typeof input.uri === "string" ? input.uri : mounts[0]?.uri;
  const sort = sortOf(input.sort);
  const [entries, setEntries] = useState<EntryInfo[]>();
  const [error, setError] = useState<string>();
  const [notice, setNotice] = useState<string>();
  const [selected, setSelected] = useState<readonly string[]>([]);
  const [cursor, setCursor] = useState<string>();
  const [anchor, setAnchor] = useState<string>();
  const [dropTarget, setDropTarget] = useState<string>();
  const [version, setVersion] = useState(0);
  const body = useRef<HTMLDivElement>(null);

  // The commands' selection while the user works in this panel (selection.ts).
  const latest = useRef<FilesSelection>({ uris: [] });
  latest.current = { uris: selected, ...(folder ? { folder } : {}) };
  const source = useCallback(() => latest.current, []);
  const claim = useCallback(() => setSelectionSource(source), [source]);
  useEffect(() => {
    if (panel.isActive()) claim();
    const off = panel.onDidChangeActive((active) => active && claim());
    return () => {
      off();
      releaseSelectionSource(source);
    };
  }, [panel, claim, source]);

  // The mounts (their titles in the interface language: listed again when it changes, and when a
  // contributed mount comes, changes or goes).
  const [mountsVersion, setMountsVersion] = useState(0);
  useEffect(() => onMountsChange(() => setMountsVersion((v) => v + 1)), []);
  useEffect(() => {
    void language;
    void mountsVersion;
    void list("file:///").then(setMounts, () => {});
  }, [language, mountsVersion]);

  /** Show another folder (and sort): the panel's input and title follow, so a reload keeps it. */
  const navigate = useCallback(
    async (uri: string, next: SortState = sort, keepNotice = false) => {
      if (!keepNotice) setNotice(undefined);
      const name = (await stat(uri).catch(() => undefined))?.name || basenameOf(uri) || uri;
      await commands
        .call("system.workbench/update-view", {
          id: panel.id,
          input: { uri, sort: next },
          title: name,
        })
        .catch((e: unknown) => report(t("failed.show-folder", {}, "Could not show the folder"), e));
    },
    [panel, sort],
  );

  // A mount's root is titled by the mount, in the interface language: titled again when it changes.
  useEffect(
    () =>
      onLanguage(() => {
        if (folder && isMountRoot(folder)) void navigate(folder, sort, true);
      }),
    [folder, navigate, sort],
  );

  // List the folder; a folder gone falls back to its nearest existing ancestor, with a notice.
  useEffect(() => {
    if (!folder) return;
    let live = true;
    void (async () => {
      const there = await stat(folder).catch(() => undefined);
      if (there?.kind !== "directory") {
        let up = parentWithin(folder);
        while (up && !(await stat(up).catch(() => undefined))) up = parentWithin(up);
        const fallback = up ?? mounts[0]?.uri;
        if (live && fallback && fallback !== folder) {
          setNotice(
            t(
              "panel.gone",
              { name: basenameOf(folder), fallback: basenameOf(fallback) || fallback },
              "“{name}” no longer exists — showing “{fallback}”",
            ),
          );
          void navigate(fallback, sort, true);
        }
        return;
      }
      try {
        const listed = await list(folder);
        if (!live) return;
        setEntries(listed);
        setError(undefined);
        const names = new Set(listed.map((e) => e.uri));
        setSelected((s) => (s.every((u) => names.has(u)) ? s : s.filter((u) => names.has(u))));
      } catch (e) {
        if (!live) return;
        setEntries([]);
        setError(e instanceof Error ? e.message : String(e));
      }
    })();
    return () => {
      live = false;
    };
  }, [folder, version, mounts]);

  // The folder's listing changed (a command, another panel, an editor's save): list it again.
  useEffect(
    () =>
      onChange((folders) => {
        if (folder && folders.includes(folder)) setVersion((v) => v + 1);
      }),
    [folder],
  );
  useEffect(() => {
    let first = true;
    return own.observe(() => {
      if (first) first = false;
      else setVersion((v) => v + 1);
    });
  }, []);

  // A command created or wrote entries here: select them.
  useEffect(
    () =>
      onSelectRequest((uris) => {
        const here = uris.filter((u) => folder && parentOf(u) === folder);
        if (here.length === 0) return;
        setSelected(here);
        setCursor(here[0]);
        setAnchor(here[0]);
      }),
    [folder],
  );

  const sorted = useMemo(
    () => (entries ? [...entries].sort(compareEntries(sort)) : []),
    [entries, sort],
  );
  const up = folder ? parentWithin(folder) : undefined;
  /** Every row's URI, `..` first: what the keys move over. */
  const order = useMemo(() => [...(up ? [up] : []), ...sorted.map((e) => e.uri)], [up, sorted]);
  const byUri = useMemo(() => new Map(sorted.map((e) => [e.uri, e])), [sorted]);

  // The panel's context: the item the menus are about, and a summary for the status bar.
  const describe = useCallback(
    (uri: string | undefined, uris: readonly string[]) => {
      const entry = uri ? byUri.get(uri) : undefined;
      const count = sorted.length;
      panel.setContext({
        filesItemKind: entry ? (entry.kind === "directory" ? "folder" : "file") : "panel",
        filesUri: entry?.uri ?? folder,
        filesPanelInfo:
          uris.length > 0
            ? tp(
                "panel.selected",
                count,
                { one: "{selected} of {count} selected", other: "{selected} of {count} selected" },
                { selected: uris.length },
              )
            : tp("items", count, { one: "{count} item", other: "{count} items" }),
      });
    },
    // The summary is in the interface language: described again when it changes.
    [panel, byUri, sorted.length, folder, language],
  );
  useEffect(() => {
    describe(cursor && selected.includes(cursor) ? cursor : selected[0], selected);
  }, [describe, cursor, selected]);

  // Keep the cursor's row in view.
  useEffect(() => {
    if (cursor)
      body.current
        ?.querySelector(`[data-uri="${CSS.escape(cursor)}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const open = (uri: string) => {
    if (uri === up) return void navigate(uri);
    const entry = byUri.get(uri);
    if (!entry) return;
    if (entry.kind === "directory") void navigate(entry.uri);
    else void openCommand({ uri: entry.uri }).catch(() => {});
  };

  const range = (from: string, to: string) => {
    const files = order.filter((u) => u !== up);
    const a = files.indexOf(from);
    const b = files.indexOf(to);
    if (a < 0 || b < 0) return [to].filter((u) => u !== up);
    return files.slice(Math.min(a, b), Math.max(a, b) + 1);
  };

  const pick = (uri: string, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    claim();
    setCursor(uri);
    if (uri === up) {
      setSelected([]);
      return;
    }
    if (event.shiftKey && anchor) setSelected(range(anchor, uri));
    else if (event.ctrlKey || event.metaKey) {
      setSelected((s) => (s.includes(uri) ? s.filter((u) => u !== uri) : [...s, uri]));
      setAnchor(uri);
    } else {
      setSelected([uri]);
      setAnchor(uri);
    }
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = cursor ? order.indexOf(cursor) : -1;
    const moveTo = (to: number) => {
      const next = order[Math.max(0, Math.min(order.length - 1, to))];
      if (next) pick(next, { ctrlKey: false, metaKey: false, shiftKey: event.shiftKey });
    };
    switch (event.key) {
      case "ArrowDown":
        moveTo(index + 1);
        break;
      case "ArrowUp":
        moveTo(index < 0 ? order.length - 1 : index - 1);
        break;
      case "Home":
        moveTo(0);
        break;
      case "End":
        moveTo(order.length - 1);
        break;
      case "PageDown":
        moveTo(index + 10);
        break;
      case "PageUp":
        moveTo(index - 10);
        break;
      case "Enter":
        if (cursor) open(cursor);
        break;
      case "Backspace":
        if (up) void navigate(up);
        break;
      case "a":
        if (!(event.ctrlKey || event.metaKey)) return;
        setSelected(order.filter((u) => u !== up));
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // --- Drag and drop ---------------------------------------------------------------------------

  const onDragStart = (uri: string) => (event: DragEvent) => {
    const uris = selected.includes(uri) ? selected : [uri];
    if (!selected.includes(uri)) {
      setSelected([uri]);
      setCursor(uri);
      setAnchor(uri);
    }
    setDragData(event.dataTransfer, uris);
  };

  const over = (target: string | undefined) => (event: DragEvent) => {
    if (!target || !isFilesDrag(event.dataTransfer)) return;
    event.preventDefault();
    event.stopPropagation();
    event.dataTransfer.dropEffect = modifierOp(event) ?? "move";
    setDropTarget(target);
  };

  const drop = (target: string | undefined) => (event: DragEvent) => {
    setDropTarget(undefined);
    if (!target || !isFilesDrag(event.dataTransfer)) return;
    const from = dragUris(event.dataTransfer);
    event.preventDefault();
    event.stopPropagation();
    // Dropped back where they come from: nothing to do.
    if (from.length === 0 || from.every((u) => parentOf(u) === target)) return;
    void dropEntries(from, target, modifierOp(event));
  };

  const onRowContextMenu = (uri: string) => (event: MouseEvent) => {
    claim();
    if (uri === up) {
      setSelected([]);
      setCursor(undefined);
      describe(undefined, []);
      return;
    }
    const next = selected.includes(uri) ? selected : [uri];
    if (!selected.includes(uri)) {
      setSelected(next);
      setAnchor(uri);
    }
    setCursor(uri);
    describe(uri, next);
    event.currentTarget.closest<HTMLElement>("[data-panel-body]")?.focus();
  };

  const onBackgroundContextMenu = (event: MouseEvent) => {
    claim();
    if ((event.target as HTMLElement).closest("[data-uri]")) return;
    setSelected([]);
    setCursor(undefined);
    describe(undefined, []);
  };

  const rowClass = (uri: string, isSelected: boolean) =>
    [
      `${GRID} files-panel-row h-[22px] cursor-pointer px-2 whitespace-nowrap`,
      isSelected ? "bg-primary/15" : "hover:bg-primary/5",
      dropTarget === uri ? "bg-primary/20 outline outline-1 -outline-offset-1 outline-primary" : "",
      cursor === uri ? "files-panel-cursor" : "",
    ].join(" ");

  return (
    <div
      data-testid="files-panel"
      data-files-drop=""
      data-folder={folder}
      className="files-panel flex h-full min-h-0 flex-col bg-background text-[13px] text-foreground"
      onPointerDownCapture={claim}
      onFocusCapture={claim}
    >
      <Breadcrumb
        folder={folder}
        mounts={mounts}
        dropTarget={dropTarget}
        onNavigate={(uri) => void navigate(uri)}
        onDragOver={over}
        onDrop={drop}
        onDragLeave={() => setDropTarget(undefined)}
      />
      {notice && (
        <div role="status" className="border-b bg-muted px-2 py-1 text-xs text-muted-foreground">
          {notice}
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: an ARIA table over the rows, as in Theia */}
      <div
        role="table"
        aria-label={t("panel.table", {}, "Files")}
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* biome-ignore lint/a11y/useFocusableInteractive: the headers' buttons take the focus */}
        <div role="row" className={`${GRID} h-6 border-b px-2 text-xs text-muted-foreground`}>
          {COLUMNS.map((column) => (
            <div
              key={column.id}
              role="columnheader"
              aria-sort={
                sort.column === column.id
                  ? sort.direction === "asc"
                    ? "ascending"
                    : "descending"
                  : "none"
              }
              className={column.id === "name" ? "" : "text-right"}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => void navigate(folder ?? "", toggleSort(sort, column.id))}
              >
                {column.title()}
                {sort.column === column.id && (
                  <ArrowUp
                    aria-hidden
                    className={`size-3 ${sort.direction === "desc" ? "rotate-180" : ""}`}
                  />
                )}
              </button>
            </div>
          ))}
        </div>
        {/* The rows: the focus and the keys are the body's (one tab stop); rows take clicks. */}
        <div
          ref={body}
          data-panel-body=""
          data-files-drop=""
          role="grid"
          aria-label={t("panel.entries", {}, "Entries")}
          tabIndex={0}
          className={`min-h-0 flex-1 overflow-auto py-0.5 outline-none select-none ${
            dropTarget === folder ? "bg-primary/5" : ""
          }`}
          onKeyDown={onKeyDown}
          onContextMenu={onBackgroundContextMenu}
          onDragOver={over(folder)}
          onDrop={drop(folder)}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null))
              setDropTarget(undefined);
          }}
          onPointerDown={(event) => {
            if (!(event.target as HTMLElement).closest("[data-uri]") && event.button === 0) {
              setSelected([]);
              setCursor(undefined);
            }
          }}
        >
          {up && (
            // biome-ignore lint/a11y/useFocusableInteractive: the body is the tab stop
            // biome-ignore lint/a11y/useKeyWithClickEvents: the body handles the keys
            <div
              role="row"
              data-uri={up}
              data-kind="up"
              aria-selected={false}
              className={rowClass(up, false)}
              onClick={(event) => pick(up, event)}
              onDoubleClick={() => open(up)}
              onContextMenu={onRowContextMenu(up)}
              onDragOver={over(up)}
              onDrop={drop(up)}
            >
              <span role="cell" className="flex items-center gap-1">
                <CornerLeftUp aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                ..
              </span>
              <span role="cell" />
              <span role="cell" />
              <span role="cell" />
            </div>
          )}
          {sorted.map((entry) => {
            const isSelected = selected.includes(entry.uri);
            const folderRow = entry.kind === "directory";
            return (
              // biome-ignore lint/a11y/useFocusableInteractive: the body is the tab stop
              // biome-ignore lint/a11y/useKeyWithClickEvents: the body handles the keys
              <div
                key={entry.uri}
                role="row"
                data-uri={entry.uri}
                data-kind={folderRow ? "folder" : "file"}
                aria-selected={isSelected}
                draggable
                title={entry.uri}
                className={rowClass(entry.uri, isSelected)}
                onClick={(event) => pick(entry.uri, event)}
                onDoubleClick={() => open(entry.uri)}
                onContextMenu={onRowContextMenu(entry.uri)}
                onDragStart={onDragStart(entry.uri)}
                onDragEnd={() => setDropTarget(undefined)}
                {...(folderRow ? { onDragOver: over(entry.uri), onDrop: drop(entry.uri) } : {})}
              >
                <span role="cell" className="flex min-w-0 items-center gap-1">
                  <EntryIcon name={iconName(entry)} />
                  <span className="truncate">{entry.name}</span>
                </span>
                <span role="cell" className="text-right text-muted-foreground tabular-nums">
                  {folderRow ? "" : formatSize(entry.size, language, sizeUnits())}
                </span>
                <span role="cell" className="text-right text-muted-foreground tabular-nums">
                  {formatDate(entry.mtime, language)}
                </span>
                <span role="cell" className="truncate text-right text-muted-foreground">
                  {typeOf(entry)}
                </span>
              </div>
            );
          })}
          {error && (
            <div role="alert" className="flex items-center gap-2 p-2 text-destructive">
              {t(
                "panel.unavailable",
                { name: basenameOf(folder ?? ""), error },
                "“{name}” is not available: {error}",
              )}
              <button
                type="button"
                className="rounded border px-2 text-foreground hover:bg-accent"
                onClick={() => setVersion((v) => v + 1)}
              >
                {t("panel.retry", {}, "Retry")}
              </button>
            </div>
          )}
          {entries && entries.length === 0 && !error && (
            <div className="p-2 text-muted-foreground">
              {t("panel.empty", {}, "This folder is empty.")}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

interface BreadcrumbProps {
  readonly folder: string | undefined;
  readonly mounts: readonly EntryInfo[];
  readonly dropTarget: string | undefined;
  readonly onNavigate: (uri: string) => void;
  readonly onDragOver: (target: string) => (event: DragEvent) => void;
  readonly onDrop: (target: string) => (event: DragEvent) => void;
  readonly onDragLeave: () => void;
}

/** The breadcrumb: each segment navigates, its ▾ lists its sibling folders, each takes drops. */
function Breadcrumb(props: BreadcrumbProps) {
  const { folder, mounts } = props;
  if (!folder) return <div className="h-7 border-b" />;
  const crumbs = crumbsOf(folder);
  return (
    <nav
      aria-label={t("panel.breadcrumb", {}, "Folder")}
      data-files-drop=""
      className="flex h-7 shrink-0 items-center gap-0.5 overflow-hidden border-b px-1 text-xs"
    >
      {crumbs.map((uri, i) => {
        const name =
          i === 0 ? (mounts.find((m) => m.uri === uri)?.name ?? basenameOf(uri)) : basenameOf(uri);
        const last = i === crumbs.length - 1;
        return (
          // biome-ignore lint/a11y/noStaticElementInteractions: a drop zone around the segment
          <span
            key={uri}
            data-crumb={uri}
            className={`flex shrink-0 items-center rounded ${
              props.dropTarget === uri ? "bg-primary/20 outline outline-1 outline-primary" : ""
            }`}
            onDragOver={props.onDragOver(uri)}
            onDrop={props.onDrop(uri)}
            onDragLeave={props.onDragLeave}
          >
            {i > 0 && <span className="px-0.5 text-muted-foreground">/</span>}
            <button
              type="button"
              className={`rounded px-1 py-0.5 hover:bg-accent ${last ? "font-semibold" : ""}`}
              onClick={() => props.onNavigate(uri)}
            >
              {name}
            </button>
            <Siblings uri={uri} root={i === 0} mounts={mounts} onNavigate={props.onNavigate} />
          </span>
        );
      })}
    </nav>
  );
}

/** A segment's ▾: its sibling folders (the mounts for the first), read when it opens. */
function Siblings(props: {
  uri: string;
  root: boolean;
  mounts: readonly EntryInfo[];
  onNavigate: (uri: string) => void;
}) {
  const [siblings, setSiblings] = useState<readonly EntryInfo[]>();
  const load = async () => {
    if (props.root) return setSiblings(props.mounts);
    try {
      setSiblings((await list(parentOf(props.uri))).filter((e) => e.kind === "directory"));
    } catch {
      setSiblings([]);
    }
  };
  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger
        aria-label={t(
          "panel.siblings",
          { name: basenameOf(props.uri) || props.uri },
          "Folders beside {name}",
        )}
        className="rounded px-0.5 py-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <ChevronDown aria-hidden className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-auto">
        {siblings === undefined ? (
          <DropdownMenuItem disabled>{t("loading", {}, "Loading…")}</DropdownMenuItem>
        ) : siblings.length === 0 ? (
          <DropdownMenuItem disabled>{t("panel.no-folders", {}, "No folders")}</DropdownMenuItem>
        ) : (
          siblings.map((s) => (
            <DropdownMenuItem key={s.uri} onSelect={() => props.onNavigate(s.uri)}>
              <Check
                aria-hidden
                className={`size-3 ${s.uri === props.uri ? "opacity-100" : "opacity-0"}`}
              />
              {s.name}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
