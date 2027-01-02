// PROTOTYPE: the page's drawing of the workbench view object (fragments/workbench): its menus as
// the menu bar (and the keys their items name), the dialog it shows as a modal, its notifications
// as toasts. Everything it does goes back as actions of that object: `run` (a menu item, a key),
// `answer` (the dialog), `dismiss` (a toast). The page adds its own items (what only a page can
// do: pick a local folder, switch to dark) through `PageItems`.
//
// The other app components of the page that read their view object's data model directly (lists
// of rows, menus, settings), as the data model is the object's and the components only draw it:
// `useModel`, `useMenu` (a context menu of a view object's `/menu` items) and `runOn`.
import type { CommandAccess } from "@statewalker/core.sdk";
import type { EditorTool } from "@statewalker/core.sdk/client";
import {
  Button,
  Icon,
  Menubar,
  MenubarContent,
  MenubarItem,
  MenubarLabel,
  MenubarMenu,
  MenubarSeparator,
  MenubarShortcut,
  MenubarSub,
  MenubarSubContent,
  MenubarSubTrigger,
  MenubarTrigger,
  PointMenu,
  type PointMenuEntry,
  Toaster,
  ToolbarButton,
  Toolbar as ToolbarRow,
  toast,
} from "@statewalker/core.ui.view-shadcn";
import { ShowSettings } from "@statewalker/system.workbench/api";
import type { ClientStub } from "@statewalker/webrun-views";
import { type ComponentProps, useClientChanges } from "@statewalker/webrun-views-react";
import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { createPortal } from "react-dom";
import { moving, RUNTIME, rt, runPageItem } from "../connection/index.js";
import { appPlaces, inLocale, menuOfPlaces } from "./app-places.js";
import { DialogView } from "./dialog-form.js";
import { pageFrame } from "./frame.js";
import { matches, typesNothing, typing } from "./keys.js";
import { allowed, memberOf, onRefused, useAllowed, useLevel, useMemberView } from "./member.js";
import { arrange, type MenuGroupModel, type Placed, showsMenus, unfolded } from "./menus.js";
import { Notices, noticeKey } from "./notices.js";
import { tellOnlyKey } from "./only-key.js";
import { openPicker, PickerDialog, type PickerItem, picking } from "./picker.js";
import { editText, textStore } from "./text-edit.js";
import { choicesOf, frontView, keyOwner, useTools } from "./tools.js";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;

export interface MenuItem {
  destructive?: boolean;
  command: string;
  title: string;
  /** What its command asks of who runs it. */
  access?: CommandAccess;
  /** Other words it is looked for by. */
  keywords?: string[];
  group?: string;
  order?: number;
  when?: string[];
  key?: string;
  args?: Json;
  /** A name the page draws, or an asset's URL (the runtime resolved "asset:<file>"). */
  icon?: string;
  /** The menu it is in. */
  menu?: string;
  /** What the page does around the command (page-actions.ts). */
  page?: "upload" | "download" | "copy" | "reconnect" | "view" | "today";
  /** In the status bar, the end it sits at; its `when` names the surfaces in front it shows for. */
  align?: "start" | "end";
  /** An offered item's: the entry it is under, with the others of the same one. */
  submenu?: { title: string; icon?: string };
}

/** How long a context menu waits for the items asked for before it opens without them (ms). */
const OFFERS_WAIT = 200;

/** The group of the offered items that name none, or one the menu does not have: at its end. */
const OFFERED = "offered";

/** The groups of the submenus that offered items name, and the items in them, each in the group of
 * the menu it names. */
function offeredMenus(items: readonly MenuItem[], known: readonly MenuGroupModel[] = []) {
  const groups = new Map<string, MenuGroupModel>();
  const placed = items.map(({ submenu, ...offered }) => {
    const at = known.some((g) => g.id === offered.group) ? (offered.group as string) : OFFERED;
    const item = { ...offered, group: at };
    if (!submenu) return item;
    const { title, icon } = submenu;
    const group = groups.get(title) ?? {
      id: `${at}.offered-${groups.size}`,
      title,
      submenu: true,
      ...(icon ? { icon } : {}),
    };
    groups.set(title, group);
    return { ...item, group: group.id };
  });
  return { items: placed, groups: [...groups.values()] };
}

/** Items only the page can run, by menu id ("file", "view"). An entry's `hint` is its key, which
 * works while typing too. */
export const PageItems = createContext<Record<string, Placed[]>>({});

/** The page's texts in the interface language and the language: the workbench object's `texts`
 * (keys `page.*` of the workbench's bundles) and `locale`. The English is inline at each use. */
export const PageTexts = createContext<{ locale: string; texts: Record<string, string> }>({
  locale: "en",
  texts: {},
});

/** `t(key, english, params)`: the page's text of `page.<key>`, `{name}` filled (numbers by Intl). */
export function useT() {
  const { locale, texts } = useContext(PageTexts);
  return (key: string, english: string, params: Record<string, unknown> = {}) =>
    (texts[`page.${key}`] ?? english).replace(/\{([\w.-]+)\}/g, (whole, name: string) => {
      const value = params[name];
      if (value === undefined) return whole;
      return typeof value === "number"
        ? new Intl.NumberFormat(locale).format(value)
        : String(value);
    });
}

/** A view object's data model, re-read on each change of its surface. */
export function useModel(client: ClientStub, surfaceId: string): Json {
  useClientChanges(client, surfaceId);
  return client.model(surfaceId) ?? {};
}

/** How the page looks to its member (their own view says it) and what of it they chose themselves.
 * Empty until that view is here: the workbench object has the workspace's alone. */
export function useLook(client: ClientStub): { look: Json; chosen: Json } {
  const { look, chosen } = useModel(client, useMemberView(client) ?? "");
  return { look: look ?? {}, chosen: chosen ?? {} };
}

