// The explorer's tree over an `ExplorerModel` (@statewalker/files.core): the mounts as roots,
// folders expanded on click, file icons by type, a selection moved with the arrow keys, Enter or a
// double click opening a file (`onOpen`), entries dragged onto a folder (from the tree or a file
// panel) handed to `onDrop` with the operation the keys held preselect, and a right click telling
// `onContextMenu` which item is under the pointer (before the host shows its menu). On a touch
// screen a tap on a file opens it, a long press selects its row and tells `onContextMenu` before
// the host's menu opens, and rows are 44 px tall (`pointer-coarse`).
import {
  type EntryInfo,
  type ExplorerModel,
  type ExplorerState,
  isWithin,
  type MountInfo,
  parentOf,
} from "@statewalker/files.core";
import {
  type DragEvent,
  type KeyboardEvent,
  type MouseEvent,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { dragUris, isFilesDrag, modifierOp, setDragData } from "./dnd.js";
import { Chevron, EntryIcon, iconName, MountIcon } from "./icons.js";
import { englishLabel, type Label } from "./labels.js";
import { querySelectorOfUri } from "./query.js";
import { rowTouch } from "./touch.js";

/** What a tree row is: a mount's root, a folder or a file. */
export type FilesTreeItemKind = "root" | "folder" | "file";

/** A tree row as the callbacks see it. */
export interface FilesTreeItem {
  readonly uri: string;
  readonly kind: FilesTreeItemKind;
  /** The name shown (a root's: its mount's title). */
  readonly name: string;
}

export interface FilesTreeProps {
  /** The explorer's state and actions; the tree starts it when it mounts. */
  readonly model: ExplorerModel;
  /** The roots' names (the mounts' titles in the interface language), by URI. */
  readonly rootNames?: readonly { readonly uri: string; readonly name: string }[];
  /** A file opened (Enter, a double click). */
  readonly onOpen?: (uri: string) => void;
  /** A right click on an item (on the free space: the first root), before the host's menu. */
  readonly onContextMenu?: (item: FilesTreeItem) => void;
  /** The selected item changed (or its folder opened or closed); undefined: none. */
  readonly onSelectionChange?: (item: FilesTreeItem | undefined) => void;
  /** Entries dropped on a folder; `op` is what the keys held preselect, if any. */
  readonly onDrop?: (target: string, uris: string[], op: "copy" | "move" | undefined) => void;
  /** An entry's drag started (the tree sets the drag data and selects it). */
  readonly onDragStart?: (uri: string) => void;
  /** The tree took a pointer press or the focus. */
  readonly onActivate?: () => void;
  /** The texts in the interface language; English by default. */
  readonly label?: Label;
}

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
function rowsOf(state: ExplorerState, rootNames: ReadonlyMap<string, string>, label: Label): Row[] {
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
    const name =
      rootNames.get(uri) ??
      (mount
        ? mount.contributor
          ? mount.title
          : label(`mounts.${mount.id}`, {}, mount.title)
        : uri.slice("file:///".length));
    const entry: EntryInfo = { uri, name, kind: "directory", size: 0, mtime: 0 };
    if (mount && mount.status !== "ready") {
      // Greyed, closed, and the reason under it in place of children.
      rows.push({ entry, depth: 0, root: true, open: false, mount });
      rows.push({
        entry: { ...entry, uri: `${uri}#unavailable`, name: "" },
        depth: 1,
        root: false,
        open: false,
        mount,
        reason: mount.reason || label("mount.unavailable", {}, "Unavailable"),
      });
      continue;
    }
    const open = state.expanded.has(uri);
    rows.push({ entry, depth: 0, root: true, open, ...(mount ? { mount } : {}) });
    if (open) walk(uri, 1);
  }
  return rows;
}

const kindOf = (row: Row): FilesTreeItemKind =>
  row.root ? "root" : row.entry.kind === "directory" ? "folder" : "file";

const itemOf = (row: Row): FilesTreeItem => ({
  uri: row.entry.uri,
  kind: kindOf(row),
  name: row.entry.name,
});

