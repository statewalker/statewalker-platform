// A file panel: one folder, Midnight-Commander style, as the Theia prototype's file panels show it.
// A breadcrumb from the mount root whose ▾ lists each segment's sibling folders (the mounts for
// the first), columns sorted by a click on their header (Name, Size, Modified, Type; folders first
// both ways), a `..` row, a double click or Enter entering a folder or opening a file, Backspace
// going up, a selection extended with Ctrl and Shift, the arrows moving it, and drops taken on a
// folder row, on the background (the folder), on `..` and on a breadcrumb segment. The folder,
// its entries, the sort and the selection are the host's: the panel tells it what the user does.
import {
  basenameOf,
  compareEntries,
  crumbsOf,
  type EntryInfo,
  extensionOf,
  formatDate,
  formatSize,
  parentOf,
  parentWithin,
  SIZE_UNITS,
  type SortColumn,
  type SortState,
  toggleSort,
} from "@statewalker/files.core";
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
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { dragUris, isFilesDrag, modifierOp, setDragData } from "./dnd.js";
import { EntryIcon, iconName } from "./icons.js";
import { englishLabel, type Label } from "./labels.js";
import { querySelectorOfUri } from "./query.js";
import { rowTouch } from "./touch.js";

/** A panel's selection: the selected entries, the row the keys move from, Shift's anchor. */
export interface PanelSelection {
  readonly uris: readonly string[];
  readonly cursor?: string;
  readonly anchor?: string;
}

export interface FilePanelProps {
  /** The folder shown; none yet (the mounts are being read): an empty panel. */
  readonly folder: string | undefined;
  readonly sort: SortState;
  /** The folder's entries (any order); undefined while they are being listed. */
  readonly entries: readonly EntryInfo[] | undefined;
  readonly selection: PanelSelection;
  /** The mount roots (`file:///<id>`, titled): the breadcrumb's first segment and its ▾. */
  readonly mounts: readonly EntryInfo[];
  /** Why the folder could not be listed (a Retry button beside it). */
  readonly error?: string;
  /** A notice above the rows (the folder gone, another one shown). */
  readonly notice?: string;
  /** The interface language, for sizes and dates. */
  readonly locale?: string;
  /** The size units in the interface language (`B`, `KB`, ...). */
  readonly sizeUnits?: readonly string[];
  /** The texts in the interface language; English by default. */
  readonly label?: Label;
  /** A folder entered: a folder row, a breadcrumb segment, a sibling folder. */
  readonly onEnter?: (uri: string) => void;
  /** A file opened (a double click, Enter). */
  readonly onOpen?: (uri: string) => void;
  /** Going up (the `..` row, Backspace) to `uri`. */
  readonly onGoUp?: (uri: string) => void;
  readonly onSortChange?: (sort: SortState) => void;
  readonly onSelectionChange?: (selection: PanelSelection) => void;
  /**
   * A right click, before the host's menu: on an entry (`uri`, with the selection it acts on), or
   * on `..` or the background (undefined, nothing selected).
   */
  readonly onContextMenu?: (uri: string | undefined, uris: readonly string[]) => void;
  /** Entries dropped on a folder; `op` is what the keys held preselect, if any. */
  readonly onDrop?: (target: string, uris: string[], op: "copy" | "move" | undefined) => void;
  /** Retry listing the folder after an error. */
  readonly onRetry?: () => void;
  /** The panel took a pointer press or the focus. */
  readonly onActivate?: () => void;
  /** A folder's entries, for a breadcrumb segment's sibling folders (the ▾). */
  readonly listFolder?: (uri: string) => Promise<readonly EntryInfo[]>;
}

const COLUMNS: readonly { id: SortColumn; key: string; english: string }[] = [
  { id: "name", key: "panel.column.name", english: "Name" },
  { id: "size", key: "panel.column.size", english: "Size" },
  { id: "modified", key: "panel.column.modified", english: "Modified" },
  { id: "type", key: "panel.column.type", english: "Type" },
];

/**
 * The rows' columns; in a narrow panel (under 28rem, a phone) the name and the size only, the
 * modified date and the type hidden (`NARROW_HIDDEN`).
 */