/** Until when a view that comes to the front takes the keys (ms): a command was just run here (a menu,
 * a key, the list of commands), and what it shows is where the person goes on. */
let followsUntil = 0;
/** Whether that command was a dialog's answer. */
let answered = false;
/** Whoever does something else meanwhile stays where they are. */
const stays = () => {
  followsUntil = 0;
  for (const type of ["keydown", "pointerdown"]) removeEventListener(type, stays, true);
};
function follows(answer: boolean) {
  followsUntil = Date.now() + 8000;
  answered = answer;
  // the key or the click that runs it is on its way still
  setTimeout(() => {
    for (const type of ["keydown", "pointerdown"]) addEventListener(type, stays, true);
  });
}
/** The view that the call made right after this brings to the front takes the keys: for a button of a
 * view or a client half whose command shows where the person goes on (New Chat, Edit as Text). A menu's
 * commands do so by themselves (`runOn` "run"). */
export const keysFollow = (): void => follows(true);
/** Whether the view that comes to the front now, as `model` asks, takes the keys: a command run here
 * asked for it, once (`ran`), or this page's own call did (`own`), which goes on with the answer just
 * given here or with what was pressed (`keysFollow`). One that comes from elsewhere meanwhile (a file clicked just before the command) does
 * not. Never on a touch screen, where a field that takes them opens the keyboard. */
export function takesKeys(model: unknown, member = false): boolean {
  const focus = (model as Json)?.focus;
  // a client half's call names no page: what it shows its member is in their own view (`member`)
  const own = focus?.own || (member && focus?.page === undefined);
  if (!focus?.ran && !(own && answered)) return false;
  const takes = Date.now() < followsUntil && !matchMedia("(pointer: coarse)").matches;
  stays();
  return takes;
}

/** Whether the view that comes to the front now was asked for on this page, by a click in a view or a
 * command: what comes from elsewhere (an agent, another page) names no page, or another. */
export const askedHere = (model: unknown): boolean => (model as Json)?.focus?.page === PAGE;

/** Runs an action of a view object; answers whether the runtime took it. */
export const askOn = (client: ClientStub, surfaceId: string, name: string, context: Json = {}) => {
  const answer = name === "answer" && context.choice !== "cancel";
  if (name === "run" || answer) follows(answer);
  return client.run(surfaceId, {
    name,
    context: name === "run" ? { page: PAGE, ...context } : context,
  });
};

/** Runs a menu item's command by the `run` action of a view object that everyone shares; for a
 * member who only reads, by their own view's: the shared ones take no action of theirs. */
const TOGGLE_THEME = "system.workbench/toggle-theme";
export function runCommand(client: ClientStub, surfaceId: string, context: Json): Promise<unknown> {
  const { view, level } = memberOf(client);
  // as the system's, the theme is known to this page alone
  const shown = document.documentElement.classList.contains("dark") ? "dark" : "light";
  const asked = context.command === TOGGLE_THEME ? { ...context, args: { shown } } : context;
  return askOn(client, view && level === "read" ? view : surfaceId, "run", asked);
}

/** Runs a command that opens a view, which comes to the front nowhere. */
export function openBehind(client: ClientStub, command: string): void {
  const { view, level } = memberOf(client);
  const context = { command, args: {}, page: "" };
  void client.run(view && level === "read" ? view : "workbench", { name: "run", context });
}

/** `askOn`, its answer left to the page, which tells a refusal. */
export const runOn = (client: ClientStub, surfaceId: string, name: string, context: Json = {}) => {
  void askOn(client, surfaceId, name, context);
};

/** How long a key waits for what was picked just before it (ms). */
const PICK_WAIT = 2000;
/** What was picked and the runtime has not taken yet. */
const picks = new Set<Promise<unknown>>();

/** `runOn` for an action that picks what commands act on (a click on a file, the cursor's keys): a
 * key pressed right after it runs its command once the runtime knows of it, not on what was picked
 * before. */
export function pickOn(client: ClientStub, surfaceId: string, name: string, context: Json = {}) {
  const asked = Promise.resolve(askOn(client, surfaceId, name, context));
  const taken: Promise<void> = asked.then(
    () => void picks.delete(taken),
    () => void picks.delete(taken),
  );
  picks.add(taken);
  return asked;
}

/** Runs `then` once what was picked is taken: at once when nothing waits. */
function afterPicks(then: () => void): void {
  if (!picks.size) {
    then();
    return;
  }
  const late = new Promise((r) => setTimeout(r, PICK_WAIT));
  void Promise.race([Promise.all(picks), late]).then(then);
}

/** The workbench object's menus, without what the page's member may not run. */
export function useMenus(client: ClientStub, menus: Json): Json {
  const level = useLevel(client);
  return useMemo(
    () => ({
      ...menus,
      bar: ((menus?.bar ?? []) as Json[]).map((m) => ({ ...m, items: allowed(m.items, level) })),
      commands: allowed(menus?.commands, level),
      context: allowed(menus?.context, level),
      status: allowed(menus?.status, level),
      activity: allowed(menus?.activity, level),
      start: allowed(menus?.start, level),
    }),
    [menus, level],
  );
}

/** An open menu or dialog has the keys; a floating window (DockView's, a dialog that is not
 * modal) leaves them. */
const ASKING = '[role=menu], [role=dialog]:not([aria-modal="false"])';

/** The day it is here, as "2026-12-25". */
const today = (now = new Date()) =>
  [now.getFullYear(), now.getMonth() + 1, now.getDate()]
    .map((n, i) => String(n).padStart(i ? 2 : 4, "0"))
    .join("-");

/** An item's arguments; with the view in front, for an item about it (`page: "view"`), or the day
 * (`page: "today"`). */
export const argsOf = (item: MenuItem): Json => ({
  ...(item.args ?? {}),
  ...(item.page === "view" && frontView() ? { view: frontView() } : {}),
  ...(item.page === "today" ? { date: today() } : {}),
});

