// PROTOTYPE: the page's components for the explorer fragment's view objects, in shadcn/ui on
// Tailwind. Each draws its view object's data model and sends back the object's
// actions; none runs a command itself:
//
//   FilesTree    an explorer's tree, windowed: only the rows on screen are drawn, and only a
//                window of the whole tree is sent; a row is a root, a folder (a chevron) or a
//                file: click, right-click (the context menu of the object's `/menu`), drag, drop
//                onto a folder
//   MountsTable  the mounts, in the settings dialog: each configured, reconnected and unmounted, and
//                a button for each kind of storage to mount; the forms are the runtime's
//   FilePanel    a file panel: breadcrumb, columns sorted by a click, `..`, Ctrl/Shift-click to
//                select several, double click or Enter to open, Backspace to go up, drag and drop
//   FilePane     one of the two panes: this page's own list, drawn as a file panel, whose files open
//                over the opposite pane
//
// Source: statewalker-platform packages/files.view.react (FilesTree, FilePanel), as apps/files
// shows them. The tree is the kit's Tree (statewalker-platform#208) in its focus="tree" mode: the
// runtime holds the whole tree, its keys and its rows' states. No column resizing.

import { connectionViewOf } from "@statewalker/core.sdk/views";
import {
  closeOpposite,
  dragProps,
  goOpposite,
  type MenuItem,
  menuEntries,
  openOpposite,
  pickOn,
  runCommand,
  runOn,
  showOpposite,
  TitleTools,
  useAllowed,
  useCoarse,
  useContextMenu,
  useDrop,
  useInstanceState,
  useModel,
  useNarrow,
  useT,
} from "@statewalker/core.shell.browser";
import { RUNTIME, runPageItem } from "@statewalker/core.shell.browser/connection";
import {
  Button,
  cn,
  fileIconName,
  Icon,
  inlineKey,
  TreeItem as KitTreeItem,
  PointMenu,
  type PointMenuEntry,
  Toolbar,
  ToolbarButton,
  Tree,
} from "@statewalker/core.ui.view-shadcn";
import {
  ConfigureMount,
  CopyTo,
  MountStorage,
  MoveTo,
  OpenResource,
  Reconnect,
} from "@statewalker/system.files/api";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { oppositePane } from "../src/api.js";
import { takeFiles } from "./drop-files.js";
import {
  columnsOf,
  leastOf,
  nameTone,
  offeredFor,
  RowInfo,
  useFileInfo,
  useFileInfoPanel,
  useStatusMenu,
} from "./file-info.js";
import { columnsFitting, fitting, givenUp, useRoom, widthOf } from "./room.js";
import { Thumbnail } from "./thumbnails.js";
import { type LongPress, longPress } from "./touch.js";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
const str = (v: unknown) => (v === undefined || v === null ? "" : String(v));

/** A row's height: on a phone or a touch screen a 44 px tap target (the list is positioned by it). */
const ROW = { desktop: 28, phone: 44 };
/** Rows drawn beyond the visible ones, and asked for beyond them. */
const OVERSCAN = { draw: 10, ask: 120 };
/** The longest one ask for rows holds up the next (ms): its answer may never come. */
const ASK_WAIT = 3000;

/** The nearest ancestor that scrolls: the panel, or on phones the page's stack. */
function scrollParent(el: HTMLElement): HTMLElement {
  for (let p = el.parentElement; p; p = p.parentElement)
    if (/(auto|scroll)/.test(getComputedStyle(p).overflowY)) return p;
  return document.scrollingElement as HTMLElement;
}

/** What a page does with a mount: opened anew (a picked folder's access is asked first, in this
 * click), or its form. */
const mountActs = (client: ComponentProps["client"], surfaceId: string, uri: string) => ({
  reconnect: () => void runPageItem({ command: Reconnect.id, page: "reconnect" }, uri),
  configure: () => runOn(client, surfaceId, "run", { command: ConfigureMount.id, uri }),
});

/** The kinds of storage of the object's `/menu`, as the entries of a Mount button's menu: each
 * shows its form, for the folder `uri` ("" is the top of the tree). */
function storageEntries(p: ComponentProps, model: Json, uri: string): PointMenuEntry[] {
  const items = ((model.menu ?? []) as MenuItem[]).filter((m) => m.command === MountStorage.id);
  return items.map((item) => ({
    label: item.title,
    ...(item.icon ? { icon: item.icon } : {}),
    onSelect: () =>
      runOn(p.client, p.surfaceId, "run", {
        command: item.command,
        ...(uri ? { uri } : {}),
        args: item.args ?? {},
      }),
  }));
}

/** The menu of the Mount buttons, one at a time. */
function useStorageMenu(p: ComponentProps, model: Json) {
  const [open, setOpen] = useState<{ x: number; y: number; uri: string }>();
  return {
    show(e: React.MouseEvent, uri: string) {
      e.stopPropagation();
      const r = e.currentTarget.getBoundingClientRect();
      setOpen({ x: r.left, y: r.bottom + 4, uri });
    },
    element: open ? (
      <PointMenu
        label={str(model.labels?.mount)}
        at={open}
        items={storageEntries(p, model, open.uri)}
        onClose={() => setOpen(undefined)}
      />
    ) : null,
  };
}

/** Why a storage does not answer, with what mends it. */
function StorageError({
  p,
  message,
  mount,
  labels,
}: {
  p: ComponentProps;
  message: string;
  mount: string;
  labels: Json;
}) {
  const act = mountActs(p.client, p.surfaceId, mount);
  const button = (label: string, run: () => void) => (
    <Button
      size="sm"
      variant="outline"
      className="h-6 shrink-0 px-2 text-xs"
      onClick={(e) => {
        e.stopPropagation();
        run();
      }}
    >
      {label}
    </Button>
  );
  return (
    <>
      <Icon name="alert" className="size-3.5 shrink-0" />
      <span className="min-w-0 truncate">{message}</span>
      {button(str(labels.reconnect), act.reconnect)}
      {button(str(labels.configure), act.configure)}
    </>
  );
}

/** This connection's own view of `surfaceId` (its window of rows, statewalker/statewalker-root#909),
 * once its first scroll opened it: the page is sent only its own. */
function useOwnView(client: ComponentProps["client"], surfaceId: string): string | undefined {
  return useSyncExternalStore(
    (changed) => client.onChange(() => changed()),
    () => client.surfaceIds().find((id) => connectionViewOf(id)?.of === surfaceId),
  );
}

/** A row that says something of its folder, and is no entry of it. */
const isNote = (row: Json) => row.kind === "error" || row.kind === "loading";

/** The explorer's cursor and selection: the runtime's (`model`), and what was picked here until the
 * runtime has taken it, so that a click shows at once however far the runtime is. */
function useAhead(model: Json) {
  const [picked, setPicked] = useState<string>();
  const last = useRef(0);
  return {
    selected: picked ?? str(model.selected),
    selection: picked === undefined ? ((model.selection ?? []) as string[]) : [picked],
    pick(uri: string, taken: Promise<unknown>) {
      const mine = ++last.current;
      const done = () => {
        if (last.current === mine) setPicked(undefined);
      };
      setPicked(uri);
      taken.then(done, done);
    },
  };
}

/** What a drag of `uri` takes: the selection it is in, else itself. A storage or a folder that only
 * leads to one stays where it is. */
export function dragged(uri: string, selection: string[], rows: Json[]): string[] {
  if (!selection.includes(uri)) return [uri];
  const fixed = new Set(
    rows.filter((r) => r.kind === "mount" || r.kind === "virtual").map((r) => r.uri),
  );
  return selection.filter((u) => !fixed.has(u));
}

/** The explorer: its row of tools, in the list a breadcrumb (each folder's dropdown lists the
 * folders beside it), and the rows: a list as tall as the whole tree, in its panel's scroll,
 * drawing only the rows the panel shows. The runtime sends a window of rows (`/rows` from
 * `/offset`, of `/total`): first the explorer's own, the same for every tab; when the visible
 * part leaves it, the tree asks for another (`scroll`), which opens this connection's own window
 * (`<explorer>@<client>`, a connection view) and moves it from then on, so two tabs scroll apart.
 * The cursor (the runtime's `/selected`) is scrolled into view when it moves. Keys go to the
 * runtime as actions (it holds the whole tree): arrows move, Shift extends, Space toggles, Enter
 * opens, Left and Right close and open (in the list: up and in), F2 renames in place. */