export function FilesTree(props: FilesTreeProps) {
  const { model } = props;
  const label = props.label ?? englishLabel;
  const state = useSyncExternalStore(model.observe, model.getState, model.getState);
  const list = useRef<HTMLDivElement>(null);
  const [touch] = useState(rowTouch);
  // The latest callbacks, so effects do not run again when a parent passes new closures.
  const callbacks = useRef(props);
  callbacks.current = props;
  useEffect(() => {
    void model.start();
  }, [model]);
  const rootNames = new Map((props.rootNames ?? []).map((r) => [r.uri, r.name]));
  const all = rowsOf(state, rootNames, label);
  /** The rows the keys move through: entries, not the reasons under unavailable mounts. */
  const rows = all.filter((r) => !r.reason);
  const selectedRow = rows.find((r) => r.entry.uri === state.selected);

  // The selection is told to the host (its context, the status bar), and its row kept in view.
  useEffect(() => {
    callbacks.current.onSelectionChange?.(selectedRow ? itemOf(selectedRow) : undefined);
    if (state.selected)
      list.current?.querySelector(querySelectorOfUri(state.selected))?.scrollIntoView?.({
        block: "nearest",
      });
  }, [state.selected, selectedRow?.entry.uri, selectedRow?.entry.name, selectedRow?.open]);

  const unavailable = (row: Row | undefined) => row?.root && row.mount?.status === "unavailable";

  const activate = (row: Row) => {
    if (unavailable(row)) return;
    if (row.entry.kind === "directory") void model.toggle(row.entry.uri);
    else props.onOpen?.(row.entry.uri);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const index = rows.findIndex((r) => r.entry.uri === state.selected);
    const row = rows[index];
    const move = (to: number) => {
      const next = rows[Math.max(0, Math.min(rows.length - 1, to))];
      if (next) model.select(next.entry.uri);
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
          if (!row.open) void model.expand(row.entry.uri);
          else move(index + 1);
        }
        break;
      case "ArrowLeft":
        if (row?.open) model.collapse(row.entry.uri);
        else if (row && !row.root) model.select(parentOf(row.entry.uri));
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
    model.select(row.entry.uri);
    props.onContextMenu?.(itemOf(row));
  };

  // A right click on the free space below the rows is about the first mount.
  const onBackgroundContextMenu = (event: MouseEvent) => {
    if ((event.target as HTMLElement).closest("[data-uri]")) return;
    const first = rows.find((r) => r.root);
    if (!first) return;
    model.select(first.entry.uri);
    props.onContextMenu?.(itemOf(first));
  };

  const dropFolder = (row: Row) =>
    row.entry.kind === "directory" ? row.entry.uri : parentOf(row.entry.uri);

  const onDragStart = (row: Row) => (event: DragEvent) => {
    setDragData(event.dataTransfer, [row.entry.uri]);
    model.select(row.entry.uri);
    props.onDragStart?.(row.entry.uri);
  };

  const onDragOver = (row: Row) => (event: DragEvent) => {
    if (!isFilesDrag(event.dataTransfer) || unavailable(row)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = modifierOp(event) ?? "move";
    model.setDropTarget(dropFolder(row));
  };

  /** A drop on a folder: handed on (the keys held preselect Copy or Move). */
  const drop = (event: DragEvent, to: string | undefined) => {
    const from = dragUris(event.dataTransfer);
    model.setDropTarget(undefined);
    if (from.length === 0 || !to) return;
    event.preventDefault();
    event.stopPropagation();
    if (from.every((uri) => parentOf(uri) === to)) return;
    props.onDrop?.(to, from, modifierOp(event));
  };

  const onDrop = (row: Row) => (event: DragEvent) => {
    if (unavailable(row)) return model.setDropTarget(undefined);
    drop(event, dropFolder(row));
  };

  return (
    <div
      ref={list}
      role="tree"
      aria-label={label("tree.label", {}, "Files")}
      tabIndex={0}
      data-testid="files-tree"
      data-files-drop=""
      className="files-tree flex min-h-full flex-col py-0.5 text-[13px] outline-none select-none"
      onKeyDown={onKeyDown}
      onPointerDown={() => props.onActivate?.()}
      onFocus={() => props.onActivate?.()}
      onContextMenu={onBackgroundContextMenu}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null))
          model.setDropTarget(undefined);
      }}
      onDragEnd={() => model.setDropTarget(undefined)}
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
              className="files-row flex h-[22px] pointer-coarse:h-11 items-center gap-1 pr-2 whitespace-nowrap text-muted-foreground italic text-xs"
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
                ? row.mount?.reason || label("mount.unavailable", {}, "Unavailable")
                : (error ?? entry.uri)
            }
            className={[
              "files-row flex h-[22px] pointer-coarse:h-11 cursor-pointer items-center gap-1 pr-2 whitespace-nowrap",
              row.root ? "font-semibold uppercase text-[11px] tracking-wide" : "",
              selected ? "bg-primary/15" : "hover:bg-primary/5",
              dropping ? "bg-primary/10" : "",
              cut || off ? "opacity-50" : "",
            ].join(" ")}
            style={{ paddingLeft: `${4 + row.depth * 12}px` }}
            onClick={() => {
              model.select(entry.uri);
              if (entry.kind === "directory" && !off) void model.toggle(entry.uri);
              else if (entry.kind === "file" && touch.tapped()) props.onOpen?.(entry.uri);
              list.current?.focus();
            }}
            {...touch.row(onRowContextMenu(row))}
            onDoubleClick={() => {
              if (entry.kind === "file") props.onOpen?.(entry.uri);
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
          model.setDropTarget(model.getState().roots[0]);
        }}
        onDrop={(event) => drop(event, model.getState().roots[0])}
      />
    </div>
  );
}