/** This page, among its member's: the id its connection claims, sent with each command it runs
 * (`run`), so that the view the command shows comes to the front here alone (the workbench's `focus`
 * on a page). */
export const PAGE = `page-${Math.random().toString(36).slice(2)}`;

/** The last request `focusRequest` gave: kept while the page lives, as the dock is drawn again
 * (another width, another direction), so none is followed twice. */
let followed = 0;

/** The view the runtime newly asks this page to bring to the front, in a changed model: the
 * workbench's `focus` (every page's), or the member's own (`own`), when this page asked or it is for
 * every page of theirs. */
export function focusRequest(model: unknown, own: boolean): string | undefined {
  const focus = (model as Json)?.focus as { id: string; n: number; page?: string } | undefined;
  if (!focus || focus.n <= followed || (own && focus.page !== undefined && focus.page !== PAGE))
    return undefined;
  if (focus.page === undefined && focus.n <= before) return undefined;
  followed = focus.n;
  return String(focus.id);
}

/** The last request made before this page started. */
let before = 0;
/** Passes over the first `asked` requests made to every page: a file the member closed since must
 * not come back, whenever this page learns of them. One this page made itself is still followed. */
export function passOver(asked: number): void {
  before = asked;
}

const placed = (items: MenuItem[], select: (item: MenuItem) => void): Placed[] =>
  items.map((item) => ({
    label: item.title,
    icon: item.icon,
    hint: item.key,
    group: item.group,
    order: item.order,
    destructive: item.destructive === true,
    onSelect: () => select(item),
  }));

/** Menu entries from items, in the menu's `groups`. */
export const menuEntries = (
  items: MenuItem[],
  groups: MenuGroupModel[] | undefined,
  select: (item: MenuItem) => void,
): PointMenuEntry[] => arrange(placed(items, select), groups);

/** A context menu of a view object's `/menu` items that apply to `kind`, in its `/menuGroups`: each runs the object's
 * `run` action with the item's command and the entry's URI. `more` gives items asked for when the
 * menu opens, which run with their own arguments: the menu waits a moment for them and shows each
 * in the group it names; those that come later stand after the others, so that nothing moves under
 * the pointer. `own`
 * does an item in the page instead: whether it did. */
export function useContextMenu(
  p: Pick<ComponentProps, "client" | "surfaceId">,
  more?: (uri: string, kind: string) => Promise<MenuItem[]>,
  own?: (item: MenuItem, uri: string) => boolean,
) {
  const t = useT();
  const narrow = useNarrow();
  const [open, setOpen] = useState<{ x: number; y: number; uri: string; kind: string }>();
  /** The items `more` gave for the menu at `at`, and whether they were there when it opened. */
  const [offered, setOffered] = useState<{ at: object; items: MenuItem[]; intime: boolean }>();
  /** The menu last asked for: an answer for an earlier one opens nothing. */
  const asked = useRef<object | null>(null);
  /** What had the keys before the menu. */
  const before = useRef<HTMLElement | null>(null);
  const model = p.client.model(p.surfaceId) as Json;
  const level = useLevel(p.client);
  const menu = allowed((model?.menu ?? []) as MenuItem[], level);
  const shown = open ? menu.filter((m) => !m.when || m.when.includes(open.kind)) : [];
  const groups: MenuGroupModel[] = model?.menuGroups ?? [];
  const given = offered && offered.at === open ? offered : undefined;
  const others = offeredMenus(given?.items ?? [], given?.intime ? groups : []);
  const unfold = (all: MenuGroupModel[]) => (narrow ? unfolded(all) : all);
  const theirs = new Set<MenuItem>(others.items);
  const select = (item: MenuItem) => {
    if (theirs.has(item)) return act(item, {});
    const uri = open?.uri ?? "";
    own?.(item, uri) || runPageItem(item, uri) || act(item, { uri });
  };
  const act = (item: MenuItem, { uri }: { uri?: string }) => {
    const args = item.args ?? {};
    // their own view has no selection to follow: the entry is an argument there
    if (level === "read")
      runCommand(p.client, p.surfaceId, {
        command: item.command,
        args: { ...args, ...(uri ? { uri } : {}) },
      });
    else
      runOn(p.client, p.surfaceId, "run", { command: item.command, ...(uri ? { uri } : {}), args });
  };
  const element = open ? (
    <PointMenu
      label={t("menu.context", "Context menu")}
      at={open}
      items={[
        ...menuEntries(
          given?.intime ? [...shown, ...others.items] : shown,
          unfold(given?.intime ? [...groups, ...others.groups] : groups),
          select,
        ),
        ...(given && !given.intime
          ? menuEntries(others.items, unfold(others.groups), select)
          : []
        ).map((item, i) => (i === 0 ? { ...item, separator: true } : item)),
      ]}
      onClose={() => {
        setOpen(undefined);
        // the keys go back to what had them, unless something took them (a dialog, a view)
        setTimeout(() => {
          if (!document.activeElement || document.activeElement === document.body)
            before.current?.focus({ preventScroll: true });
        });
      }}
    />
  ) : null;
  return {
    element,
    show: (
      e: { clientX: number; clientY: number; preventDefault(): void },
      uri: string,
      kind: string,
    ) => {
      e.preventDefault();
      before.current = document.activeElement as HTMLElement | null;
      const at = { x: e.clientX, y: e.clientY, uri, kind };
      asked.current = at;
      if (!more) return setOpen(at);
      let opened = false;
      const appear = () => {
        if (opened || asked.current !== at) return;
        opened = true;
        setOpen(at);
      };
      const timer = setTimeout(appear, OFFERS_WAIT);
      more(uri, kind)
        .then(
          (items) => {
            if (asked.current === at) setOffered({ at, items, intime: !opened });
          },
          () => {}, // the menu without them
        )
        .finally(() => {
          clearTimeout(timer);
          appear();
        });
    },
  };
}