export function FilesTree(p: ComponentProps) {
  const { client, surfaceId } = p;
  const model = useModel(client, surfaceId);
  const own = useOwnView(client, surfaceId);
  const mine = useModel(client, own ?? surfaceId);
  const held = own ? mine : model;
  const rows: Json[] = held.rows ?? [];
  const total = Number(model.total ?? rows.length);
  const offset = Number(held.offset ?? 0);
  const selectedIndex = Number(model.selectedIndex ?? -1);
  const list = model.mode === "list";
  const labels = model.labels ?? {};
  // a phone's rows, or any touch screen's (a tablet too): the CSS makes rows 44 px there
  const phone = useNarrow();
  const coarse = useCoarse();
  const height = phone || coarse ? ROW.phone : ROW.desktop;
  const box = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState({ first: 0, last: 40 });
  const [editing, setEditing] = useState<string>();
  const asked = useRef("");
  /** The view asked for rows that has not answered yet. */
  const [asking, setAsking] = useState<string>();
  const about = useFileInfoPanel(p, str(model.info));
  const menu = useContextMenu(p, model.info ? offeredFor(model.selection) : undefined, about.own);
  const statuses = useStatusMenu(p);
  const storages = useStorageMenu(p, model);
  const [touch] = useState(longPress);
  const t = useT();
  const act = (name: string, context: Json = {}) => runOn(client, surfaceId, name, context);
  /** `act` for what moves the cursor or the selection: the next key's command is about it. */
  const pick = (name: string, context: Json = {}) => void pickOn(client, surfaceId, name, context);
  const ahead = useAhead(model);
  /** The row `uri` picked alone: marked at once, while the runtime is told. */
  const pickRow = (uri: string, name: string, context: Json) =>
    ahead.pick(uri, pickOn(client, surfaceId, name, context));

  // What the scroll container shows of the list, on scroll and resize.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let parent = scrollParent(el);
    const update = () => {
      const top = el.getBoundingClientRect().top - parent.getBoundingClientRect().top;
      const first = Math.max(0, Math.floor(-top / height));
      const last = first + Math.ceil(parent.clientHeight / height) + 1;
      setShown((s) => (s.first === first && s.last === last ? s : { first, last }));
    };
    update();
    // before the browser paints: a list that scrolls fast would else always show a frame without rows
    const onScroll = () => flushSync(update);
    const resize = new ResizeObserver(() => {
      // drawn in a tab behind another, the list is in no page yet and has no panel around it
      if (parent !== scrollParent(el)) {
        unfollow();
        follow();
      }
      update();
    });
    const follow = () => {
      parent = scrollParent(el);
      parent.addEventListener("scroll", onScroll, { passive: true });
      resize.observe(parent);
    };
    const unfollow = () => {
      parent.removeEventListener("scroll", onScroll);
      resize.unobserve(parent);
    };
    follow();
    // told too when its tab comes to the front
    resize.observe(el);
    return () => {
      unfollow();
      resize.disconnect();
    };
  }, [height]);

  // Another window when the visible rows (and a margin) are not all in the one held.
  // One ask at a time: what was scrolled past meanwhile is not asked for, only where it stops.
  useEffect(() => {
    const of = own ?? surfaceId;
    if (asking === of) return;
    const need = {
      from: Math.max(0, shown.first - OVERSCAN.draw),
      to: Math.min(total, shown.last + OVERSCAN.draw),
    };
    if (need.from >= offset && need.to <= offset + rows.length) return;
    const start = Math.max(0, shown.first - OVERSCAN.ask);
    const count = shown.last - shown.first + 2 * OVERSCAN.ask;
    // where it asks is part of the key: when its own window goes (a reconnect), the explorer
    // is asked again for the same rows; so are the rows held, as another change may take them away
    const key = `${of}:${start}:${count}:${offset}:${rows.length}`;
    if (asked.current === key) return;
    asked.current = key;
    setAsking(of);
    const late = new Promise((r) => setTimeout(r, ASK_WAIT));
    const taken = client.run(of, { name: "scroll", context: { start, count } });
    const done = () => setAsking((now) => (now === of ? undefined : now));
    void Promise.race([taken, late]).then(done, done);
  }, [shown, offset, rows.length, total, client, surfaceId, own, asking]);

  // The cursor, moved by a key or from elsewhere (Reveal, a new file), scrolls into view.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when the cursor moves
  useEffect(() => {
    const el = box.current;
    if (!el || selectedIndex < 0) return;
    if (selectedIndex > shown.first && selectedIndex < shown.last - 2) return;
    const parent = scrollParent(el);
    const top = el.getBoundingClientRect().top - parent.getBoundingClientRect().top;
    parent.scrollTop += top + selectedIndex * height - parent.clientHeight / 3;
  }, [selectedIndex]);

  const cursor = rows.find((r) => r.uri === ahead.selected);
  // files of the computer dropped beside the rows: into the folder shown, else the only storage
  const tops = rows.filter((r) => r.depth === 0 && r.kind !== "up");
  const shownFolder =
    str((list && model.folder) || model.root) ||
    (!list && tops.length === 1 && total <= rows.length ? str(tops[0]?.uri) : "");
  const beside = useDrop(p, shownFolder || undefined, takeFiles(t), true);
  const { selection } = ahead;
  const marked = new Set(selection);
  const page = Math.max(1, shown.last - shown.first - 2);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (editing || e.altKey) return;
    // a row's own button has its keys, and so has a menu, drawn elsewhere in the page
    const target = e.target as Element;
    if (target.closest("button, input") || !e.currentTarget.contains(target)) return;
    const mod = e.ctrlKey || e.metaKey;
    // Left and Right swap under right-to-left (statewalker-root#914)
    const k = inlineKey(e.key, e.currentTarget);
    if (k === "ArrowDown" || k === "ArrowUp") {
      const by = k === "ArrowDown" ? 1 : -1;
      const next = !e.shiftKey && cursor && rows[rows.indexOf(cursor) + by];
      if (next && !isNote(next) && next.kind !== "up")
        pickRow(str(next.uri), "move", { by, extend: false });
      else pick("move", { by, extend: e.shiftKey });
    } else if (k === "PageDown" || k === "PageUp")
      pick("move", { by: k === "PageDown" ? page : -page, extend: e.shiftKey });
    else if (k === "Home" || k === "End")
      pick("move", { by: k === "Home" ? "first" : "last", extend: e.shiftKey });
    else if (k === "ArrowRight") pick("right");
    else if (k === "ArrowLeft" || (k === "Backspace" && list)) pick("left");
    else if (k === " ") pick("toggle");
    // the file it opens takes the keys, as one opened from a menu does
    else if (k === "Enter" && cursor?.kind === "file")
      act("run", { command: OpenResource.id, uri: cursor.uri, args: { reveal: false } });
    else if (k === "Enter" && cursor) pick("click", { uri: cursor.uri, kind: cursor.kind });
    else if (k.toLowerCase() === "a" && mod) pick("select");
    else if (k === "Escape") pick("select", { uris: [] });
    else if (k === "F2" && cursor && !cursor.root && cursor.kind !== "up") setEditing(cursor.uri);
    else return;
    e.preventDefault();
    e.stopPropagation(); // the workbench's keys (F2: the Rename dialog) do not run too
  };

  /** The menu key (or Shift+F10) is told to the tree, which has the keys: the cursor's row's menu. */
  const onMenuKey = (e: React.MouseEvent) => {
    if (e.target !== e.currentTarget || !cursor || cursor.kind === "up") return;
    const row = box.current?.querySelector(`[data-uri="${CSS.escape(str(cursor.uri))}"]`);
    if (!row) return;
    const { left, bottom } = row.getBoundingClientRect();
    e.preventDefault();
    const at = { clientX: left + 24, clientY: bottom, preventDefault: () => {} };
    menu.show(at, str(cursor.uri), str(cursor.kind));
  };

  const drawn = rows.filter(
    (r) => r.index >= shown.first - OVERSCAN.draw && r.index < shown.last + OVERSCAN.draw,
  );
  const here = new Set(drawn.map((r) => Number(r.index)));
  const waiting: number[] = [];
  for (let i = shown.first; i < Math.min(total, shown.last); i++) if (!here.has(i)) waiting.push(i);
  const info = useFileInfo(
    drawn
      .filter((r) => !["up", "error", "loading", "virtual"].includes(r.kind))
      .map((r) => str(r.uri)),
    model.info,
  );
  const room = useRoom(box);
  const shownColumns = list
    ? columnsFitting(
        room.width,
        rows.map((r) => besideName(0, true) + widthOf(str(r.name), room.font)),
        LIST_COLUMNS,
      )
    : 0;
  return (
    <section
      aria-label={str(labels.title)}
      className={cn(
        "@container flex min-h-full w-full flex-col gap-1 rounded-md",
        beside.over && "ring-1 ring-primary ring-inset",
      )}
      {...beside.props}
    >
      <Tools p={p} model={model} act={act} onMount={storages.show} />
      {list ? (
        <Breadcrumb
          crumbs={(model.crumbs ?? []) as Json[]}
          label={str(labels.breadcrumb)}
          go={(uri) => act("go", { uri })}
        />
      ) : null}
      <Tree
        ref={box}
        focus="tree"
        selectionMode="multiple"
        aria-label={t("explorer.tree", "Files")}
        data-total={total}
        data-mode={list ? "list" : "tree"}
        onKeyDown={onKeyDown}
        onContextMenu={onMenuKey}
        className={cn(
          "group/tree relative w-full rounded-md outline-none",
          // the cursor's row shows the focus; the tree itself where there is none
          selectedIndex < 0 && "focus-visible:ring-2 focus-visible:ring-ring/50",
        )}
        style={{ height: Math.max(1, total) * height }}
      >
        {drawn.map((row) => (
          <div
            key={row.uri}
            className="absolute inset-x-0"
            style={{ top: (row.index - 0) * height, height }}
          >
            <TreeItem
              p={p}
              row={row}
              selected={marked.has(str(row.uri))}
              cursor={row === cursor}
              pick={pickRow}
              list={list}
              labels={labels}
              onMount={storages.show}
              onMenu={menu.show}
              known={info.get(str(row.uri))}
              statuses={statuses}
              room={room}
              columns={shownColumns}
              touch={touch}
              drag={() => dragged(str(row.uri), selection, rows)}
              editing={editing === row.uri}
              onEdited={(name) => {
                setEditing(undefined);
                box.current?.focus();
                if (name !== undefined && name !== row.name)
                  act("run", { command: "system.files/rename", uri: row.uri, args: { name } });
              }}
            />
          </div>
        ))}
        {waiting.map((index) => (
          <div
            key={index}
            data-waiting
            aria-hidden
            className="absolute inset-x-0 flex items-center gap-2 ps-12"
            style={{ top: index * height, height }}
          >
            <span className="size-3.5 shrink-0 rounded-sm bg-muted-foreground/15" />
            <span
              className="h-2.5 rounded-sm bg-muted-foreground/15"
              // names of several lengths, each the same while it waits
              style={{ width: `${30 + ((index * 17) % 35)}%` }}
            />
          </div>
        ))}
        {total === 0 ? (
          <p className="py-1 text-xs text-muted-foreground">{str(model.labels?.empty)}</p>
        ) : null}
        {menu.element}
        {statuses.element}
        {storages.element}
        {about.element}
      </Tree>
    </section>
  );
}