const GRID =
  "grid grid-cols-[minmax(0,1fr)_4.5rem_7.5rem_3.5rem] @max-md:grid-cols-[minmax(0,1fr)_4.5rem] items-center gap-x-2";
const NARROW_HIDDEN = "@max-md:hidden";
const narrowHidden = (column: SortColumn) =>
  column === "modified" || column === "type" ? NARROW_HIDDEN : "";

/** A row's type column: the extension, "Folder" for a folder. */
const typeOf = (entry: EntryInfo, label: Label) =>
  entry.kind === "directory"
    ? label("panel.type.folder", {}, "Folder")
    : extensionOf(entry.name).slice(1).toUpperCase() || label("panel.type.file", {}, "File");

export function FilePanel(props: FilePanelProps) {
  const { folder, sort, entries, selection } = props;
  const label = props.label ?? englishLabel;
  const locale = props.locale ?? "en";
  const selected = selection.uris;
  const { cursor, anchor } = selection;
  const [dropTarget, setDropTarget] = useState<string>();
  const body = useRef<HTMLDivElement>(null);
  const [touch] = useState(rowTouch);

  const sorted = useMemo(
    () => (entries ? [...entries].sort(compareEntries(sort)) : []),
    [entries, sort],
  );
  const up = folder ? parentWithin(folder) : undefined;
  /** Every row's URI, `..` first: what the keys move over. */
  const order = useMemo(() => [...(up ? [up] : []), ...sorted.map((e) => e.uri)], [up, sorted]);
  const byUri = useMemo(() => new Map(sorted.map((e) => [e.uri, e])), [sorted]);

  // Keep the cursor's row in view.
  useEffect(() => {
    if (cursor)
      body.current?.querySelector(querySelectorOfUri(cursor))?.scrollIntoView?.({
        block: "nearest",
      });
  }, [cursor]);

  const change = (next: PanelSelection) => props.onSelectionChange?.(next);

  const open = (uri: string) => {
    if (uri === up) return props.onGoUp?.(uri);
    const entry = byUri.get(uri);
    if (!entry) return;
    if (entry.kind === "directory") props.onEnter?.(entry.uri);
    else props.onOpen?.(entry.uri);
  };

  const range = (from: string, to: string) => {
    const files = order.filter((u) => u !== up);
    const a = files.indexOf(from);
    const b = files.indexOf(to);
    if (a < 0 || b < 0) return [to].filter((u) => u !== up);
    return files.slice(Math.min(a, b), Math.max(a, b) + 1);
  };

  const pick = (uri: string, event: { ctrlKey: boolean; metaKey: boolean; shiftKey: boolean }) => {
    props.onActivate?.();
    if (uri === up) return change({ uris: [], cursor: uri, ...(anchor ? { anchor } : {}) });
    if (event.shiftKey && anchor) change({ uris: range(anchor, uri), cursor: uri, anchor });
    else if (event.ctrlKey || event.metaKey)
      change({
        uris: selected.includes(uri) ? selected.filter((u) => u !== uri) : [...selected, uri],
        cursor: uri,
        anchor: uri,
      });
    else change({ uris: [uri], cursor: uri, anchor: uri });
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
        if (up) props.onGoUp?.(up);
        break;
      case "a":
        if (!(event.ctrlKey || event.metaKey)) return;
        change({ ...selection, uris: order.filter((u) => u !== up) });
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  // --- Drag and drop ---------------------------------------------------------------------------

  const onDragStart = (uri: string) => (event: DragEvent) => {
    const uris = selected.includes(uri) ? selected : [uri];
    if (!selected.includes(uri)) change({ uris: [uri], cursor: uri, anchor: uri });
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
    props.onDrop?.(target, from, modifierOp(event));
  };

  /** The row a right click or a long press is on: selected (unless it already is) and told. */
  const pressRow = (uri: string) => {
    props.onActivate?.();
    if (uri === up) {
      change({ uris: [], ...(anchor ? { anchor } : {}) });
      props.onContextMenu?.(undefined, []);
      return;
    }
    const uris = selected.includes(uri) ? selected : [uri];
    change({ uris, cursor: uri, anchor: selected.includes(uri) ? anchor : uri });
    props.onContextMenu?.(uri, uris);
    body.current?.focus();
  };
  const onRowContextMenu = (uri: string) => () => pressRow(uri);

  const onBackgroundContextMenu = (event: MouseEvent) => {
    props.onActivate?.();
    if ((event.target as HTMLElement).closest("[data-uri]")) return;
    change({ uris: [], ...(anchor ? { anchor } : {}) });
    props.onContextMenu?.(undefined, []);
  };

  const rowClass = (uri: string, isSelected: boolean) =>
    [
      `${GRID} files-panel-row h-[22px] pointer-coarse:h-11 cursor-pointer px-2 whitespace-nowrap`,
      isSelected ? "bg-primary/15" : "hover:bg-primary/5",
      dropTarget === uri ? "bg-primary/20 outline outline-1 -outline-offset-1 outline-primary" : "",
      cursor === uri ? "files-panel-cursor" : "",
    ].join(" ");

  return (
    <div
      data-testid="files-panel"
      data-files-drop=""
      data-folder={folder}
      className="files-panel @container flex h-full min-h-0 flex-col bg-background text-[13px] pointer-coarse:text-sm text-foreground"
      onPointerDownCapture={() => props.onActivate?.()}
      onFocusCapture={() => props.onActivate?.()}
    >
      <Breadcrumb
        folder={folder}
        mounts={props.mounts}
        dropTarget={dropTarget}
        label={label}
        onNavigate={(uri) => props.onEnter?.(uri)}
        listFolder={props.listFolder}
        onDragOver={over}
        onDrop={drop}
        onDragLeave={() => setDropTarget(undefined)}
      />
      {props.notice && (
        <div role="status" className="border-b bg-muted px-2 py-1 text-xs text-muted-foreground">
          {props.notice}
        </div>
      )}
      {/* biome-ignore lint/a11y/useSemanticElements: an ARIA table over the rows, as in Theia */}
      <div
        role="table"
        aria-label={label("panel.table", {}, "Files")}
        className="flex min-h-0 flex-1 flex-col"
      >
        {/* biome-ignore lint/a11y/useFocusableInteractive: the headers' buttons take the focus */}
        <div
          role="row"
          className={`${GRID} h-6 pointer-coarse:h-11 border-b px-2 text-xs text-muted-foreground`}
        >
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
              className={`${column.id === "name" ? "" : "text-right"} ${narrowHidden(column.id)}`}
            >
              <button
                type="button"
                className="inline-flex items-center gap-1 hover:text-foreground"
                onClick={() => props.onSortChange?.(toggleSort(sort, column.id))}
              >
                {label(column.key, {}, column.english)}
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
          aria-label={label("panel.entries", {}, "Entries")}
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
            if (!(event.target as HTMLElement).closest("[data-uri]") && event.button === 0)
              change({ uris: [], ...(anchor ? { anchor } : {}) });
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
              onClick={(event) => {
                pick(up, event);
                if (touch.tapped()) open(up);
              }}
              onDoubleClick={() => open(up)}
              onContextMenu={onRowContextMenu(up)}
              {...touch.row(() => pressRow(up))}
              onDragOver={over(up)}
              onDrop={drop(up)}
            >
              <span role="cell" className="flex items-center gap-1">
                <CornerLeftUp aria-hidden className="size-4 shrink-0 text-muted-foreground" />
                ..
              </span>
              <span role="cell" />
              <span role="cell" className={NARROW_HIDDEN} />
              <span role="cell" className={NARROW_HIDDEN} />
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
                onClick={(event) => {
                  pick(entry.uri, event);
                  if (touch.tapped()) open(entry.uri);
                }}
                onDoubleClick={() => open(entry.uri)}
                onContextMenu={onRowContextMenu(entry.uri)}
                {...touch.row(() => pressRow(entry.uri))}
                onDragStart={onDragStart(entry.uri)}
                onDragEnd={() => setDropTarget(undefined)}
                {...(folderRow ? { onDragOver: over(entry.uri), onDrop: drop(entry.uri) } : {})}
              >
                <span role="cell" className="flex min-w-0 items-center gap-1">
                  <EntryIcon name={iconName(entry)} />
                  <span className="truncate">{entry.name}</span>
                </span>
                <span role="cell" className="text-right text-muted-foreground tabular-nums">
                  {folderRow ? "" : formatSize(entry.size, locale, props.sizeUnits ?? SIZE_UNITS)}
                </span>
                <span
                  role="cell"
                  className={`text-right text-muted-foreground tabular-nums ${NARROW_HIDDEN}`}
                >
                  {formatDate(entry.mtime, locale)}
                </span>
                <span
                  role="cell"
                  className={`truncate text-right text-muted-foreground ${NARROW_HIDDEN}`}
                >
                  {typeOf(entry, label)}
                </span>
              </div>
            );
          })}
          {props.error && (
            <div role="alert" className="flex items-center gap-2 p-2 text-destructive">
              {label(
                "panel.unavailable",
                { name: basenameOf(folder ?? ""), error: props.error },
                "“{name}” is not available: {error}",
              )}
              <button
                type="button"
                className="rounded border px-2 text-foreground hover:bg-accent"
                onClick={() => props.onRetry?.()}
              >
                {label("panel.retry", {}, "Retry")}
              </button>
            </div>
          )}
          {entries && entries.length === 0 && !props.error && (
            <div className="p-2 text-muted-foreground">
              {label("panel.empty", {}, "This folder is empty.")}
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
  readonly label: Label;
  readonly onNavigate: (uri: string) => void;
  readonly listFolder: ((uri: string) => Promise<readonly EntryInfo[]>) | undefined;
  readonly onDragOver: (target: string) => (event: DragEvent) => void;
  readonly onDrop: (target: string) => (event: DragEvent) => void;
  readonly onDragLeave: () => void;
}

/** The breadcrumb: each segment navigates, its ▾ lists its sibling folders, each takes drops. */
function Breadcrumb(props: BreadcrumbProps) {
  const { folder, mounts, label } = props;
  if (!folder) return <div className="h-7 pointer-coarse:h-11 border-b" />;
  const crumbs = crumbsOf(folder);
  return (
    <nav
      aria-label={label("panel.breadcrumb", {}, "Folder")}
      data-files-drop=""
      className="flex h-7 pointer-coarse:h-11 shrink-0 items-center gap-0.5 overflow-x-auto border-b px-1 text-xs pointer-coarse:text-sm"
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
              className={`rounded px-1 py-0.5 pointer-coarse:h-11 pointer-coarse:px-2 hover:bg-accent ${last ? "font-semibold" : ""}`}
              onClick={() => props.onNavigate(uri)}
            >
              {name}
            </button>
            <Siblings
              uri={uri}
              root={i === 0}
              mounts={mounts}
              label={label}
              listFolder={props.listFolder}
              onNavigate={props.onNavigate}
            />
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
  label: Label;
  listFolder: ((uri: string) => Promise<readonly EntryInfo[]>) | undefined;
  onNavigate: (uri: string) => void;
}) {
  const { label } = props;
  const [siblings, setSiblings] = useState<readonly EntryInfo[]>();
  const load = async () => {
    if (props.root) return setSiblings(props.mounts);
    try {
      const listed = (await props.listFolder?.(parentOf(props.uri))) ?? [];
      setSiblings(listed.filter((e) => e.kind === "directory"));
    } catch {
      setSiblings([]);
    }
  };
  return (
    <DropdownMenu onOpenChange={(open) => open && void load()}>
      <DropdownMenuTrigger
        aria-label={label(
          "panel.siblings",
          { name: basenameOf(props.uri) || props.uri },
          "Folders beside {name}",
        )}
        className="rounded px-0.5 py-0.5 pointer-coarse:h-11 pointer-coarse:px-2 text-muted-foreground hover:bg-accent hover:text-foreground"
      >
        <ChevronDown aria-hidden className="size-3" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-80 overflow-auto">
        {siblings === undefined ? (
          <DropdownMenuItem disabled>{label("loading", {}, "Loading…")}</DropdownMenuItem>
        ) : siblings.length === 0 ? (
          <DropdownMenuItem disabled>
            {label("panel.no-folders", {}, "No folders")}
          </DropdownMenuItem>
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