/** Dragged entries travel as URIs, one per line. */
export const DRAG_TYPE = "application/x-statewalker-files";

export const dragProps = (uris: () => string[]) => ({
  draggable: true,
  onDragStart: (e: React.DragEvent) => {
    const list = uris().join("\n");
    e.dataTransfer.setData(DRAG_TYPE, list);
    e.dataTransfer.setData("text/uri-list", list);
    e.dataTransfer.effectAllowed = "copyMove";
  },
});

/** A drop target that runs the object's `drop` action with `to`. With `onFiles` it takes files of
 * the computer too, and gives it what was dropped (`droppedFiles` reads it) and `to`; `only`: these
 * alone. */
export function useDrop(
  p: Pick<ComponentProps, "client" | "surfaceId">,
  to: string | undefined,
  onFiles?: (dropped: DataTransfer, to: string) => void,
  only = false,
) {
  const [over, setOver] = useState(false);
  if (!to) return { over: false, props: {} };
  return {
    over,
    props: {
      onDragOver: (e: React.DragEvent) => {
        // the page's own entries, else files of the computer
        const files = !e.dataTransfer.types.includes(DRAG_TYPE);
        if (files ? !onFiles || !e.dataTransfer.types.includes("Files") : only) return;
        e.preventDefault();
        e.stopPropagation();
        if (files) e.dataTransfer.dropEffect = "copy";
        setOver(true);
      },
      onDragLeave: () => setOver(false),
      onDrop: (e: React.DragEvent) => {
        setOver(false);
        const from = e.dataTransfer.getData(DRAG_TYPE);
        const files = !from && e.dataTransfer.types.includes("Files");
        if (files ? !onFiles : !from || only) return;
        e.preventDefault();
        e.stopPropagation();
        if (files) return onFiles?.(e.dataTransfer, to);
        runOn(p.client, p.surfaceId, "drop", { from: from.split("\n"), to });
      },
    },
  };
}

// ---- keys -------------------------------------------------------------------------------------

/**
 * A view object's menu items (its data at `menu`, "toolbar" by default) as a row of buttons: an
 * item with an icon shows the icon (its title the tooltip and the accessible name), any other its
 * title. A click runs the object's `run` action with the item's command. The row is the kit's
 * Toolbar: one tab stop, the arrow keys between the buttons.
 */
export function Toolbar({ client, surfaceId, props }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const items: MenuItem[] = useAllowed(client, model[String(props.menu ?? "toolbar")]);
  return (
    <ToolbarRow className="flex-nowrap gap-0.5">
      {items.map((item) => (
        <ToolbarButton
          key={`${item.command}-${item.title}`}
          size={item.icon ? "icon" : "sm"}
          className={item.icon ? "size-8" : undefined}
          title={item.title}
          aria-label={item.title}
          onClick={() =>
            runPageItem(item) ||
            runCommand(client, surfaceId, { command: item.command, args: item.args })
          }
        >
          {item.icon ? <Icon name={item.icon} /> : item.title}
        </ToolbarButton>
      ))}
    </ToolbarRow>
  );
}

// ---- the workbench ---------------------------------------------------------------------------

type BarEntry = Placed<
  PointMenuEntry & { disabled?: boolean; checked?: boolean; items?: PointMenuEntry[] }
>;

/** The titles of the menus an editor may bring with it. */
const TOOL_MENUS: Record<string, string> = {
  edit: "Edit",
  insert: "Insert",
  format: "Format",
  data: "Data",
  run: "Run",
};

const capital = (id: string) => id.charAt(0).toUpperCase() + id.slice(1);

/** The menu bar's menus with those only the document worked in has (Format), after Edit. */
function withToolMenus(
  menus: Json[],
  tools: readonly EditorTool[] | undefined,
  t: ReturnType<typeof useT>,
): Json[] {
  const known = new Set(menus.map((m) => m.id));
  const own = [
    ...new Set((tools ?? []).flatMap((i) => (i.menu && i.menu !== "statusbar" ? [i.menu] : []))),
  ]
    .filter((id) => !known.has(id))
    .map((id) => ({ id, title: t(`menu.${id}`, TOOL_MENUS[id] ?? capital(id)), items: [] }));
  const at = menus.findIndex((m) => m.id === "edit") + 1 || menus.findIndex((m) => m.id !== "file");
  return at < 0 ? [...menus, ...own] : [...menus.slice(0, at), ...own, ...menus.slice(at)];
}

/** The entries of a menu that act on the document worked in. The Edit menu always has Undo and
 * Redo, greyed when there is nothing to undo or no document. */
function toolEntries(
  menu: string,
  tools: readonly EditorTool[] = [],
  t: ReturnType<typeof useT>,
): BarEntry[] {
  // a number and a text say something in the toolbox: a menu has nothing to do with them
  const own = tools.filter(
    (i) => i.menu === menu && (!i.value || i.value.type === "choice" || menu === "statusbar"),
  );
  const none = (id: string, label: readonly [string, string], icon: string, key: string) =>
    own.some((i) => i.id === id)
      ? []
      : [{ id, label, icon, key, group: "undo", enabled: false, run() {} }];
  const all: EditorTool[] =
    menu === "edit"
      ? [
          ...none("undo", ["tools.undo", "Undo"], "undo-2", "Ctrl+Z"),
          ...none("redo", ["tools.redo", "Redo"], "redo-2", "Ctrl+Shift+Z"),
          ...own,
        ]
      : own;
  return all.map((tool) => ({
    label: typeof tool.label === "string" ? tool.label : t(...tool.label),
    icon: tool.icon,
    hint: tool.key,
    group: tool.group,
    disabled: tool.enabled === false,
    checked: tool.pressed,
    items: choicesOf(tool),
    onSelect: () => tool.run?.(),
  }));
}