/** The ways to sort, as the menu lists them: the label's name, then what the action takes. */
const SORTS = [
  { label: "nameAsc", by: "name", desc: false },
  { label: "nameDesc", by: "name", desc: true },
  { label: "modifiedDesc", by: "modified", desc: true },
  { label: "modifiedAsc", by: "modified", desc: false },
] as const;

/** The explorer's tools, in its panel's title row: a few icons, then "…" with the rest. An item of the toolbar's menu
 * with an icon and no group is a button; any other is in the "…" menu, after the choice between
 * tree and list, the order and whether the file worked in is followed. */
function Tools({
  p: { client, surfaceId },
  model,
  act,
  onMount,
}: {
  p: ComponentProps;
  model: Json;
  onMount(e: React.MouseEvent, uri: string): void;
  act(name: string, context?: Json): void;
}) {
  const [open, setOpen] = useState<{
    x: number;
    y: number;
    label: string;
    items: PointMenuEntry[];
  }>();
  const labels: Json = model.labels ?? {};
  const items: MenuItem[] = useAllowed(client, model.toolbar as MenuItem[] | undefined);
  const button = (item: MenuItem) => !!item.icon && !item.group;
  const perform = (item: MenuItem) =>
    void (
      runPageItem(item) || runCommand(client, surfaceId, { command: item.command, args: item.args })
    );
  const popup = (e: React.MouseEvent, label: string, entries: PointMenuEntry[]) => {
    const r = e.currentTarget.getBoundingClientRect();
    setOpen({ x: r.left, y: r.bottom + 4, label, items: entries });
  };
  const tool = (icon: string, label: string, onClick: (e: React.MouseEvent) => void, more = {}) => (
    <ToolbarButton
      key={`${icon} ${label}`}
      size="icon"
      className="size-7 text-muted-foreground"
      title={label}
      aria-label={label}
      onClick={onClick}
      {...more}
    >
      <Icon name={icon} plain />
    </ToolbarButton>
  );
  const run = (item: MenuItem) => tool(str(item.icon), item.title, () => perform(item));
  const buttons = items.filter(button);
  const others = items.filter((item) => !button(item));
  const mode = model.mode === "list" ? "list" : "tree";
  const sort = model.sort ?? { by: "name", desc: false };
  return (
    <TitleTools surfaceId={surfaceId}>
      <Toolbar aria-label={str(labels.title)} className="flex-nowrap gap-0.5">
        {buttons.slice(0, 2).map(run)}
        {labels.mount
          ? tool(
              "hard-drive",
              str(labels.mount),
              // the folder the explorer shows: the list's, else the one it starts at
              (e) => onMount(e, str((mode === "list" && model.folder) || model.root)),
              { "aria-haspopup": "menu" },
            )
          : null}
        {buttons.slice(2).map(run)}
        {tool(
          "ellipsis",
          str(labels.options),
          (e) =>
            popup(e, str(labels.options), [
              ...(["tree", "list"] as const).map((m) => ({
                label: str(labels[m]),
                icon: m === "tree" ? "list-tree" : "list",
                ...(m === mode ? { hint: "✓" } : {}),
                onSelect: () => act("mode", { mode: m }),
              })),
              {
                label: str(labels.sort),
                icon: "arrow-up-narrow-wide",
                separator: true,
                items: SORTS.map(({ label, by, desc }, i) => ({
                  label: str(labels[label]),
                  separator: i === 2,
                  ...(sort.by === by && sort.desc === desc ? { hint: "✓" } : {}),
                  onSelect: () => act("sort", { by, desc }),
                })),
                onSelect() {},
              },
              {
                label: str(labels.follow),
                icon: "crosshair",
                ...(model.follow === true ? { hint: "✓" } : {}),
                onSelect: () => act("follow", { on: !model.follow }),
              },
              ...menuEntries(others, model.toolbarGroups, perform),
            ]),
          { "aria-haspopup": "menu" },
        )}
      </Toolbar>
      {open ? (
        <PointMenu
          label={open.label}
          at={open}
          items={open.items}
          onClose={() => setOpen(undefined)}
        />
      ) : null}
    </TitleTools>
  );
}

/** The folders from the explorer's top to where it is: a click goes there, a crumb's chevron
 * lists the folders beside it. When it does not fit, the middle crumbs fold into "…". */
