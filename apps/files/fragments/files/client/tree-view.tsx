// The FilesTree catalog component's view: the mounts as roots, folders expanded on click, file
// icons by type, a selection moved with the arrow keys, Enter or a double click opening a file
// (its `open` event, routed by system.a2ui to `org.statewalker.files/open`), drag and drop moving
// an entry into a folder (its `move` event, to `org.statewalker.files/move`), and a right click
// describing the item under the pointer on the Explorer's panel (`filesItemKind`), so the
// workbench's `view/context` menu shows that item's commands.
import type { RenderProps } from "@statewalker/system.a2ui";
import { type DragEvent, type KeyboardEvent, type MouseEvent, useEffect, useRef } from "react";
import { Chevron, EntryIcon, iconName } from "./icons.js";
import { type EntryInfo, isWithin, parentOf } from "./model.js";
import { usePanel, type ViewPanel } from "./panel.js";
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

/** The drag's data type: the dragged entry's URI. */
const DRAG_TYPE = "application/x-statewalker-file";

interface Row {
  readonly entry: EntryInfo;
  readonly depth: number;
  readonly root: boolean;
  readonly open: boolean;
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
  for (const uri of state.roots) {
    const entry = rootNames.get(uri) ?? {
      uri,
      name: uri.slice("file:///".length),
      kind: "directory" as const,
      size: 0,
      mtime: 0,
    };
    const open = state.expanded.has(uri);
    rows.push({ entry, depth: 0, root: true, open });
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
  const rows = rowsOf(state, rootNames);
  const selectedRow = rows.find((r) => r.entry.uri === state.selected);

  // The selection moves the panel's context (the status bar), and keeps the row in view. With
  // nothing selected the first mount is described: the workbench offers the context menu only
  // while it has entries for the panel's context, so `filesItemKind` is never left unset.
  const describedRow = selectedRow ?? rows.find((r) => r.root);
  useEffect(() => {
    describeItem(panel, describedRow);
    if (state.selected)
      list.current
        ?.querySelector(`[data-uri="${CSS.escape(state.selected)}"]`)
        ?.scrollIntoView({ block: "nearest" });
  }, [panel, state.selected, describedRow?.entry.uri, describedRow?.open]);

  // The dock activates a panel when focus enters it. The tree may still hold the focus from
  // before the workbench made another panel active (a moved file's tab): then no focus enters on
  // a click, so let it go and take it back once the dock has seen it leave (its focus tracker
  // settles a blur in a timeout). (`panel.isActive()` cannot tell: the workbench's model and the
  // dock disagree there.)
  const focusTree = () => {
    const tree = list.current;
    if (!tree) return;
    const group = tree.closest(".dv-groupview");
    if (document.activeElement === tree && group && !group.classList.contains("dv-active-group")) {
      tree.blur();
      setTimeout(() => tree.focus());
    } else tree.focus();
  };

  const activate = (row: Row) => {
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
        if (row?.entry.kind === "directory") {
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
    event.dataTransfer.setData(DRAG_TYPE, row.entry.uri);
    event.dataTransfer.setData("text/plain", row.entry.uri);
    event.dataTransfer.effectAllowed = "move";
    select(row.entry.uri);
  };

  const onDragOver = (row: Row) => (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    setDropTarget(dropFolder(row));
  };

  const onDrop = (row: Row) => (event: DragEvent) => {
    const from = event.dataTransfer.getData(DRAG_TYPE);
    setDropTarget(undefined);
    if (!from) return;
    event.preventDefault();
    const to = dropFolder(row);
    if (parentOf(from) === to || isWithin(to, from)) return;
    emit("move", { from, to });
  };

  return (
    <div
      ref={list}
      role="tree"
      aria-label="Files"
      tabIndex={0}
      data-testid="files-tree"
      className="files-tree flex min-h-full flex-col py-0.5 text-[13px] outline-none select-none"
      onKeyDown={onKeyDown}
      onContextMenu={onBackgroundContextMenu}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          setDropTarget(undefined);
      }}
      onDragEnd={() => setDropTarget(undefined)}
    >
      {rows.map((row) => {
        const { entry } = row;
        const selected = entry.uri === state.selected;
        const dropping =
          state.dropTarget !== undefined &&
          (entry.uri === state.dropTarget || isWithin(entry.uri, state.dropTarget)) &&
          !row.root
            ? true
            : row.root && state.dropTarget === entry.uri;
        const cut = state.clipboard?.mode === "cut" && isWithin(entry.uri, state.clipboard.uri);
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
            aria-expanded={entry.kind === "directory" ? row.open : undefined}
            data-uri={entry.uri}
            data-kind={kindOf(row)}
            draggable={!row.root}
            title={error ?? entry.uri}
            className={[
              "files-row flex h-[22px] cursor-pointer items-center gap-1 pr-2 whitespace-nowrap",
              row.root ? "font-semibold uppercase text-[11px] tracking-wide" : "",
              selected ? "bg-accent text-accent-foreground" : "hover:bg-muted",
              dropping ? "bg-primary/10" : "",
              cut ? "opacity-50" : "",
            ].join(" ")}
            style={{ paddingLeft: `${4 + row.depth * 12}px` }}
            onClick={() => {
              select(entry.uri);
              if (entry.kind === "directory") void toggle(entry.uri);
              focusTree();
            }}
            onDoubleClick={() => {
              if (entry.kind === "file") emit("open", { uri: entry.uri });
            }}
            onContextMenu={onRowContextMenu(row)}
            onDragStart={onDragStart(row)}
            onDragOver={onDragOver(row)}
            onDrop={onDrop(row)}
          >
            {entry.kind === "directory" ? (
              <Chevron open={row.open} />
            ) : (
              <span className="inline-block w-4 shrink-0" />
            )}
            {!row.root && <EntryIcon name={iconName(entry, row.open)} />}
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
          if (!event.dataTransfer.types.includes(DRAG_TYPE)) return;
          event.preventDefault();
          setDropTarget(explorerState().roots[0]);
        }}
        onDrop={(event) => {
          const from = event.dataTransfer.getData(DRAG_TYPE);
          const to = explorerState().roots[0];
          setDropTarget(undefined);
          if (!from || !to || parentOf(from) === to) return;
          event.preventDefault();
          emit("move", { from, to });
        }}
      />
    </div>
  );
}

export default FilesTreeView;