const TEXT_EDITS = [
  ["cut", "Cut", "scissors", "Ctrl+X"],
  ["copy", "Copy", "copy", "Ctrl+C"],
  ["paste", "Paste", "clipboard-paste", "Ctrl+V"],
  ["delete", "Delete", "eraser", "Delete"],
] as const;

/** What the Edit menu does with the selection of the text `at`. */
export const textEntries = (at: HTMLElement, t: ReturnType<typeof useT>): BarEntry[] =>
  TEXT_EDITS.map(([what, label, icon, hint]) => ({
    label: t(`tools.${what}`, label),
    icon,
    hint,
    group: "clipboard",
    onSelect: () => editText(at, what),
  }));

/** The entries of a menu of the bar, or of one of its submenus. */
function BarEntries({ items }: { items: BarEntry[] }) {
  const icons = items.some((x) => x.icon || x.checked);
  const content = (item: BarEntry) => (
    <>
      {icons ? (
        item.checked ? (
          <Icon name="check" className="size-4" />
        ) : item.icon ? (
          <Icon name={item.icon} className="size-4 text-muted-foreground" />
        ) : (
          <span className="size-4" />
        )
      ) : null}
      <span className="flex-1">{item.label}</span>
    </>
  );
  return items.map((item, i) => (
    <Fragment key={`${item.label}-${i}`}>
      {item.separator && i > 0 ? <MenubarSeparator /> : null}
      {item.heading ? (
        <MenubarLabel className="py-1 text-xs font-normal text-muted-foreground">
          {item.heading}
        </MenubarLabel>
      ) : null}
      {item.items ? (
        <MenubarSub>
          <MenubarSubTrigger>{content(item)}</MenubarSubTrigger>
          <MenubarSubContent className="z-[1000] min-w-48" collisionPadding={4}>
            <BarEntries items={item.items} />
          </MenubarSubContent>
        </MenubarSub>
      ) : (
        <MenubarItem
          variant={item.destructive ? "destructive" : "default"}
          disabled={item.disabled}
          onSelect={() => item.onSelect()}
        >
          {content(item)}
          {item.hint ? <MenubarShortcut>{item.hint}</MenubarShortcut> : null}
        </MenubarItem>
      )}
    </Fragment>
  ));
}

/** Opens the commands' list (Ctrl+P), as a button of the page does; the workbench gives it. */
export const commandList = { open() {} };
/** The list of every view the View menu shows, as the icon bar's button opens it. */
export const viewList = { open() {} };

/** The menu bar: shadcn's Menubar (statewalker-platform#289), one menu per bar menu, its triggers
 * sharing keyboard navigation (arrows between menus), each menu's entries in its groups (`arrange`)
 * with their icons and key hints, the page's own items for that menu among them. */
export function MenuBar({
  menus: given,
  tools,
  hidden = false,
  run,
}: {
  menus: Json[];
  /** One button opens them all, each menu a submenu. */
  hidden?: boolean;
  /** Those of the document worked in: their entries come first in their groups. */
  tools?: readonly EditorTool[];
  run(item: MenuItem): void;
}) {
  const page = useContext(PageItems);
  const t = useT();
  const narrow = useNarrow();
  const menus = withToolMenus(given, tools, t);
  const text = useSyncExternalStore(textStore.subscribe, textStore.get);
  const itemsOf = (m: Json): BarEntry[] =>
    arrange(
      [
        ...toolEntries(m.id, tools, t),
        // while a text is written, Edit is about its selection: what has a key there acts on the files
        ...(m.id === "edit" && text
          ? [
              ...textEntries(text, t),
              ...placed(
                (m.items ?? []).filter((i: MenuItem) => !i.key),
                run,
              ),
            ]
          : placed(m.items ?? [], run)),
        ...(page[m.id] ?? []),
      ],
      narrow ? unfolded(m.groups) : m.groups,
    );
  const className = "h-auto gap-0.5 border-0 bg-transparent p-0 shadow-none";
  const all = t("menu.all", "Menu");
  if (hidden)
    return (
      <Menubar aria-label={t("menu.bar", "Menu bar")} className={className}>
        <MenubarMenu>
          <MenubarTrigger
            className="p-1.5 text-muted-foreground hover:bg-accent"
            aria-label={all}
            title={all}
          >
            <Icon name="menu" className="size-4" />
          </MenubarTrigger>
          <MenubarContent aria-label={all} className="z-[1000] min-w-48" collisionPadding={4}>
            <BarEntries
              items={menus.map((m) => ({ label: m.title, items: itemsOf(m), onSelect() {} }))}
            />
          </MenubarContent>
        </MenubarMenu>
      </Menubar>
    );
  return (
    <Menubar aria-label={t("menu.bar", "Menu bar")} className={className}>
      {menus.map((m) => {
        const items = itemsOf(m);
        return (
          <MenubarMenu key={m.id}>
            <MenubarTrigger className="px-2.5 hover:bg-accent">{m.title}</MenubarTrigger>
            <MenubarContent aria-label={m.title} className="z-[1000] min-w-48" collisionPadding={4}>
              <BarEntries items={items} />
            </MenubarContent>
          </MenubarMenu>
        );
      })}
    </Menubar>
  );
}

/** What the bell lists: this page's runtime's notices, in this browser. */
export const pageNotices = new Notices(() => `statewalker.notices:${RUNTIME}`);

/** Over a file open in an editor that nobody can change (`locked`), or for a member who only reads (`text`: what an editor's view holds;
 * a viewer has none, but one that also edits says so, `editable`). */
export function OnlyReadNote({ client, surfaceId }: { client: ClientStub; surfaceId: string }) {
  const t = useT();
  const level = useLevel(client);
  const model = useModel(client, surfaceId);
  if (model.locked !== true && level !== "read") return null;
  if (typeof model.text !== "string" && model.editable !== true && model.locked !== true)
    return null;
  return (
    <p role="note" className="mb-2 rounded-md border px-3 py-1.5 text-muted-foreground text-xs">
      {model.locked === true
        ? t("reading.locked", "Read-only: nothing can be changed in this folder.")
        : t("reading.file", "You can read this file. To change it, ask the owner to let you edit.")}
    </p>
  );
}