function Breadcrumb({
  crumbs,
  label,
  go,
}: {
  crumbs: Json[];
  label: string;
  go(uri: string): void;
}) {
  const nav = useRef<HTMLElement>(null);
  const [open, setOpen] = useState<{ x: number; y: number; items: PointMenuEntry[] }>();
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = nav.current?.parentElement;
    if (!el) return;
    const resize = new ResizeObserver(() => setNarrow(el.clientWidth < 360));
    resize.observe(el);
    return () => resize.disconnect();
  }, []);
  const fold = narrow && crumbs.length > 3;
  const shown = fold ? [crumbs[0], null, ...crumbs.slice(-2)] : crumbs;
  const hidden = fold ? crumbs.slice(1, -2) : [];
  const popup = (e: React.MouseEvent, items: PointMenuEntry[]) => {
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    setOpen({ x: r.left, y: r.bottom + 4, items });
  };
  const folder = (c: Json): PointMenuEntry => ({
    label: str(c.label),
    icon: c.uri ? "folder" : "folder-tree",
    onSelect: () => go(str(c.uri)),
  });
  return (
    <nav
      ref={nav}
      aria-label={label}
      className="flex min-w-0 flex-1 items-center gap-0.5 overflow-hidden text-xs"
    >
      {shown.map((c, i) =>
        c === null ? (
          <span key="fold" className="flex items-center gap-0.5">
            <button
              type="button"
              aria-label="…"
              className="rounded-sm px-1 py-0.5 hover:bg-accent"
              onClick={(e) => popup(e, hidden.map(folder))}
            >
              …
            </button>
            <Icon name="chevron-right" plain className="size-3 text-muted-foreground" />
          </span>
        ) : (
          <span key={str(c.uri) || "top"} className="flex min-w-0 items-center">
            <button
              type="button"
              data-crumb={str(c.uri)}
              aria-current={i === shown.length - 1 ? "location" : undefined}
              onClick={() => go(str(c.uri))}
              className={cn(
                "truncate rounded-sm px-1 py-0.5 hover:bg-accent",
                i === shown.length - 1 && "font-medium",
              )}
            >
              {str(c.label)}
            </button>
            {(c.siblings ?? []).length > 1 ? (
              <button
                type="button"
                aria-label={`${str(c.label)} ▾`}
                aria-haspopup="menu"
                className="rounded-sm p-0.5 text-muted-foreground hover:bg-accent"
                onClick={(e) =>
                  popup(
                    e,
                    c.siblings.map((s: Json) => ({
                      ...folder(s),
                      ...(s.uri === c.uri ? { hint: "✓" } : {}),
                    })),
                  )
                }
              >
                <Icon name="chevron-down" plain className="size-3" />
              </button>
            ) : i < shown.length - 1 ? (
              <Icon name="chevron-right" plain className="size-3 text-muted-foreground" />
            ) : null}
          </span>
        ),
      )}
      {open ? (
        <PointMenu label={label} at={open} items={open.items} onClose={() => setOpen(undefined)} />
      ) : null}
    </nav>
  );
}

/** A row's gaps, and the font of what is beside its name. */
const ROW_GAP = 4;
const DETAIL_FONT = "400 12px sans-serif";
/** The columns of the explorer's list, the most wanted first (`w-14`, `w-16`, with their gaps). */
const LIST_COLUMNS = [56 + 8, 64 + 8];
/** What a row of the explorer holds beside its name: the indent, the chevron, the icon and its
 * button. */
const besideName = (depth: number, list: boolean) =>
  4 + depth * 14 + (list ? 0 : 14 + ROW_GAP) + 16 + ROW_GAP + 24 + 2 * ROW_GAP + 4;

function TreeItem({
  p,
  row,
  selected,
  cursor,
  pick,
  list,
  labels,
  onMount,
  onMenu,
  known,
  statuses,
  room,
  columns,
  touch,
  editing,
  onEdited,
  drag,
}: {
  p: ComponentProps;
  row: Json;
  selected: boolean;
  cursor: boolean;
  /** Picks it alone, with the action `name`. */
  pick(uri: string, name: string, context: Json): void;
  list: boolean;
  labels: Json;
  /** Its Mount button: the kinds of storage to mount in it. */
  onMount(e: React.MouseEvent, uri: string): void;
  onMenu: ReturnType<typeof useContextMenu>["show"];
  /** What other fragments know about it. */
  known: ReturnType<ReturnType<typeof useFileInfo>["get"]>;
  statuses: ReturnType<typeof useStatusMenu>;
  /** The tree's width and font, and how many of a list's columns it has place for. */
  room: ReturnType<typeof useRoom>;
  columns: number;
  touch: LongPress;
  editing: boolean;
  onEdited(name?: string): void;
  /** What is dragged with it: the selection it is in, else itself. */
  drag(): string[];
}) {
  const kind = str(row.kind);
  const uri = str(row.uri);
  const depth = list ? 0 : Number(row.depth ?? 0);
  const folder = kind === "directory" || kind === "mount" || kind === "virtual";
  const t = useT();
  const drop = useDrop(
    p,
    // files of the computer dropped on a file go beside it
    kind === "virtual" || isNote(row) ? undefined : uri || undefined,
    takeFiles(t),
    kind === "file",
  );
  if (kind === "loading")
    return (
      <p
        className="flex h-full items-center text-xs text-muted-foreground"
        style={{ paddingInlineStart: `${0.5 + depth * 0.875}rem` }}
        role="status"
      >
        {str(row.name)}
      </p>
    );
  if (kind === "error")
    return (
      <p
        className="flex h-full items-center gap-1.5 pe-2 text-xs text-destructive"
        style={{ paddingInlineStart: `${0.5 + depth * 0.875}rem` }}
        role="alert"
        title={str(row.name)}
      >
        <StorageError p={p} message={str(row.name)} mount={str(row.mount)} labels={labels} />
      </p>
    );
  // the name first: what it leaves of the row goes to the rest
  const free =
    room.width === undefined
      ? undefined
      : room.width - besideName(depth, list) - widthOf(str(row.name), room.font);
  const widths = LIST_COLUMNS.slice(0, columns);
  const least = leastOf(known);
  const gone = list ? givenUp(free, least, widths) : 0;
  const forInfo =
    free === undefined || !list
      ? free
      : free - widths.slice(gone).reduce((sum, width) => sum + width, 0);
  const detailed =
    !!row.detail &&
    fitting(forInfo, [least + widthOf(str(row.detail), DETAIL_FONT) + ROW_GAP]) === 1;
  const menuAt = (e: React.MouseEvent) => {
    e.stopPropagation();
    const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
    onMenu({ clientX: r.right - 8, clientY: r.bottom, preventDefault: () => {} }, uri, kind);
  };
  /** A row's button, shown on the row under the pointer and the cursor's; on a touch screen, where
   * a row has little room, `always` for one, the others in its menu. */
  const tool = (
    icon: string,
    label: string,
    onClick: (e: React.MouseEvent) => void,
    always = false,
  ) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className={cn(
        "size-6 place-items-center rounded-sm hover:bg-accent focus-visible:grid",
        cursor ? "grid" : "hidden group-hover:grid",
        always ? "pointer-coarse:grid" : "pointer-coarse:hidden",
      )}
    >
      <Icon name={icon} plain className="size-4" />
    </button>
  );
  return (
    // the tree takes the focus and the keys; its keys act on the cursor's row
    <KitTreeItem
      value={uri}
      level={depth + 1}
      expandable={folder && !list}
      expanded={row.expanded === true}
      selected={selected}
      data-uri={uri}
      data-kind={kind}
      onClick={(e) => {
        if (touch.consumeClick()) return; // the release of a long press: its menu is open
        if (kind !== "up" && (e.ctrlKey || e.metaKey))
          pickOn(p.client, p.surfaceId, "toggle", { uri });
        else if (kind !== "up" && e.shiftKey)
          pickOn(p.client, p.surfaceId, "move", { to: uri, extend: true });
        else if (kind === "up") pickOn(p.client, p.surfaceId, "click", { uri, kind });
        else pick(uri, "click", { uri, kind });
      }}
      onContextMenu={(e) => kind !== "up" && onMenu(e, uri, kind)}
      // A finger held on the row: it is selected, then its menu opens there (#635).
      {...(kind === "up"
        ? {}
        : touch.row((at) => {
            pickOn(p.client, p.surfaceId, "select", { uris: [uri] });
            onMenu({ ...at, preventDefault: () => {} }, uri, kind);
          }))}
      {...(row.root || kind === "up" ? {} : dragProps(drag))}
      {...drop.props}
      aria-current={cursor || undefined}
      title={row.detail ? `${str(row.name)} ${str(row.detail)}` : str(row.name)}
      className={cn(
        "group relative flex h-full w-full cursor-default select-none items-center gap-1 rounded-row pe-1 text-start text-sm",
        "hover:bg-sidebar-accent max-md:text-base",
        selected && "bg-sidebar-accent font-medium text-sidebar-accent-foreground",
        cursor && "group-focus-visible/tree:ring-1 ring-inset ring-ring/60",
        row.root && "font-semibold",
        drop.over && "bg-primary/10 ring-1 ring-primary",
      )}
      style={
        {
          paddingInlineStart: `${0.25 + depth * 0.875}rem`,
          // after the chevron and its gap, where there is one
          "--file-icon": `${0.25 + depth * 0.875 + (list ? 0 : 1.125)}rem`,
        } as React.CSSProperties
      }
    >
      {Array.from({ length: depth }, (_, i) => (
        // a folder's faint line, under its chevron, beside what is in it
        <span
          key={i}
          aria-hidden
          data-guide
          className="absolute inset-y-0 w-px bg-border/70"
          style={{ insetInlineStart: `${0.6875 + i * 0.875}rem` }}
        />
      ))}
      {list ? null : (
        <Icon
          name="chevron-right"
          plain
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            // the chevron is mirrored under rtl, so it turns the other way to point down
            row.expanded && "rotate-90 rtl:-rotate-90",
            !folder && "invisible",
          )}
        />
      )}
      <Icon name={kind === "up" ? "arrow-up" : str(row.icon)} />
      {editing ? (
        <RenameInput name={str(row.name)} done={onEdited} />
      ) : (
        <span className={cn("min-w-0 truncate", nameTone(known))}>{str(row.name)}</span>
      )}
      {detailed ? (
        <span className="min-w-0 truncate text-xs font-normal text-muted-foreground">
          {str(row.detail)}
        </span>
      ) : null}
      <span className="flex-[1_0_0]" />
      <RowInfo info={known} name={str(row.name)} room={forInfo} statuses={statuses} />
      <span className="flex shrink-0 items-center gap-2 text-xs font-normal tabular-nums text-muted-foreground">
        {list ? (
          <>
            {columns > 0 && gone < 1 ? (
              <span className="w-14 text-end" data-column="size">
                {str(row.size)}
              </span>
            ) : null}
            {columns > 1 && gone < 2 ? (
              <span className="w-16 text-end" data-column="modified">
                {str(row.modified)}
              </span>
            ) : null}
          </>
        ) : null}
        {kind === "up" ? (
          <span className="size-6" />
        ) : (
          <span className="flex items-center">
            {kind === "mount" && labels.reconnect
              ? tool("refresh-cw", str(labels.reconnect), (e) => {
                  e.stopPropagation();
                  mountActs(p.client, p.surfaceId, uri).reconnect();
                })
              : null}
            {folder && labels.mount
              ? tool("hard-drive", str(labels.mount), (e) => onMount(e, uri))
              : null}
            {tool("ellipsis", str(labels.more) || "More actions", menuAt, true)}
          </span>
        )}
      </span>
    </KitTreeItem>
  );
}

