// The FilesTree catalog component's view: the mounts as roots, folders expanded on click, file
// icons by type, a selection moved with the arrow keys, Enter or a double click opening a file
// (its `open` event, routed by system.a2ui to `org.statewalker.fragment-files/open`), entries dragged onto
// a folder (from the tree or a file panel) copied or moved there as the drop dialog asks
// (transfers.ts), and a right click
// describing the item under the pointer on the Explorer's panel (`filesItemKind`), so the
// workbench's `view/context` menu shows that item's commands.
import type { ViewPanel } from "@statewalker/client.core";
import { type EntryInfo, isWithin, type MountInfo, parentOf } from "@statewalker/files.core";
import type { RenderProps } from "@statewalker/system.a2ui";
import { type DragEvent, type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { dragUris, isFilesDrag, modifierOp, setDragData } from "./dnd.js";
import { mountTitle } from "./files.js";
import { t } from "./i18n.js";
import { Chevron, EntryIcon, iconName, MountIcon } from "./icons.js";
import { usePanel } from "./panel.js";
import { setSelectionSource } from "./selection.js";
import {
  collapse,
  type ExplorerState,
  expand,
  explorerState,
  select,
  setDropTarget,
  startExplorer,
  toggle,
  useExplorer,
} from "./state.js";
import { dropEntries } from "./transfers.js";

interface Row {
  readonly entry: EntryInfo;
  readonly depth: number;
  readonly root: boolean;
  readonly open: boolean;
  /** A root's mount. */
  readonly mount?: MountInfo;
  /** The row under an unavailable mount saying why: not an entry. */
  readonly reason?: string;
}

/** The rows shown: each root, and the entries of the expanded folders under it. */
function rowsOf(state: ExplorerState, rootNames: ReadonlyMap<string, EntryInfo>): Row[] {
  const rows: Row[] = [];
  const walk = (uri: string, depth: number) => {
    for (const entry of state.children.get(uri) ?? []) {
      const open = entry.kind === "directory" && state.expanded.has(entry.uri);
      rows.push({ entry, depth, root: false, open });
      if (open) walk(entry.uri, depth + 1);
    }
  };
  const mounts = new Map(state.mounts.map((m) => [`file:///${m.id}`, m]));
  for (const uri of state.roots) {
    const mount = mounts.get(uri);
    const entry = rootNames.get(uri) ?? {
      uri,
      name: mount ? mountTitle(mount) : uri.slice("file:///".length),
      kind: "directory" as const,
      size: 0,
      mtime: 0,
    };
    if (mount && mount.status !== "ready") {
      // Greyed, closed, and the reason under it in place of children.
      rows.push({ entry, depth: 0, root: true, open: false, mount });
      rows.push({
        entry: { ...entry, uri: `${uri}#unavailable`, name: "" },
        depth: 1,
        root: false,
        open: false,
        mount,
        reason: mount.reason || t("mount.unavailable", {}, "Unavailable"),
      });
      continue;
    }
    const open = state.expanded.has(uri);
    rows.push({ entry, depth: 0, root: true, open, ...(mount ? { mount } : {}) });
    if (open) walk(uri, 1);
  }
  return rows;
}

/** The item kind the explorer's context menu entries test (`filesItemKind`). */
const kindOf = (row: Row) =>
  row.root ? "root" : row.entry.kind === "directory" ? "folder" : "file";

/** Describe the item on the panel (the menus' `when`, the status bar's selection). */
export function describeItem(panel: ViewPanel | undefined, row: Row | undefined): void {
  panel?.setContext({
    filesItemKind: row ? kindOf(row) : undefined,
    filesUri: row?.entry.uri,
    filesSelection: row
      ? row.root
        ? row.entry.name
        : row.entry.uri.replace(/^file:\/\/\//, "")
      : undefined,
  });
}

type TreeProps = RenderProps<{ roots?: { uri: string; name: string }[] }>;

export function FilesTreeView({ props, emit }: TreeProps) {
  const state = useExplorer();
  const panel = usePanel();
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    void startExplorer();
  }, []);
  const rootNames = new Map<string, EntryInfo>(
    (props.roots ?? []).map((r) => [
      r.uri,
      { uri: r.uri, name: r.name, kind: "directory", size: 0, mtime: 0 },
    ]),
  );
  const all = rowsOf(state, rootNames);
  /** The rows the keys move through: entries, not the reasons under unavailable mounts. */
  const rows = all.filter((r) => !r.reason);
  const selectedRow = rows.find((r) => r.entry.uri === state.selected);

  // The selection moves the panel's context (the status bar), and keeps the row in view.
  useEffect(() => {
    describeItem(panel, selectedRow);
    if (state.selected)
      list.current
        ?.querySelector(`[data-uri="${CSS.escape(state.selected)}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [panel, state.selected, selectedRow?.entry.uri, selectedRow?.open]);

  const unavailable = (row: Row | undefined) => row?.root && row.mount?.status === "unavailable";

  const activate = (row: Row) => {
    if (unavailable(row)) return;
    if (row.entry.kind === "directory") void toggle(row.entry.uri);
    else emit("open", { uri: row.entry.uri });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = rows.findIndex((r) => r.entry.uri === state.selected);
    const row = rows[index];
    const move = (to: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      if (next) select(next.entry.uri);
    };
    switch (event.key) {
      case "ArrowDown":
        move(index + 1);
        break;
      case "ArrowUp":
        move(index < 0 ? rows.length - 1 : index - 1);
        break;
      case "Home":
        move(0);
        break;
      case "End":
        move(rows.length - 1);
        break;
      case "ArrowRight":
        if (row?.entry.kind === "directory" && !unavailable(row)) {
          if (!row.open) void expand(row.entry.uri);
          else move(index + 1);
        }
        break;
      case "ArrowLeft":
        if (row?.open) collapse(row.entry.uri);
        else if (row && !row.root) select(parentOf(row.entry.uri));
        break;
      case "Enter":
        if (row) activate(row);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const onRowContextMenu = (row: Row) => () => {
    select(row.entry.uri);
    describeItem(panel, row);
  };

  // A right click on the free space below the rows is about the first mount.
  const onBackgroundContextMenu = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("[data-uri]")) return;
    const first = rows.find((r) => r.root);
    if (!first) return;
    select(first.entry.uri);
    describeItem(panel, first);
  };

  const dropFolder = (row: Row) =>
    row.entry.kind === "directory" ? row.entry.uri : parentOf(row.entry.uri);

  const onDragStart = (row: Row) => (event: DragEvent) => {
    setDragData(event.dataTransfer, [row.entry.uri]);
    select(row.entry.uri);
    setSelectionSource(undefined);
  };

  const onDragOver = (row: Row) => (event: DragEvent) => {
    if (!isFilesDrag(event.dataTransfer) || unavailable(row)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = modifierOp(event) ?? "move";
    setDropTarget(dropFolder(row));
  };

  /** A drop on a folder: the drop dialog (the keys held preselect Copy or Move). */
  const drop = (event: DragEvent, to: string | undefined) => {
    const from = dragUris(event.dataTransfer);
    setDropTarget(undefined);
    if (from.length === 0 || !to) return;
    event.preventDefault();
    event.stopPropagation();
    if (from.every((uri) => parentOf(uri) === to)) return;
    void dropEntries(from, to, modifierOp(event));
  };

  const onDrop = (row: Row) => (event: DragEvent) => {
    if (unavailable(row)) return setDropTarget(undefined);
    drop(event, dropFolder(row));
  };

  return (
    <div
      ref={list}
      role="tree"
      aria-label={t("tree.label", {}, "Files")}
      tabIndex={0}
      data-testid="files-tree"
      data-files-drop=""
      className="files-tree flex min-h-full flex-col py-0.5 text-[13px] outline-none select-none"
      onKeyDown={onKeyDown}
      onPointerDown={() => setSelectionSource(undefined)}
      onFocus={() => setSelectionSource(undefined)}
      onContextMenu={onBackgroundContextMenu}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropTarget(undefined);
      }}
      onDragEnd={() => setDropTarget(undefined)}
    >
      {all.map((row) => {
        const { entry } = row;
        if (row.reason)
          return (
            <div
              key={entry.uri}
              role="note"
              data-testid="files-mount-reason"
              data-mount={row.mount?.id}
              title={row.reason}
              className="files-row flex h-[22px] items-center gap-1 pr-2 whitespace-nowrap text-muted-foreground italic text-xs"
              style={{ paddingLeft: `${4 + row.depth * 12 + 16}px` }}
            >
              <span className="truncate">{row.reason}</span>
            </div>
          );
        const off = unavailable(row);
        const selected = entry.uri === state.selected;
        const dropping =
          state.dropTarget !== undefined &&
          (entry.uri === state.dropTarget || isWithin(entry.uri, state.dropTarget)) &&
          !row.root
            ? true
            : row.root && state.dropTarget === entry.uri;
        const cut =
          state.clipboard?.mode === "cut" &&
          state.clipboard.uris.some((uri) => isWithin(entry.uri, uri));
        const error = state.errors.get(entry.uri);
        return (
          // The tree holds the focus and the keys (arrows, Enter) for its rows, as a single-tab-stop
          // tree does; a row takes clicks only.
          // biome-ignore lint/a11y/useFocusableInteractive: the tree is the tab stop
          // biome-ignore lint/a11y/useKeyWithClickEvents: the tree handles the keys
          <div
            key={entry.uri}
            role="treeitem"
            aria-level={row.depth + 1}
            aria-selected={selected}
            aria-expanded={entry.kind === "directory" && !off ? row.open : undefined}
            aria-disabled={off || undefined}
            data-uri={entry.uri}
            data-kind={kindOf(row)}
            data-status={row.root ? (row.mount?.status ?? "ready") : undefined}
            draggable={!row.root}
            title={
              off
                ? row.mount?.reason || t("mount.unavailable", {}, "Unavailable")
                : (error ?? entry.uri)
            }
            className={[
              "files-row flex h-[22px] cursor-pointer items-center gap-1 pr-2 whitespace-nowrap",
              row.root ? "font-semibold uppercase text-[11px] tracking-wide" : "",
              selected ? "bg-primary/15" : "hover:bg-primary/5",
              dropping ? "bg-primary/10" : "",
              cut || off ? "opacity-50" : "",
            ].join(" ")}
            style={{ paddingLeft: `${4 + row.depth * 12}px` }}
            onClick={() => {
              select(entry.uri);
              if (entry.kind === "directory" && !off) void toggle(entry.uri);
              list.current?.focus();
            }}
            onDoubleClick={() => {
              if (entry.kind === "file") emit("open", { uri: entry.uri });
            }}
            onContextMenu={onRowContextMenu(row)}
            onDragStart={onDragStart(row)}
            onDragOver={onDragOver(row)}
            onDrop={onDrop(row)}
          >
            {entry.kind === "directory" && !off ? (
              <Chevron open={row.open} />
            ) : (
              <span className="inline-block w-4 shrink-0" />
            )}
            {row.root ? (
              <MountIcon mount={row.mount} />
            ) : (
              <EntryIcon name={iconName(entry, row.open)} />
            )}
            <span className="truncate">{entry.name}</span>
            {error && <span className="ml-1 truncate text-destructive text-xs">{error}</span>}
          </div>
        );
      })}
      {/* The free space: a drop there goes to the first mount, a right click is about it. */}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: a drop zone, no control */}
      <div
        className="flex-1"
        onDragOver={(event) => {
          if (!isFilesDrag(event.dataTransfer)) return;
          event.preventDefault();
          setDropTarget(explorerState().roots[0]);
        }}
        onDrop={(event) => drop(event, explorerState().roots[0])}
      />
    </div>
  );
}

export default FilesTreeView;