/** Notifications shown as shadcn's toasts (Sonner): each shown for 6 s once it arrives on this
 * page (those already there are not shown again). A notification's actions are its buttons
 * (Sonner's action and cancel: two at most), each running its command as a menu item does;
 * closing one dismisses it. The toasts are drawn by the page's one `Toaster` (`Toasts`): a
 * member's own notifications (their dialogs view, #415) join the workbench's there. Each is also
 * kept in the bell's list (`pageNotices`), under `source`, the view object it is in. */
export function useToasts(
  source: string,
  notes: Json[],
  run: (item: { command: string; args: Json }) => void,
  dismiss: (id: string) => void,
  withdrawn?: string[],
) {
  // a runtime that started again counts its ids from one: a notification is its id and its time
  const seen = useRef(new Set<string>(notes.map(noticeKey)));
  useEffect(() => {
    pageNotices.update(
      source,
      notes,
      (note, action) => {
        run(action);
        dismiss(note.id);
        toast.dismiss(noticeKey(note));
      },
      withdrawn,
    );
    // what is over, such as "Working on it…", is not left beside what came of it
    for (const key of withdrawn ?? []) if (seen.current.delete(key)) toast.dismiss(key);
    for (const n of notes)
      if (!seen.current.has(noticeKey(n))) {
        seen.current.add(noticeKey(n));
        if (n.quiet) continue; // the bell's list alone
        const show =
          n.level === "error"
            ? toast.error
            : n.level === "success"
              ? toast.success
              : n.level === "warning"
                ? toast.warning
                : toast.info;
        const [first, second] = ((n.actions ?? []) as Json[]).map((a) => ({
          label: String(a.label),
          // Sonner closes the toast without its onDismiss: dismissed here
          onClick: () => {
            run({ command: String(a.command), args: a.args ?? {} });
            dismiss(n.id);
          },
        }));
        show(String(n.message), {
          id: noticeKey(n),
          duration: 6000,
          onDismiss: () => dismiss(n.id),
          ...(first ? { action: first } : {}),
          ...(second ? { cancel: second } : {}),
        });
      }
  }, [source, notes, run, dismiss, withdrawn]);
}

/** Where the toasts are on a phone: above the bar at its foot. */
const TOASTS_ABOVE = { bottom: "calc(4rem + env(safe-area-inset-bottom))", right: 16, left: 16 };

/** The workbench's notifications as toasts (`useToasts`; the runtime keeps the last 20 for
 * everyone, and closing one dismisses it for everyone), at most four at a time, and the page's
 * one `Toaster`. */
export function Toasts({
  notes,
  run,
  dismiss,
}: {
  notes: Json[];
  run(item: { command: string; args: Json }): void;
  dismiss(id: string): void;
}) {
  const t = useT();
  const narrow = useNarrow();
  useToasts("workbench", notes, run, dismiss);
  useEffect(
    () =>
      onRefused(() =>
        // one, however often it is tried
        toast.info(
          t("reading.refused", "You can only read here. Ask the owner to let you change things."),
          { id: "reading.refused" },
        ),
      ),
    [t],
  );
  const unprotected = t(
    "place.unprotected",
    "This browser may clear the application when its disk runs low",
  );
  useEffect(() => {
    // work taken offline in a browser that did not agree to keep it (place-settings.tsx)
    void moving
      .unprotected()
      .then((yes) => yes && toast.warning(unprotected, { duration: 15_000 }));
  }, [unprotected]);
  const [only, linkOne] = [
    t(
      "you.onlyKey.told",
      "Only this browser opens your name here. Add another way in, so that you can come back.",
    ),
    t("you.onlyKey.add", "Add One…"),
  ];
  const open = useRef(run);
  open.current = run;
  useEffect(() => {
    void tellOnlyKey(() =>
      toast.info(only, {
        id: "you.onlyKey",
        duration: 15_000,
        action: {
          label: linkOne,
          onClick: () => open.current({ command: ShowSettings.id, args: { group: "you" } }),
        },
      }),
    );
  }, [only, linkOne]);
  // in the body, as the dialogs are: inside the page's fixed root an open dialog would cover them
  return createPortal(
    <Toaster
      position="bottom-right"
      visibleToasts={4}
      {...(narrow ? { offset: TOASTS_ABOVE, mobileOffset: TOASTS_ABOVE } : {})}
      closeButton
      containerAriaLabel={t("notifications", "Notifications")}
    />,
    document.body,
  );
}

/** The status bar at the page's foot: the items fragments put in `system.workbench/statusbar`, at
 * its start or end, an item with `when` only while one of those surfaces is in front (`active`). */
export function StatusBar({
  items,
  active,
  run,
}: {
  items: MenuItem[];
  active?: string;
  run(item: MenuItem): void;
}) {
  const t = useT();
  const shown = items.filter((i) => !i.when?.length || (active && i.when.includes(active)));
  // what the document worked in says of itself: its cursor's line, its language
  const said = toolEntries("statusbar", useTools(), t);
  if (!shown.length && !said.length) return null;
  const button = (item: MenuItem) => (
    <Button
      key={`${item.command}:${item.title}`}
      variant="ghost"
      size="sm"
      className="h-6 gap-1 px-2 text-xs font-normal"
      onClick={() => run(item)}
    >
      {item.icon ? <Icon name={item.icon} className="size-3.5" /> : null}
      {item.title}
    </Button>
  );
  return (
    <footer className="sw-bar flex items-center gap-1 border-t px-2 py-0.5">
      {shown.filter((i) => i.align !== "end").map(button)}
      <span className="ms-auto flex items-center gap-1">
        {said.map((entry, i) => (
          <Button
            // biome-ignore lint/suspicious/noArrayIndexKey: each keeps its place, its text changes
            key={i}
            variant="ghost"
            size="sm"
            className="h-6 gap-1 px-2 font-normal text-xs tabular-nums"
            onClick={entry.onSelect}
          >
            {entry.icon ? <Icon name={entry.icon} plain className="size-3.5" /> : null}
            {entry.label}
          </Button>
        ))}
        {shown.filter((i) => i.align === "end").map(button)}
      </span>
    </footer>
  );
}