/** F2's in-place name: the name without its extension selected; Enter applies, Escape (or
 * leaving it) cancels. */
function RenameInput({ name, done }: { name: string; done(name?: string): void }) {
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.focus();
    const dot = name.lastIndexOf(".");
    el.setSelectionRange(0, dot > 0 ? dot : name.length);
  }, [name]);
  return (
    <input
      ref={input}
      aria-label={name}
      defaultValue={name}
      className="h-6 min-w-0 flex-1 rounded-sm border bg-background px-1 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Enter") done(e.currentTarget.value.trim() || undefined);
        else if (e.key === "Escape") done();
      }}
      onBlur={() => done()}
    />
  );
}

/** The columns, the most wanted first: beside the names, as many as fit when the names are whole
 * (room.ts), then those other fragments add. */
const COLUMNS = [
  { by: "name", label: "Name", className: "flex-1 min-w-0", width: 0 },
  { by: "size", label: "Size", className: "w-20 shrink-0 text-end", width: 80 },
  { by: "modified", label: "Modified", className: "w-36 shrink-0", width: 144 },
  { by: "type", label: "Type", className: "w-32 shrink-0", width: 128 },
] as const;
const ADDED = { className: "w-32 shrink-0", width: 128 };
/** The gap before a column, and what a row holds beside its name: its padding and its icon. */
const COLUMN_GAP = 8;
const BESIDE_NAME = 16 + 16 + COLUMN_GAP;

/** What a list does otherwise in one of the two panes. */
interface PaneActs {
  /** Opens the file over the opposite pane; a folder here, or in the opposite one (`other`). */
  open(row: Json, how?: { other?: boolean; focus?: boolean }): void;
  /** The keys that are a pane's alone, with the rows selected; whether it was one. */
  key(e: React.KeyboardEvent, row: Json | undefined, selection: string[]): boolean;
  /** The buttons that copy and move to the opposite folder. */
  buttons: React.ReactNode;
}

/** What is kept of a list in a pane, so that the pane comes back as it was: by this page, for when
 * its connection drops or it is loaded again; and by the runtime (`useInstanceState`), which all of
 * the member's pages tell, for a page that has none of its own yet. */
const PLACE = "place";

const placeKey = (pane: string) => `system.explorer.${PLACE}:${RUNTIME}:${pane}`;
/** This page's, also where the browser refuses its storage. */
const places = new Map<string, string>();

function ownPlace(pane: string): Json | undefined {
  const key = placeKey(pane);
  try {
    const text = places.get(key) ?? sessionStorage.getItem(key);
    return text ? JSON.parse(text) : undefined;
  } catch {
    return undefined;
  }
}

function keepPlace(pane: string, place: string) {
  const key = placeKey(pane);
  places.set(key, place);
  try {
    sessionStorage.setItem(key, place);
  } catch {
    // storage refused or full: kept until the page is loaded again
  }
}

/** This page's own list in a pane, opened from what was kept, and again when it went with its
 * connection. */
function useOwnList(client: ComponentProps["client"], pane: string): string | undefined {
  const own = useOwnView(client, pane);
  const state = useInstanceState(pane);
  const there = client.surfaceIds().includes(pane);
  useEffect(() => {
    if (there && !own)
      runOn(client, pane, "own", (ownPlace(pane) ?? state.get(PLACE) ?? {}) as Json);
  }, [client, pane, there, own, state]);
  const { folder, sort, look } = useModel(client, own ?? pane);
  const kept = own && folder ? JSON.stringify({ folder, sort, look }) : undefined;
  useEffect(() => {
    if (kept) keepPlace(pane, kept);
  }, [pane, kept]);
  return own;
}

/** One of the two file panes: this page's own list in it (`<pane>@<client>`), opened when the pane is
 * first drawn, from what the page kept, and drawn as a file panel. */
export function FilePane(p: ComponentProps) {
  const { client, surfaceId } = p;
  const own = useOwnList(client, surfaceId);
  // a phone draws one pane at a time, and names both folders
  useOwnList(client, oppositePane(surfaceId));
  const model = useModel(client, own ?? surfaceId);
  const state = useInstanceState(surfaceId);
  const place =
    own && model.folder ? { folder: model.folder, sort: model.sort, look: model.look } : undefined;
  const latest = useRef(place);
  latest.current = place ?? latest.current;
  const kept = JSON.stringify(place);
  useEffect(() => state.keep(PLACE, () => latest.current ?? state.get(PLACE)), [state]);
  useEffect(() => {
    if (kept) state.changed();
  }, [kept, state]);
  if (!own) return null;
  return <PaneList {...p} surfaceId={own} pane={surfaceId} />;
}

function PaneList({ pane, ...p }: ComponentProps & { pane: string }) {
  const { client, surfaceId } = p;
  const model = useModel(client, surfaceId);
  const base = useModel(client, pane);
  const other = oppositePane(pane);
  const opposite = useOwnView(client, other);
  const listed = useModel(client, opposite ?? other);
  const target = client.surfaceIds().includes(other) ? str(listed.folder) : "";
  const kinds = new Map(((model.rows ?? []) as Json[]).map((r) => [r.uri, r.kind]));
  /** What of a selection goes to the opposite folder. */
  const taken = (selection: string[]) =>
    target && target !== model.folder
      ? selection.filter((u) => ["file", "directory"].includes(kinds.get(u)))
      : [];
  const transfer = (command: string, selection: string[]) => {
    const from = taken(selection);
    if (from.length) runOn(client, surfaceId, "run", { command, args: { from, to: target } });
  };
  const picked: string[] = model.selection ?? [];
  const ready = taken(picked).length > 0;
  const button = (label: string, key: string, command: string) => (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      className="h-7 min-w-0 shrink px-2 text-xs pointer-coarse:h-11"
      disabled={!ready}
      title={`${label} (${key})`}
      onClick={() => transfer(command, picked)}
    >
      <span className="truncate">{label}</span>
    </Button>
  );
  const labels: Json = base.labels ?? {};
  const into = (text: unknown) => str(text).replace("{folder}", folderName(target));
  const acts: PaneActs = {
    open(row, { other: across, focus } = {}) {
      if (row.kind === "file")
        return void openOpposite(pane, row.uri, { newTab: !!across, focus: !!focus });
      if (!across || !opposite) return runOn(client, surfaceId, "navigate", { uri: row.uri });
      runOn(client, opposite, "navigate", { uri: row.uri });
      showOpposite(pane);
    },
    key(e, row, selection) {
      if (e.altKey || e.shiftKey) return false;
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey) && row) this.open(row, { other: true });
      else if (e.ctrlKey || e.metaKey) return false;
      else if (e.key === "F4" && row?.kind === "file") this.open(row, { focus: true });
      // never the browser's reload, whatever is picked
      else if (e.key === "F5") transfer(CopyTo.id, selection);
      else if (e.key === "F6") transfer(MoveTo.id, selection);
      else if (e.key === "Tab") goOpposite(pane);
      else if (e.key === "Escape") return closeOpposite(pane);
      else return false;
      return true;
    },
    buttons: target ? (
      // biome-ignore lint/a11y/useSemanticElements: two buttons in a list's foot, no form's fieldset
      <span
        role="group"
        aria-label={str(labels.opposite)}
        className="flex min-w-0 items-center gap-1"
      >
        {button(into(labels.copy), "F5", CopyTo.id)}
        {button(into(labels.move), "F6", MoveTo.id)}
      </span>
    ) : null,
  };
  return <FolderList {...p} pane={acts} />;
}

/** A folder's name as a person reads it: the last part of its address. */
const folderName = (uri: string): string => {
  const last = uri.replace(/\/+$/, "").split("/").pop() ?? "";
  try {
    return decodeURIComponent(last);
  } catch {
    return last;
  }
};

export const FilePanel = (p: ComponentProps) => <FolderList {...p} />;

/** How long a selection the runtime took otherwise is still shown. */
const SETTLES = 1000;

/** A list's selection, which `select` changes at once: until the runtime's own arrives, the next key
 * (Enter, F5) acts on the row the person sees picked, not on the one before. */
function useSelection(
  client: ComponentProps["client"],
  surfaceId: string,
  arrived: string[],
): [string[], (uris: string[], action?: { name: string; context: Json }) => void] {
  const [asked, setAsked] = useState<{ uris: string[]; taken?: boolean }>();
  const same = asked?.taken && asked.uris.join("\n") === arrived.join("\n");
  useEffect(() => {
    if (same) return setAsked(undefined);
    if (!asked?.taken) return;
    const timer = setTimeout(() => setAsked(undefined), SETTLES);
    return () => clearTimeout(timer);
  }, [asked, same]);
  const select = (uris: string[], action = { name: "select", context: { uris } as Json }) => {
    const mine = { uris };
    setAsked(mine);
    pickOn(client, surfaceId, action.name, action.context).then(
      () => setAsked((now) => (now === mine ? { uris, taken: true } : now)),
      () => setAsked((now) => (now === mine ? undefined : now)),
    );
  };
  return [asked?.uris ?? arrived, select];
}