/** The workbench object as the page shows it: the menu bar, the dialog, the toasts; and its keys. */
const COMMANDS_KEY = "Ctrl+P";

/** What the fragments find by the text typed (files, chats, todos), as items of the picker. */
async function thingsFound(query: string): Promise<PickerItem[]> {
  const { found } = (await rt("run", "system.workbench/find-things", { query })) as {
    found: {
      title: string;
      kind: string;
      icon?: string;
      detail?: string;
      command: string;
      args?: Record<string, unknown>;
    }[];
  };
  return found.map(({ title, kind, icon, detail, command, args }, i) => ({
    id: `found:${i}:${command}`,
    label: title,
    detail: [kind, detail].filter(Boolean).join(" · "),
    ...(icon && { icon }),
    choose: { command, ...(args && { args }) },
  }));
}

/** Every item of the menu bar, to find by its name: what the document worked in can do now, the
 * runtime's and the page's; then the runtime's commands that only this list has (`others`). */
function commandPicker(
  menus: Json[],
  others: MenuItem[],
  tools: readonly EditorTool[] | undefined,
  t: ReturnType<typeof useT>,
  page: Record<string, Placed[]>,
  run: (item: MenuItem) => void,
) {
  const all: Json[] = [...withToolMenus(menus, tools, t), { id: "commands", items: others }];
  const items = all.flatMap((m: Json) => [
    ...toolEntries(m.id, tools, t)
      .filter((entry) => !entry.disabled)
      // a tool with a value is one entry for each thing it can be: "Zoom: Fit Width"
      .flatMap((entry) =>
        entry.items
          ? entry.items.map((choice) => ({
              ...entry,
              label: `${entry.label}: ${choice.label}`,
              onSelect: choice.onSelect,
            }))
          : [entry],
      )
      .map(
        (entry, i): PickerItem => ({
          id: `${m.id}:tool:${i}`,
          label: entry.label,
          detail: m.title,
          icon: entry.icon,
          hint: entry.hint,
          choose: entry.onSelect,
        }),
      ),
    ...((m.items ?? []) as MenuItem[]).map(
      (item, i): PickerItem => ({
        id: `${m.id}:${item.command}:${i}`,
        label: item.title,
        detail: m.title,
        words: item.keywords,
        acts: !!item.access && item.access !== "read",
        icon: item.icon,
        hint: item.key,
        choose: () => run(item),
      }),
    ),
    ...(page[m.id] ?? [])
      .filter((entry) => entry.hint !== COMMANDS_KEY)
      .map(
        (entry, i): PickerItem => ({
          id: `${m.id}:page:${i}`,
          label: entry.label,
          detail: m.title,
          words: entry.words,
          icon: entry.icon,
          hint: entry.hint,
          choose: entry.onSelect,
        }),
      ),
  ]);
  return {
    title: ["picker.commands", "Commands"] as const,
    placeholder: ["picker.findCommand", "Find a command, a file, a chat…"] as const,
    items: () => items,
    more: thingsFound,
  };
}

/** The View menu's commands that open something, to find by name; beside each, its place in the
 * application and in their order, else its group. Then the pages of the settings (`pages`). */
function viewPicker(
  menu: Json,
  pages: MenuItem[],
  settings: string,
  run: (item: MenuItem) => void,
  locale: string,
) {
  const groups = (menu?.groups ?? []) as MenuGroupModel[];
  const rank = (item: MenuItem) => groups.findIndex((g) => g.id === item.group);
  // how the page looks is no view
  const views = ((menu?.items ?? []) as MenuItem[])
    .filter((item) => item.group !== "appearance")
    .sort((a, b) => rank(a) - rank(b));
  const places = appPlaces.list();
  const order = places.flatMap((p) => appPlaces.commands(p));
  const at = (item: MenuItem) => order.indexOf(item.command) >>> 0;
  views.sort((a, b) => at(a) - at(b));
  const items = [...views, ...pages].map((item, i): PickerItem => {
    const named = places.filter((p) => appPlaces.commands(p).includes(item.command));
    const detail = named.length
      ? named.map((p) => inLocale(p.title, locale)).join(", ")
      : pages.includes(item)
        ? settings
        : groups.find((g) => g.id === item.group)?.title;
    return {
      id: `${item.command}:${i}`,
      label: item.title,
      ...(detail ? { detail } : {}),
      words: item.keywords,
      acts: !!item.access && item.access !== "read",
      icon: item.icon,
      hint: item.key,
      choose: () => run(item),
    };
  });
  return {
    title: ["views.all", "All Views"] as const,
    placeholder: ["views.find", "Find a view"] as const,
    items: () => items,
  };
}