/** A folder as a list, in a file panel or in a pane. */
function FolderList({ pane, ...p }: ComponentProps & { pane?: PaneActs }) {
  const { client, surfaceId } = p;
  const model = useModel(client, surfaceId);
  const rows: Json[] = model.rows ?? [];
  const [selection, select] = useSelection(client, surfaceId, model.selection ?? []);
  const [anchor, setAnchor] = useState<string>();
  const [cursor, setCursor] = useState<string>();
  const about = useFileInfoPanel(p, str(model.info));
  const menu = useContextMenu(p, model.info ? offeredFor(model.selection) : undefined, about.own);
  const statuses = useStatusMenu(p);
  const [touch] = useState(longPress);
  const coarse = useCoarse();
  const t = useT();
  const storages = useStorageMenu(p, model);
  const labels: Json = model.labels ?? {};
  // nothing can be put in a folder that only leads to storages (the top)
  const virtual = model.folderKind === "virtual";
  const panelDrop = useDrop(p, virtual ? undefined : model.folder, takeFiles(t));
  const list = useRef<HTMLDivElement>(null);
  const act = (name: string, context: Json = {}) => runOn(client, surfaceId, name, context);
  const entries = rows.filter((r) => r.kind !== "up");
  const known = entries.filter((r) => r.kind !== "virtual");
  const tiles = model.look === "thumbnails";
  const visible = useVisibleRows(list, tiles);
  const info = useFileInfo(
    known.slice(visible.first, visible.last).map((r) => str(r.uri)),
    model.info,
    tiles,
  );
  const added = tiles ? [] : columnsOf(info);
  const room = useRoom(list);
  const widths = [...COLUMNS.slice(1), ...added.map(() => ADDED)].map((c) => c.width + COLUMN_GAP);
  const nameWidth = (row: Json) => BESIDE_NAME + widthOf(str(row.name), room.font);
  const fit = tiles ? 0 : columnsFitting(room.width, rows.map(nameWidth), widths);
  const shownWidths = widths.slice(0, fit);
  const heads = COLUMNS.slice(0, fit + 1);
  const columns = added.slice(0, Math.max(0, fit - COLUMNS.length + 1));
  // the keyboard cursor follows the selection that arrives from elsewhere
  const selected = selection.join("\n");
  // (only then: the cursor alone may leave the selection, to `..`)
  useEffect(() => {
    if (selection.length && !selection.includes(cursor ?? ""))
      setCursor(selection[selection.length - 1]);
  }, [selected]);

  const click = (e: React.MouseEvent, row: Json) => {
    if (row.kind === "up") return;
    if (e.ctrlKey || e.metaKey) {
      const others = selection.filter((u) => u !== row.uri);
      select(others.length < selection.length ? others : [...selection, row.uri], {
        name: "toggle",
        context: { uri: row.uri },
      });
    } else if (e.shiftKey && anchor) {
      const [a, b] = [
        entries.findIndex((r) => r.uri === anchor),
        entries.findIndex((r) => r.uri === row.uri),
      ];
      select(entries.slice(Math.min(a, b), Math.max(a, b) + 1).map((r) => r.uri));
    } else {
      select([row.uri]);
      setAnchor(row.uri);
    }
    setCursor(row.uri);
  };
  const open = (row: Json) =>
    pane
      ? pane.open(row)
      : row.kind === "up"
        ? act("navigate", { uri: row.uri })
        : act("open", { uri: row.uri, kind: row.kind });

  return (
    <div className="flex flex-col gap-2" data-folder={model.folder}>
      <div className="flex items-start gap-1">
        <nav
          className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5 text-sm"
          aria-label={t("panel.breadcrumb", "Breadcrumb")}
        >
          {(model.crumbs ?? []).map((c: Json, i: number) => (
            <span key={c.uri} className="flex items-center gap-0.5">
              {i > 0 ? (
                <Icon name="chevron-right" className="size-3 text-muted-foreground" />
              ) : null}
              <Crumb p={p} uri={c.uri} label={c.label} last={i === model.crumbs.length - 1} />
            </span>
          ))}
        </nav>
        {labels.mount ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            className="text-muted-foreground"
            title={str(labels.mount)}
            aria-label={str(labels.mount)}
            aria-haspopup="menu"
            onClick={(e) => storages.show(e, str(model.folder))}
          >
            <Icon name="hard-drive" plain />
          </Button>
        ) : null}
        <PanelOptions model={model} tiles={tiles} act={act} />
      </div>
      {model.error ? (
        <p role="alert" className="flex items-center gap-1.5 text-xs text-destructive">
          <StorageError
            p={p}
            message={str(model.error.message)}
            mount={str(model.error.mount)}
            labels={labels}
          />
        </p>
      ) : null}
      {/* biome-ignore lint/a11y/useSemanticElements: a file list with keys, as apps/files' panel */}
      <div
        ref={list}
        role="grid"
        aria-label={model.title}
        aria-multiselectable
        tabIndex={0}
        className={cn(
          // the rest of the panel's height (`sw-fill`, the shell's styles)
          "group/list @container sw-fill overflow-auto rounded-md text-sm outline-none",
          tiles
            ? "grid grid-cols-[repeat(auto-fill,minmax(8.5rem,1fr))] content-start gap-1"
            : "flex flex-col",
          !rows.some((r) => r.uri === cursor) && "focus-visible:ring-2 focus-visible:ring-ring/50",
          panelDrop.over && "ring-1 ring-primary",
        )}
        {...panelDrop.props}
        // the files commands' keys act on the list worked in
        onFocus={pane ? () => act("use") : undefined}
        onContextMenu={(e) => {
          if (e.target === e.currentTarget)
            menu.show(e, str(model.folder), str(model.folderKind) || "directory");
        }}
        onKeyDown={(e) => {
          const at = rows.findIndex((r) => r.uri === cursor);
          if (pane?.key(e, rows[at], selection)) {
            e.preventDefault();
            e.stopPropagation();
            return;
          }
          const move = (i: number) => {
            const row = rows[Math.max(0, Math.min(rows.length - 1, i))];
            if (!row) return;
            setCursor(row.uri);
            if (row.kind !== "up") select([row.uri]);
          };
          const line = tiles && list.current ? tilesPerLine(list.current) : 1;
          const back = getComputedStyle(e.currentTarget).direction === "rtl" ? 1 : -1;
          if (e.key === "ArrowDown") move(at + line);
          else if (e.key === "ArrowUp") move(at - line);
          else if (tiles && e.key === "ArrowLeft") move(at + back);
          else if (tiles && e.key === "ArrowRight") move(at - back);
          else if (e.key === "Home") move(0);
          else if (e.key === "End") move(rows.length - 1);
          else if (e.key === "PageDown") move(at + 10);
          else if (e.key === "PageUp") move(at - 10);
          else if (e.key === "Enter" && !e.altKey && rows[at]) open(rows[at]);
          else if (e.key === "Backspace" && rows[0]?.kind === "up") open(rows[0]);
          else if (e.key.toLowerCase() === "a" && (e.ctrlKey || e.metaKey))
            select(entries.map((r) => r.uri));
          else return;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {tiles ? null : (
          // biome-ignore lint/a11y/useSemanticElements: the grid's header row
          // biome-ignore lint/a11y/useFocusableInteractive: its buttons take the focus
          <div
            role="row"
            className="sticky top-0 z-10 flex items-center gap-2 bg-background px-2 py-1.5 text-xs font-medium text-muted-foreground"
          >
            {heads.map((c) => (
              // biome-ignore lint/a11y/useSemanticElements: a sortable column header of the grid
              <button
                key={c.by}
                type="button"
                role="columnheader"
                className={cn(
                  "flex items-center gap-1 text-start hover:text-foreground",
                  c.className,
                  c.by === "size" && "justify-end",
                )}
                onClick={() => act("sort", { by: c.by })}
              >
                {t(`panel.column.${c.by}`, c.label)}
                {model.sort?.by === c.by ? (
                  <Icon name={model.sort.desc ? "chevron-down" : "arrow-up"} className="size-3" />
                ) : null}
              </button>
            ))}
            {columns.map((c) => (
              // biome-ignore lint/a11y/useSemanticElements: a column header of the grid
              // biome-ignore lint/a11y/useFocusableInteractive: it does not sort, so it takes no focus
              <span key={c.id} role="columnheader" className={cn(ADDED.className, "truncate")}>
                {c.title}
              </span>
            ))}
          </div>
        )}
        {rows.map((row) => (
          <PanelRow
            key={row.uri + row.name}
            p={p}
            row={row}
            known={row.kind === "up" ? undefined : info.get(str(row.uri))}
            statuses={statuses}
            thumbnail={tiles}
            free={room.width === undefined ? undefined : room.width - nameWidth(row)}
            widths={shownWidths}
            extra={columns.map(
              (c) => info.get(str(row.uri))?.fields.find((f) => f.id === c.id)?.value ?? "",
            )}
            cursor={cursor === row.uri}
            selected={selection.includes(row.uri)}
            onClick={(e) => {
              if (touch.consumeClick()) return; // the release of a long press
              list.current?.focus();
              // a finger has no double click: it goes in a folder, and opens a file already picked
              if (pane && coarse && (row.kind !== "file" || selection.join() === row.uri))
                return pane.open(row);
              click(e, row);
            }}
            onOpen={() => open(row)}
            onMenu={(e) => {
              if (row.kind === "up") return;
              if (!selection.includes(row.uri)) select([row.uri]);
              menu.show(e, row.uri, row.kind);
            }}
            drag={() => dragged(row.uri, selection, rows)}
            press={
              row.kind === "up"
                ? undefined
                : touch.row((at) => {
                    if (!selection.includes(row.uri)) select([row.uri]);
                    menu.show({ ...at, preventDefault: () => {} }, row.uri, row.kind);
                  })
            }
          />
        ))}
      </div>
      <div className="flex items-center justify-between gap-2">
        <p className="shrink-0 text-xs text-muted-foreground" role="status">
          {model.status}
        </p>
        {pane?.buttons}
      </div>
      {menu.element}
      {statuses.element}
      {storages.element}
      {about.element}
    </div>
  );
}

/** The entries of a panel in view (and some around them), by the height of its rows. */
function useVisibleRows(list: React.RefObject<HTMLDivElement | null>, tiles: boolean) {
  const [shown, setShown] = useState({ first: 0, last: 60 });
  useEffect(() => {
    const el = list.current;
    if (!el) return;
    const update = () => {
      const height = el.querySelector("[data-uri]")?.getBoundingClientRect().height || 28;
      const line = tiles ? tilesPerLine(el) : 1;
      const more = tiles ? 1 : OVERSCAN.draw;
      const first = Math.max(0, Math.floor(el.scrollTop / height) - more) * line;
      const last = (Math.ceil((el.scrollTop + el.clientHeight) / height) + more) * line;
      setShown((s) => (s.first === first && s.last === last ? s : { first, last }));
    };
    update();
    el.addEventListener("scroll", update, { passive: true });
    const resize = new ResizeObserver(update);
    resize.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      resize.disconnect();
    };
  }, [list, tiles]);
  return shown;
}

/** How many tiles a line of thumbnails holds. */
function tilesPerLine(list: HTMLElement): number {
  return getComputedStyle(list).gridTemplateColumns.split(" ").length;
}

/** A panel's "…" menu: rows with their details or thumbnails, and what they are sorted by (the
 * columns' headers do it too, where there are columns). */
function PanelOptions(p: { model: Json; tiles: boolean; act(name: string, context?: Json): void }) {
  const t = useT();
  const [at, setAt] = useState<{ x: number; y: number }>();
  const labels: Json = p.model.labels ?? {};
  const label = str(labels.options);
  const looks = [
    { look: "details", label: str(labels.details), icon: "list", on: !p.tiles },
    { look: "thumbnails", label: str(labels.thumbnails), icon: "image", on: p.tiles },
  ];
  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className="text-muted-foreground"
        title={label}
        aria-label={label}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setAt({ x: r.left, y: r.bottom + 4 });
        }}
      >
        <Icon name="ellipsis" plain />
      </Button>
      {at ? (
        <PointMenu
          label={label}
          at={at}
          items={[
            ...looks.map(({ look, label, icon, on }) => ({
              label,
              icon,
              ...(on ? { hint: "✓" } : {}),
              onSelect: () => p.act("look", { look }),
            })),
            ...COLUMNS.map(({ by, label }, i) => ({
              label: t(`panel.column.${by}`, label),
              separator: i === 0,
              ...(p.model.sort?.by === by ? { hint: p.model.sort.desc ? "↓" : "↑" } : {}),
              onSelect: () => p.act("sort", { by }),
            })),
          ]}
          onClose={() => setAt(undefined)}
        />
      ) : null}
    </>
  );
}

function Crumb({
  p,
  uri,
  label,
  last,
}: {
  p: ComponentProps;
  uri: string;
  label: string;
  last: boolean;
}) {
  const drop = useDrop(p, uri || undefined, takeFiles(useT()));
  return (
    <button
      type="button"
      {...drop.props}
      className={cn(
        "rounded px-1.5 py-0.5 hover:bg-accent",
        last && "font-semibold",
        drop.over && "bg-primary/10 ring-1 ring-primary",
      )}
      onClick={() => runOn(p.client, p.surfaceId, "navigate", { uri })}
    >
      {label}
    </button>
  );
}

function PanelRow({
  p,
  row,
  known,
  statuses,
  thumbnail,
  free,
  widths,
  extra,
  cursor,
  selected,
  onClick,
  onOpen,
  onMenu,
  drag,
  press,
}: {
  p: ComponentProps;
  row: Json;
  /** What other fragments know about it. */
  known: ReturnType<ReturnType<typeof useFileInfo>["get"]>;
  statuses: ReturnType<typeof useStatusMenu>;
  /** Drawn as a tile, with its thumbnail. */
  thumbnail: boolean;
  /** What its name leaves of the row, and the widths of the columns the list shows. */
  free: number | undefined;
  widths: readonly number[];
  /** The values of the columns they add. */
  extra: string[];
  cursor: boolean;
  selected: boolean;
  onClick(e: React.MouseEvent): void;
  onOpen(): void;
  onMenu(e: React.MouseEvent): void;
  drag(): string[];
  /** A long press's handlers (#635): the row selected, then its menu. */
  press?: ReturnType<LongPress["row"]>;
}) {
  const folder = row.kind !== "file";
  const drop = useDrop(
    p,
    folder && row.kind !== "virtual" ? row.uri || undefined : undefined,
    takeFiles(useT()),
  );
  const tone = nameTone(known);
  // a name that needs the place takes it from the columns beside it, in its row alone
  const gone = givenUp(free, leastOf(known), widths);
  const cell = (i: number) => i >= gone && i < widths.length;
  const left =
    free === undefined || thumbnail
      ? undefined
      : free - widths.slice(gone).reduce((sum, width) => sum + width, 0);
  const info = <RowInfo info={known} name={str(row.name)} room={left} statuses={statuses} />;
  const icon =
    row.kind === "up"
      ? "arrow-up"
      : row.icon
        ? str(row.icon)
        : folder
          ? "folder"
          : fileIconName(row.name);
  return (
    // biome-ignore lint/a11y/useSemanticElements: a grid row of a file list, as in apps/files
    <div
      role="row"
      tabIndex={-1}
      aria-selected={selected}
      data-uri={row.uri}
      onClick={onClick}
      onDoubleClick={onOpen}
      onKeyDown={() => {}}
      onContextMenu={onMenu}
      {...press}
      {...(row.kind === "file" || row.kind === "directory" ? dragProps(drag) : {})}
      {...drop.props}
      className={cn(
        "relative flex cursor-default items-center px-2 [--file-icon:0.5rem] select-none hover:bg-accent/60",
        thumbnail ? "min-w-0 flex-col gap-1.5 rounded-md py-2" : "gap-2 py-1",
        selected && "bg-primary/10 font-medium hover:bg-primary/15",
        cursor && "group-focus-visible/list:outline-1 -outline-offset-1 outline-ring",
        drop.over && "bg-primary/10",
      )}
    >
      {thumbnail ? (
        <>
          <Thumbnail preview={known?.preview} version={str(row.rev)}>
            <Icon name={icon} className="size-10" />
          </Thumbnail>
          <span className="flex max-w-full min-w-0 items-center gap-1 text-xs" title={row.name}>
            <span className={cn("min-w-0 truncate", tone)}>{row.name}</span>
            {info}
          </span>
        </>
      ) : (
        <>
          <span className="flex min-w-0 flex-1 items-center gap-2">
            <Icon name={icon} />
            <span className={cn("min-w-0 flex-auto truncate", tone)}>{row.name}</span>
            {info}
          </span>
          {[row.size, row.modified, row.type, ...extra].map((value, i) =>
            cell(i) ? (
              <span
                key={i}
                data-column={COLUMNS[i + 1]?.by ?? "added"}
                className={cn(
                  COLUMNS[i + 1]?.className ?? ADDED.className,
                  "truncate text-xs text-muted-foreground tabular-nums",
                )}
              >
                {value}
              </span>
            ) : null,
          )}
        </>
      )}
    </div>
  );
}

/** The mounts, in the settings dialog (Files › Mounts): each storage's name, path and place, with
 * what the explorer does with it (its form, Reconnect, Unmount), and a button for each kind of
 * storage that can be mounted here, which shows the same form as the explorer's. */
export function MountsTable(p: ComponentProps) {
  const { client, surfaceId } = p;
  const model = useModel(client, surfaceId);
  const labels: Json = model.labels ?? {};
  const act = (name: string, context: Json) => runOn(client, surfaceId, name, context);
  // shown again: the view stayed open in the runtime, and a storage may have gone since
  useEffect(() => {
    runOn(client, surfaceId, "check", {});
  }, [client, surfaceId]);
  const button = (m: Json, icon: string, label: string, onClick: () => void) => (
    <Button
      size="icon-sm"
      variant="ghost"
      title={label}
      aria-label={`${label} ${str(m.title)}`}
      onClick={onClick}
    >
      <Icon name={icon} plain />
    </Button>
  );
  return (
    <div className="flex flex-col gap-4" data-mounts>
      <ul className="flex flex-col divide-y border-y">
        {((model.mounts ?? []) as Json[]).map((m) => (
          <li key={m.name} data-mount={m.name} className="flex items-center gap-3 px-3 py-2">
            <Icon name={str(m.icon)} />
            <span className="flex min-w-0 flex-1 flex-col">
              <span className="truncate text-sm font-medium">{str(m.title)}</span>
              <span className="truncate text-xs text-muted-foreground">
                {`${str(m.mountPoint)} · ${str(m.storage)}`}
              </span>
              {m.error ? (
                <span role="alert" className="flex items-start gap-1.5 text-xs text-destructive">
                  <Icon name="alert" className="mt-px size-3.5 shrink-0" />
                  <span className="min-w-0 break-words">{`${str(labels.silent)}: ${m.error}`}</span>
                </span>
              ) : null}
            </span>
            {button(m, "refresh-cw", str(labels.reconnect), () =>
              mountActs(client, surfaceId, str(m.uri)).reconnect(),
            )}
            {button(m, "settings", str(labels.configure), () => act("configure", { name: m.name }))}
            {button(m, "unplug", str(labels.unmount), () => act("unmount", { name: m.name }))}
          </li>
        ))}
      </ul>
      <section className="flex flex-col gap-2" data-mount-add>
        <h3 className="text-sm font-medium">{str(labels.add)}</h3>
        <div className="flex flex-wrap gap-2">
          {((model.types ?? []) as Json[]).map((type) => (
            <Button
              key={type.id}
              size="sm"
              variant="outline"
              onClick={() => act("mount", { type: type.id })}
            >
              <Icon name={str(type.icon)} />
              {str(type.title)}
            </Button>
          ))}
        </div>
      </section>
    </div>
  );
}