export function Workbench({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  const run = (item: MenuItem) =>
    runPageItem(item) ||
    runCommand(client, surfaceId, { command: item.command, args: argsOf(item) });
  const menus = useMenus(client, model.menus);
  const tools = useTools();
  // The keys of the Edit menu and of the context menus act on what is selected in another view (a
  // file in the explorer): they are not for a key pressed in a document.
  const [keyed, everywhere] = useMemo(() => {
    const byKey = (items: MenuItem[]) => [
      ...new Map(items.filter((i) => i.key).map((i) => [i.key, i])).values(),
    ];
    const bar: Json[] = menus.bar;
    const context: MenuItem[] = menus.context;
    const others: MenuItem[] = menus.commands;
    const selection = new Set(
      [...context, ...bar.filter((m) => m.id === "edit").flatMap((m) => m.items)].map((i) => i.key),
    );
    const all = byKey([...bar.flatMap((m) => m.items), ...others, ...context]);
    return [all, all.filter((i) => !selection.has(i.key))];
  }, [menus]);
  const dialog = model.dialog;
  const t = useT();
  const narrow = useNarrow();
  const { locale } = useContext(PageTexts);
  const given = useContext(PageItems);
  // a menu left with nothing goes, unless the page has something for it, or the document (Edit)
  const bar: Json[] = menus.bar
    .filter(
      (m: Json) => m.items.length || m.id === "edit" || m.id === "view" || given[m.id]?.length,
    )
    .map((m: Json) =>
      m.id === "view"
        ? menuOfPlaces(m, appPlaces.list(), locale, {
            others: t("places.others", "Other Views"),
            perspective: t("perspective", "Perspective"),
          })
        : m,
    );
  useEffect(() => showsMenus(bar as Parameters<typeof showsMenus>[0]));
  const page: Record<string, Placed[]> = {
    ...given,
    view: [
      ...(given.view ?? []),
      {
        label: t("menu.commands", "Find a Command…"),
        icon: "search",
        hint: COMMANDS_KEY,
        group: "commands",
        onSelect: () => openPicker(commandPicker(bar, menus.commands, tools, t, page, run)),
      },
    ],
  };
  useEffect(() => {
    viewList.open = () =>
      openPicker(
        viewPicker(
          bar.find((m) => m.id === "view"),
          (menus.commands as MenuItem[]).filter((item) => item.menu === "settings"),
          t("settings.title", "Settings"),
          run,
          locale,
        ),
      );
    commandList.open = () => page.view?.at(-1)?.onSelect();
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { document: inDocument, tool } = keyOwner(e);
      // a key the document worked in uses is its own; an editor typed in has taken its by now
      const own =
        e.defaultPrevented || tool
          ? undefined
          : Object.values(page)
              .flat()
              .find((i) => i.hint && matches(i.hint, e));
      if (own) {
        // never the browser's (printing, opening a file), even while a dialog waits
        e.preventDefault();
        if (picking() || (!dialog && !document.querySelector(ASKING))) own.onSelect();
        return;
      }
      const busy = dialog || document.querySelector(ASKING);
      // about the view in front (its help) or the project worked in (its build), whatever is typed
      // in it; never the browser's own
      const about = e.defaultPrevented
        ? undefined
        : keyed.find((i) => (i.page === "view" || i.menu === "run") && i.key && matches(i.key, e));
      if (about) {
        e.preventDefault();
        if (!busy) run(about);
        return;
      }
      if (busy) return;
      if (typing(e.target)) {
        // New File… (Alt+N) and the like, which are about nothing in the text
        const free =
          e.defaultPrevented || !typesNothing(e)
            ? undefined
            : everywhere.find((i) => i.key && matches(i.key, e));
        if (!free) return;
        e.preventDefault();
        return run(free);
      }
      if (tool) {
        e.preventDefault();
        return tool.run?.();
      }
      const item = (inDocument ? everywhere : keyed).find((i) => i.key && matches(i.key, e));
      if (!item) return;
      e.preventDefault();
      afterPicks(() => run(item));
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });
  return (
    <>
      <PageItems.Provider value={page}>
        <MenuBar
          menus={bar}
          tools={tools}
          run={run}
          hidden={narrow || model.menuBar === false || pageFrame() === "assistant"}
        />
      </PageItems.Provider>
      <PickerDialog
        t={t}
        run={(command, args) => runCommand(client, surfaceId, { command, args })}
      />
      {dialog ? (
        <DialogView
          key={dialog.id}
          dialog={dialog}
          answer={(choice, values) =>
            runOn(client, surfaceId, "answer", { id: dialog.id, choice, values })
          }
        />
      ) : null}
      <Toasts
        notes={model.notifications ?? []}
        run={(item) => runOn(client, surfaceId, "run", item)}
        dismiss={(id) => runOn(client, surfaceId, "dismiss", { id })}
      />
    </>
  );
}

/** A member's own dialogs view (an approval of their call, an agent's question in their turn):
 * the dialog on show, as the workbench draws its own; answered on this surface (#328). Their own
 * notifications (#415) as toasts, beside the workbench's. */
export function WorkbenchDialog({ client, surfaceId }: ComponentProps) {
  const model = useModel(client, surfaceId);
  // what was asked on this page, else on none; another page's dialog is not shown here
  const { onPages } = model;
  const dialog = onPages ? (onPages[PAGE] ?? onPages[""]) : model.dialog;
  useToasts(
    surfaceId,
    model.notifications ?? [],
    (item) => runOn(client, surfaceId, "run", item),
    (id) => runOn(client, surfaceId, "dismiss", { id }),
    model.withdrawn,
  );
  return dialog ? (
    <DialogView
      key={dialog.id}
      dialog={dialog}
      answer={(choice, values) =>
        runOn(client, surfaceId, "answer", { id: dialog.id, choice, values })
      }
    />
  ) : null;
}

/**
 * A phone (one surface at a time, taller rows): below 768 px wide, or narrower than a desktop
 * and below 480 px high, a phone held in landscape (Pixel 7: 863 × 360; #635).
 */
export const NARROW_QUERY = "(max-width: 767px), (max-width: 1023px) and (max-height: 479px)";

export function useNarrow() {
  return useMedia(NARROW_QUERY);
}

/** A touch screen (phone or tablet): 44 px tap targets, rows included (#635). */
export function useCoarse() {
  return useMedia("(pointer: coarse)");
}

/** Whether the media `query` matches, followed as it changes. */
function useMedia(query: string) {
  return useSyncExternalStore(
    (cb) => {
      const m = matchMedia(query);
      m.addEventListener("change", cb);
      return () => m.removeEventListener("change", cb);
    },
    () => matchMedia(query).matches,
  );
}
