import type { ActivationContext, Extension } from "@statewalker/kernel-legacy.core";
import type { CommandBus, CommandEntry } from "@statewalker/system.commands";
import {
  ACTIVITYBAR_POINT,
  COMMAND_FAILED_NOTIFICATION,
  DIALOGS_POINT,
  LAYOUTS_POINT,
  MENUS_POINT,
  NOTIFICATIONS_POINT,
  STATUSBAR_POINT,
  SYSTEM_WORKBENCH_ID,
  VIEWS_POINT,
} from "./archive.js";
import { type ActivityItem, buildActivitybar, buildStatusbar, type StatusItem } from "./bars.js";
import { WorkbenchError } from "./errors.js";
import {
  type ContextValue,
  instanceId,
  type OpenOptions,
  type OpenView,
  parseInstanceId,
  type UpdateOptions,
  type ViewPanel,
  viewOfId,
} from "./instances.js";
import {
  commandForKey,
  type KeyEventLike,
  normalizeChord,
  type WorkbenchKeybinding,
} from "./keybindings.js";
import { commandLabels, type TextOf, textOf, type WorkbenchL10n } from "./l10n.js";
import {
  DEVICE_MODES,
  type DeviceMode,
  defaultLayout,
  filterLayout,
  type LayoutContribution,
  layoutKey,
  placeView,
  readSavedLayout,
  renameView,
  setInstance,
  setSide,
  toSaved,
  viewsOf,
  type WorkbenchLayout,
  withoutViews,
  type Zone,
  zoneIn,
} from "./layout.js";
import { buildMenu, type MenuNode } from "./menus.js";
import {
  createRequests,
  type DialogRequest,
  dialogRequest,
  type NotificationRequest,
  notificationRequest,
  type Requests,
} from "./requests.js";
import type { WhenContext } from "./when.js";

/** A view contributed to the `views` point, as the workbench lists it. */
export interface ViewEntry {
  /** The view's identity, `<fragment-id>/<view-id>`. */
  readonly id: string;
  /** The view's id within its fragment. */
  readonly viewId: string;
  /** The contributing fragment. */
  readonly fragment: string;
  readonly title: string;
  /** The zone it opens in unless asked otherwise (`center` when it names none). */
  readonly zone: Zone;
  /** Whether it opens as instances (`open(id, zone, { instance })`), one tab each. */
  readonly multiple: boolean;
  /** Its tab's icon: a lucide icon's name in kebab case. */
  readonly icon?: string;
  readonly extension: Extension;
  /**
   * The view's component, resolved through the extension's lazy reference. Rejects with the
   * kernel's `ExtensionUnavailable` once the contributor is gone.
   */
  component<T = unknown>(): Promise<T>;
}

/**
 * Where docked surfaces come from (system.a2ui's surfaces, wired by the host): the workbench
 * shows them without knowing how they render.
 */
export interface SurfaceSource {
  /** The surface's default title, or `undefined` when the source holds no such surface. */
  title(surfaceId: string): string | undefined;
  /** The surface's component (in a browser, a React component rendering it). */
  component(surfaceId: string): unknown;
  /** Told when the surface enters (`true`) and leaves (`false`) the dock. */
  docked(surfaceId: string, docked: boolean): void;
  /**
   * Follow the surfaces the source drops (deleted by their sender, removed by the host): each
   * leaves the dock. Returns a disposer; the workbench subscribes while the source is set.
   */
  onRemoved?(listener: (surfaceId: string) => void): () => void;
}

/** A surface popped out into the dock. */
export interface DockedSurface {
  /** Its panel id, `surface:<surfaceId>`. */
  readonly id: string;
  readonly surfaceId: string;
  readonly title: string;
  /** The surface's component, from the source. */
  component<T = unknown>(): Promise<T>;
}

/** What the workbench shows: the views there are, those open in the order opened, and the dock. */
export interface WorkbenchState {
  readonly views: readonly ViewEntry[];
  /** The open views of the current device mode, zone by zone (centre, left, right, bottom). */
  readonly opened: readonly string[];
  /** The current device mode. */
  readonly mode: DeviceMode;
  /** The current mode's layout: its live views, per zone, and the active one. */
  readonly layout: WorkbenchLayout;
  /** The dialogs waiting for an answer, oldest first (the client shows the first). */
  readonly dialogs: readonly DialogRequest[];
  /** The notifications waiting for an answer or to be dismissed. */
  readonly notifications: readonly NotificationRequest[];
  readonly docked: readonly DockedSurface[];
}

/** The workbench model: which views exist and which are open. Rendered by `./client`. */
export interface Workbench {
  /** The live views, in the order their extensions are read. */
  views(): readonly ViewEntry[];
  /** The live view `id` (`<fragment-id>/<view-id>`). */
  view(id: string): ViewEntry | undefined;
  /**
   * The open views' identities in the current mode, zone by zone, in tab order: a view's id, or
   * an instance's (`instanceId(view, instance)`).
   */
  opened(): readonly string[];
  /**
   * Open the view `id` (or, with `options.instance`, an instance of a `multiple` view) at the
   * end of `zone` (its preferred zone by default) and make it active; one already open stays
   * where it is (moved when `zone` names another) and takes the input and title given; it is
   * made active when `options` are given or `id` names an instance (a plain `open(view)` of an
   * open view leaves the active view alone). Answers the identity opened. Throws `WorkbenchError` (`unknown-view`,
   * `not-multiple`).
   */
  open(id: string, zone?: Zone, options?: OpenOptions): string;
  /** Close the view or instance `id`, when open, without asking it (see `requestClose`). */
  close(id: string): void;
  /**
   * Close `id` after its panel's close vetoes (`onWillClose`) agree; answers whether it closed
   * (false when it was not open).
   */
  requestClose(id: string): Promise<boolean>;
  /**
   * Change the open `id` in place: a new instance (re-keyed: same zone and place, a new
   * identity), a new input, a new title. Answers its identity. Throws `WorkbenchError`
   * (`not-open`, `not-multiple`).
   */
  update(id: string, options: UpdateOptions): string;
  /** The identity `id` was re-keyed from by `update`, while it stays open. */
  previousId(id: string): string | undefined;
  /** The title of the open `id`: its panel's, its instance's, else its view's. */
  title(id: string): string;
  /** The input `id` was opened or updated with. */
  input(id: string): unknown;
  /** Whether its panel marked it dirty. */
  isDirty(id: string): boolean;
  /** Whether the centre view `id` shows beside the others (opened with `side`). */
  isSide(id: string): boolean;
  /** The open views as `list-views` lists them, zone by zone. */
  openViews(): readonly OpenView[];
  /** The panel the component of `id` gets (one per identity, kept across a re-key). */
  panel(id: string): ViewPanel;
  /**
   * The `when` context of the chrome: `activeView` and `activeInstance` (of `active`, the
   * layout's active view by default) and its panel's keys; with `target`, `view` (the view a
   * context or title menu is for) and the target's keys instead.
   */
  whenContext(options?: { readonly target?: string; readonly active?: string }): WhenContext;
  /** The current device mode (`desktop` until the host says otherwise). */
  mode(): DeviceMode;
  /** Switch to `mode`: its own layout, saved or default, shows. */
  setMode(mode: DeviceMode): void;
  /**
   * The current mode's layout, live views only: the mode's saved layout, or its default layout
   * (the `layouts` point, after the host's) until the user changes it.
   */
  layout(): WorkbenchLayout;
  /** The zone the open view `id` is in, in the current mode. */
  zoneOf(id: string): Zone | undefined;
  /**
   * Move the view `id` to `zone`, before its `index`-th view (the end by default), opening it
   * if closed. Throws `WorkbenchError`.
   */
  move(id: string, zone: Zone, index?: number, options?: { readonly side?: boolean }): void;
  /** Make the open view `id` the active one. */
  setActive(id: string): void;
  /** Set (or clear) where docked surfaces come from; clearing it empties the dock. */
  setSurfaceSource(source: SurfaceSource | undefined): void;
  /**
   * The menu `menu` (`menubar`, `view/context`, `view/title`, a submenu's id) from the `menus`
   * point, its entries filtered by their `when` against `context`. Static contributions are
   * listed before the contributor's code loads; a command entry shows only while its command is
   * on the bus.
   */
  menu(menu: string, context?: WhenContext): readonly MenuNode[];
  /**
   * The keyboard shortcuts: system.commands' `keybindings` whose command is on the bus, their
   * chords normalized, in the order contributed. Static, so listed before the code loads.
   */
  keybindings(): readonly WorkbenchKeybinding[];
  /**
   * The command a key event runs in `context` (the last matching binding wins), if any; after
   * `prefix`, the first stroke of a two-stroke binding (`ctrl+k v`), the second stroke's.
   */
  keyCommand(event: KeyEventLike, context?: WhenContext, prefix?: string): string | undefined;
  /** Whether `chord` starts a two-stroke binding (`ctrl+k` of `ctrl+k v`). */
  isKeyPrefix(chord: string): boolean;
  /**
   * The command palette's entries: every command on the bus, titled and described in the
   * locale, with its keybinding, sorted by title.
   */
  palette(): readonly PaletteEntry[];
  /** The status bar's items whose `when` holds in `context`, left then right, by order. */
  statusbar(context?: WhenContext): readonly StatusItem[];
  /** The activity bar's entries whose view or command is live, by order then title. */
  activitybar(): readonly ActivityItem[];
  /** Dialogs declared on the `dialogs` point: raised by fragments, answered by the client. */
  readonly dialogs: Requests<DialogRequest>;
  /** Notifications declared on the `notifications` point. */
  readonly notifications: Requests<NotificationRequest>;
  /**
   * Run the command `id` as the chrome does (menus, palette, keybindings): a failure raises
   * system.workbench's `command-failed` notification instead of rejecting.
   */
  execute(id: string): Promise<void>;
  /** Run the command `id` through system.commands' bus, with no input unless given. */
  run<T = unknown>(id: string, input?: unknown): Promise<T>;
  /**
   * Pop the surface `surfaceId` out into the dock (`system.workbench/open-surface`); a surface
   * docked already stays. Throws `WorkbenchError` (`unknown-surface`).
   */
  openSurface(surfaceId: string, options?: { title?: string }): void;
  /**
   * A text of the chrome itself (the palette's placeholder, "Loading…") in the interface
   * language: system.workbench's key `key`, `fallback` without a translation.
   */
  text(key: string, fallback: string, params?: Readonly<Record<string, unknown>>): string;
  /** The interface language (system.l10n's when wired, else the locale given), if any. */
  locale(): string | undefined;
  /** Take the surface out of the dock (`system.workbench/close-surface`), when docked. */
  closeSurface(surfaceId: string): void;
  /** The docked surfaces, in the order docked. */
  docked(): readonly DockedSurface[];
  /**
   * Follow the workbench: `listener` is called at once, then after every change to the views,
   * the open views, the dock, the chrome's points or the commands. Returns a disposer.
   */
  observe(listener: (state: WorkbenchState) => void): () => void;
}

/** One command as the palette lists it. */
export interface PaletteEntry {
  /** The command's identity, `<fragment-id>/<command-id>`. */
  readonly command: string;
  readonly title: string;
  readonly description: string;
  readonly keybinding?: string;
  /** The contributing fragment. */
  readonly fragment: string;
}

/**
 * Where the workbench keeps its layouts: system.profile's store (a synchronous key-value store of
 * JSON values, local to the device). Layouts go under `layoutKey(mode)`.
 */
export interface LayoutStore {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
}

/** How the workbench is wired: the command bus its chrome runs commands on, and its locale. */
export interface SystemWorkbenchOptions {
  /** Where layouts are saved; without one they last as long as the workbench. */
  readonly profile?: LayoutStore;
  /** The device mode to start in; `desktop` by default. */
  readonly mode?: DeviceMode;
  /**
   * The host's default layouts (an application definition's), before the `layouts` point's.
   */
  readonly layouts?: readonly LayoutContribution[];
  /** system.commands' bus. Without one, menus list no commands and `run` fails. */
  readonly commands?: CommandBus;
  /** The locale commands are titled in (`fr-FR`) without l10n; their default labels otherwise. */
  readonly locale?: string;
  /**
   * system.l10n's model: every label (views, menus, commands, the bars, dialogs, notifications,
   * the chrome's own) is read through it in the interface language, switched live, the
   * contributions' inline texts as the fallback. `locale` is ignored when given.
   */
  readonly l10n?: WorkbenchL10n;
  /**
   * What a view tells an agent about itself (system.agents' `describeView`, fed by its
   * `agent-context` point), read only when an agent calls `get-context`; undefined when nothing
   * describes it. Without it, `get-context` lists no view.
   */
  readonly describe?: (view: string) => Promise<ViewContext | undefined>;
}

/** What a view tells an agent about itself. */
export interface ViewContext {
  readonly description?: string;
  readonly state?: unknown;
}

/** What `get-context` answers: the open views something describes, zone by zone. */
export interface WorkbenchContext {
  readonly views: readonly ({
    readonly view: string;
    readonly title: string;
    readonly zone: Zone;
    readonly active: boolean;
  } & ViewContext)[];
}

/** The input of `system.workbench/open-view`. */
export interface OpenViewInput extends OpenOptions {
  readonly view: string;
  readonly zone?: Zone;
}

/** What the workbench keeps of an open view's panel while it lives (never saved). */
interface Runtime {
  title?: string;
  dirty: boolean;
  context: Record<string, ContextValue>;
  readonly vetoes: Set<() => boolean | Promise<boolean>>;
  readonly activeListeners: Set<(active: boolean) => void>;
  panel?: ViewPanel;
}

/** The handlers of the fragment's commands, as its extensions' references name them. */
export interface WorkbenchModule {
  readonly openSurface: (input: { surfaceId: string; title?: string }) => Record<string, never>;
  readonly closeSurface: (input: { surfaceId: string }) => Record<string, never>;
  readonly getContext: () => Promise<WorkbenchContext>;
  readonly openView: (input: OpenViewInput) => { id: string };
  readonly closeView: (input: { id: string }) => Promise<{ closed: boolean }>;
  readonly updateView: (input: { id: string } & UpdateOptions) => { id: string };
  readonly listViews: () => { active?: string; views: OpenView[] };
  readonly [name: string]: unknown;
}

/** The system.workbench fragment's headless code: its model and its client activator body. */
export interface SystemWorkbench {
  readonly workbench: Workbench;
  /**
   * The fragment's client module: what its own extensions' references (`./index.js`) resolve
   * to. A host resolves a core fragment's references to this in-process module.
   */
  readonly module: WorkbenchModule;
  /** Activate the client aspect: follow the `views` point. Returns the cleanup. */
  activate(context: ActivationContext): () => void;
}

interface ViewData {
  readonly id: string;
  readonly title: string;
  readonly zone?: Zone;
  readonly multiple?: boolean;
  readonly icon?: string;
}

function entryOf(extension: Extension, text: TextOf): ViewEntry {
  const data = extension.data as ViewData;
  const id = `${extension.contributor}/${data.id}`;
  return {
    id,
    viewId: data.id,
    fragment: extension.contributor,
    title: text(extension.contributor, `views.${data.id}.title`, data.title),
    zone: data.zone ?? "center",
    multiple: data.multiple === true,
    ...(data.icon !== undefined ? { icon: data.icon } : {}),
    extension,
    async component<T>() {
      if (!extension.reference) throw new WorkbenchError("no-component", id);
      return extension.reference.resolve<T>();
    },
  };
}

/**
 * Whether a command needs an input: its request body is required, or its input schema requires
 * properties. The chrome runs commands with no input, so it offers only those that need none.
 */
export function needsInput(entry: CommandEntry): boolean {
  const body = entry.operation.requestBody as { readonly required?: unknown } | undefined;
  if (body?.required === true) return true;
  const input = entry.input;
  if (typeof input !== "object" || input === null) return false;
  const required = (input as { required?: unknown }).required;
  return Array.isArray(required) && required.length > 0;
}

/** The prefix of a docked surface's panel id. */
export const SURFACE_PANEL_PREFIX = "surface:";

/** The read tool agents call to see the workbench (statewalker-root#271). */
export const GET_CONTEXT_COMMAND = `${SYSTEM_WORKBENCH_ID}/get-context`;

export function createSystemWorkbench(options: SystemWorkbenchOptions = {}): SystemWorkbench {
  const { commands, l10n, profile } = options;
  const text = textOf(l10n);
  const locale = () => (l10n ? l10n.locale() : options.locale);
  /** A live command the chrome can run: on the bus, needing no input. */
  const runnable = (id: string): CommandEntry | undefined => {
    const entry = commands?.get(id);
    // A command whose operation says `x-chrome: false` answers agents (get-context, ask-user): run
    // from the chrome, its result would show nowhere.
    if (!entry || (entry.operation as { "x-chrome"?: unknown })["x-chrome"] === false)
      return undefined;
    return needsInput(entry) ? undefined : entry;
  };
  let views: readonly ViewEntry[] = [];
  /** The `views` point's live extensions, to title the views again when the language changes. */
  let viewExtensions: readonly Extension[] = [];
  /** The live extensions of the chrome's points (every point but `views`), by point. */
  const points = new Map<string, readonly Extension[]>();
  const read = (point: string) => points.get(point) ?? [];
  let mode: DeviceMode = options.mode ?? "desktop";
  /** The layouts the user changed, per mode, as saved: may name views not there (yet). */
  const saved = new Map<DeviceMode, WorkbenchLayout | undefined>();
  let docked: readonly DockedSurface[] = [];
  let source: SurfaceSource | undefined;
  let unfollow: (() => void) | undefined;
  const listeners = new Set<(state: WorkbenchState) => void>();
  const isLive = (id: string) => {
    const view = viewOfId(id);
    return views.some((v) => v.id === view);
  };
  /** Each open view's panel state, by identity. */
  const runtimes = new Map<string, Runtime>();
  /** The identities `update` re-keyed, new → old, while open. */
  const renames = new Map<string, string>();
  /** The active view the last notification told the panels about. */
  let toldActive: string | undefined;
  function runtimeOf(id: string): Runtime {
    let runtime = runtimes.get(id);
    if (!runtime) {
      runtime = { dirty: false, context: {}, vetoes: new Set(), activeListeners: new Set() };
      runtimes.set(id, runtime);
    }
    return runtime;
  }
  /** Forget the panel state of identities no longer open in any mode. */
  function forgetClosed() {
    const open = new Set(DEVICE_MODES.flatMap((m) => viewsOf(rawLayout(m))));
    for (const id of [...runtimes.keys()]) if (!open.has(id)) runtimes.delete(id);
    for (const to of [...renames.keys()]) if (!open.has(to)) renames.delete(to);
  }
  /** A mode's saved layout, read from the profile once. */
  function savedLayout(of: DeviceMode): WorkbenchLayout | undefined {
    if (!saved.has(of)) {
      let value: unknown;
      try {
        value = profile?.get(layoutKey(of));
      } catch (error) {
        console.error("[system.workbench] the profile threw:", error);
      }
      saved.set(of, readSavedLayout(value));
    }
    return saved.get(of);
  }
  /** A mode's layout as kept: saved, or the default one. */
  const rawLayout = (of: DeviceMode): WorkbenchLayout =>
    savedLayout(of) ??
    defaultLayout(of, [
      ...(options.layouts ?? []),
      ...read(LAYOUTS_POINT).map((e) => e.data as LayoutContribution),
    ]);
  const currentLayout = () => filterLayout(rawLayout(mode), isLive);
  /** Keep `layout` as `of`'s saved layout, in the profile too. */
  function save(of: DeviceMode, layout: WorkbenchLayout) {
    saved.set(of, layout);
    try {
      profile?.set(layoutKey(of), toSaved(layout));
    } catch (error) {
      console.error("[system.workbench] the layout was not saved:", error);
    }
  }
  /** Change the current mode's layout (the change saves it), and tell the listeners. */
  function change(next: (layout: WorkbenchLayout) => WorkbenchLayout) {
    save(mode, next(rawLayout(mode)));
    notify();
  }
  const opened = () => viewsOf(currentLayout());
  const state = (): WorkbenchState => ({
    views,
    opened: opened(),
    mode,
    layout: currentLayout(),
    dialogs: dialogs.pending(),
    notifications: notifications.pending(),
    docked,
  });
  function notify() {
    const current = state();
    const active = current.layout.active;
    if (active !== toldActive) {
      const before = toldActive;
      toldActive = active;
      const tellPanel = (id: string | undefined, isActive: boolean) => {
        if (id === undefined) return;
        for (const listener of [...(runtimes.get(id)?.activeListeners ?? [])]) {
          try {
            listener(isActive);
          } catch (error) {
            console.error("[system.workbench] an active listener threw:", error);
          }
        }
      };
      tellPanel(before, false);
      tellPanel(active, true);
    }
    for (const listener of [...listeners]) {
      try {
        listener(current);
      } catch (error) {
        console.error("[system.workbench] a listener threw:", error);
      }
    }
  }

  const dialogs = createRequests(
    "unknown-dialog",
    () => read(DIALOGS_POINT),
    dialogRequest,
    () => notify(),
    text,
  );
  const notifications = createRequests(
    "unknown-notification",
    () => read(NOTIFICATIONS_POINT),
    notificationRequest,
    () => notify(),
    text,
  );

  /** Dismiss the requests of fragments no longer contributing to their point. */
  function dropLeft() {
    const from = (point: string) => new Set(read(point).map((e) => e.contributor));
    const declaringDialogs = from(DIALOGS_POINT);
    const declaringNotifications = from(NOTIFICATIONS_POINT);
    dialogs.drop((f) => declaringDialogs.has(f));
    notifications.drop((f) => declaringNotifications.has(f));
  }

  function tell(surfaceId: string, isDocked: boolean) {
    try {
      source?.docked(surfaceId, isDocked);
    } catch (error) {
      console.error("[system.workbench] a surface source threw:", error);
    }
  }

  /** Empty the dock, telling the source each surface left it. */
  function undockAll() {
    if (docked.length === 0) return;
    const left = docked;
    docked = [];
    for (const d of left) tell(d.surfaceId, false);
    notify();
  }

  /**
   * The live views are those of `extensions`, the first per identity winning. The views that
   * leave (their fragment disabled or removed) leave every saved layout too.
   */
  function sync(extensions: readonly Extension[]) {
    viewExtensions = extensions;
    const next = new Map<string, ViewEntry>();
    for (const extension of extensions) {
      const entry = entryOf(extension, text);
      if (!next.has(entry.id)) next.set(entry.id, entry);
    }
    const left = new Set(views.filter((v) => !next.has(v.id)).map((v) => v.id));
    views = [...next.values()];
    if (left.size > 0) {
      for (const of of DEVICE_MODES) {
        const layout = savedLayout(of);
        if (layout && viewsOf(layout).some((id) => left.has(id))) {
          save(
            of,
            withoutViews(layout, (id) => left.has(id)),
          );
        }
      }
    }
    notify();
  }

  /** The input and title of open/update options, if any is given. */
  const metaOf = (options: { readonly input?: unknown; readonly title?: string }) =>
    options.input === undefined && options.title === undefined
      ? undefined
      : {
          ...(options.input !== undefined ? { input: options.input } : {}),
          ...(options.title !== undefined ? { title: options.title } : {}),
        };

  const workbench: Workbench = {
    views: () => views,
    view: (id) => views.find((v) => v.id === id),
    opened,
    open(id, zone, given) {
      const options = given ?? {};
      const parsed = parseInstanceId(id);
      const view = workbench.view(parsed.view);
      if (!view) throw new WorkbenchError("unknown-view", parsed.view);
      const instance = options.instance ?? parsed.instance;
      if (instance !== undefined && !view.multiple)
        throw new WorkbenchError("not-multiple", view.id);
      const identity = instance === undefined ? view.id : instanceId(view.id, instance);
      const meta = metaOf(options);
      const at = zoneIn(currentLayout(), identity);
      const sideAsked = options.side === true ? true : undefined;
      if (at !== undefined) {
        const target = sideAsked ? "center" : zone;
        if (target !== undefined && (target !== at || (sideAsked && !workbench.isSide(identity))))
          workbench.move(identity, target, undefined, sideAsked ? { side: true } : {});
        if (meta) {
          change((layout) =>
            setInstance(layout, identity, { ...layout.instances?.[identity], ...meta }),
          );
        }
        // A plain `open(view)` of an open view leaves the active view as it is (as before
        // instances: a URL naming several views opens them all); with options or an instance
        // the view is brought to the front.
        if (given !== undefined || instance !== undefined) workbench.setActive(identity);
        return identity;
      }
      change((layout) => {
        let next = placeView(layout, identity, sideAsked ? "center" : (zone ?? view.zone), isLive);
        if (meta) next = setInstance(next, identity, meta);
        if (sideAsked) next = setSide(next, identity, true);
        return { ...next, active: identity };
      });
      return identity;
    },
    close(id) {
      const current = currentLayout();
      if (zoneIn(current, id) === undefined) return;
      change((layout) => {
        const rest = withoutViews(layout, (v) => v === id);
        if (current.active !== id) return rest;
        const next = viewsOf(filterLayout(rest, isLive))[0];
        return next === undefined ? rest : { ...rest, active: next };
      });
      forgetClosed();
    },
    async requestClose(id) {
      if (zoneIn(currentLayout(), id) === undefined) return false;
      for (const veto of [...(runtimes.get(id)?.vetoes ?? [])]) {
        let keep: boolean;
        try {
          keep = !(await veto());
        } catch (error) {
          console.error(`[system.workbench] the close veto of ${id} threw:`, error);
          keep = true;
        }
        if (keep) return false;
      }
      if (zoneIn(currentLayout(), id) === undefined) return true;
      workbench.close(id);
      return true;
    },
    update(id, options) {
      if (zoneIn(currentLayout(), id) === undefined) throw new WorkbenchError("not-open", id);
      const { view, instance } = parseInstanceId(id);
      const entry = workbench.view(view);
      if (options.instance !== undefined && entry && !entry.multiple)
        throw new WorkbenchError("not-multiple", view);
      const next =
        options.instance === undefined || options.instance === instance
          ? id
          : instanceId(view, options.instance);
      // Another open tab holds that identity: re-keying would drop it unasked (its veto, its edits).
      if (next !== id && zoneIn(currentLayout(), next) !== undefined)
        throw new WorkbenchError("already-open", next);
      const meta = metaOf(options);
      if (next === id && !meta) return id;
      if (next !== id) {
        // The panel goes with its tab: the same state under the new identity.
        const runtime = runtimes.get(id);
        runtimes.delete(id);
        runtimes.delete(next);
        if (runtime) runtimes.set(next, runtime);
        renames.set(next, renames.get(id) ?? id);
        renames.delete(id);
        if (toldActive === id) toldActive = next;
      }
      change((layout) => {
        let updated = next === id ? layout : renameView(layout, id, next);
        if (meta) updated = setInstance(updated, next, { ...updated.instances?.[next], ...meta });
        return updated;
      });
      return next;
    },
    previousId: (id) => renames.get(id),
    title(id) {
      const runtime = runtimes.get(id)?.title;
      if (runtime !== undefined) return runtime;
      const kept = rawLayout(mode).instances?.[id]?.title;
      if (kept !== undefined) return kept;
      return workbench.view(viewOfId(id))?.title ?? id;
    },
    input: (id) => rawLayout(mode).instances?.[id]?.input,
    isDirty: (id) => runtimes.get(id)?.dirty === true,
    isSide: (id) => currentLayout().side?.includes(id) === true,
    openViews() {
      const layout = currentLayout();
      return viewsOf(layout).map((id): OpenView => {
        const { view, instance } = parseInstanceId(id);
        const input = layout.instances?.[id]?.input;
        return {
          id,
          view,
          ...(instance !== undefined ? { instance } : {}),
          ...(input !== undefined ? { input } : {}),
          title: workbench.title(id),
          zone: zoneIn(layout, id) ?? "center",
          dirty: workbench.isDirty(id),
        };
      });
    },
    panel(id) {
      const runtime = runtimeOf(id);
      if (runtime.panel) return runtime.panel;
      /** The identity this panel has now (an `update` re-keys it). */
      const current = () => {
        for (const [key, r] of runtimes) if (r === runtime) return key;
        return id;
      };
      const panel: ViewPanel = {
        get id() {
          return current();
        },
        get viewId() {
          return viewOfId(current());
        },
        get instance() {
          return parseInstanceId(current()).instance;
        },
        get input() {
          return workbench.input(current());
        },
        setTitle(title) {
          const key = current();
          if (parseInstanceId(key).instance !== undefined && zoneIn(rawLayout(mode), key)) {
            if (rawLayout(mode).instances?.[key]?.title === title) return;
            runtime.title = undefined;
            change((layout) => setInstance(layout, key, { ...layout.instances?.[key], title }));
            return;
          }
          if (runtime.title === title) return;
          runtime.title = title;
          notify();
        },
        setDirty(dirty) {
          if (runtime.dirty === dirty) return;
          runtime.dirty = dirty;
          notify();
        },
        setContext(keys) {
          let changed = false;
          for (const [key, value] of Object.entries(keys)) {
            if (runtime.context[key] === value) continue;
            changed = true;
            if (value === undefined) delete runtime.context[key];
            else runtime.context[key] = value;
          }
          if (changed) notify();
        },
        onWillClose(handler) {
          runtime.vetoes.add(handler);
          return () => {
            runtime.vetoes.delete(handler);
          };
        },
        isActive: () => currentLayout().active === current(),
        onDidChangeActive(listener) {
          runtime.activeListeners.add(listener);
          return () => {
            runtime.activeListeners.delete(listener);
          };
        },
      };
      runtime.panel = panel;
      return panel;
    },
    whenContext(options = {}) {
      const active = options.active ?? currentLayout().active;
      const context: Record<string, string | number | boolean | undefined> = {};
      if (options.target !== undefined) context.view = viewOfId(options.target);
      if (active !== undefined) {
        const { view, instance } = parseInstanceId(active);
        context.activeView = view;
        if (instance !== undefined) context.activeInstance = instance;
      }
      const keys = runtimes.get(options.target ?? active ?? "")?.context ?? {};
      for (const [key, value] of Object.entries(keys)) {
        if (value !== undefined && !(key in context)) context[key] = value;
      }
      return context;
    },
    mode: () => mode,
    setMode(next) {
      if (next === mode) return;
      mode = next;
      notify();
    },
    layout: currentLayout,
    zoneOf: (id) => zoneIn(currentLayout(), id),
    move(id, zone, index, options = {}) {
      if (!workbench.view(viewOfId(id))) throw new WorkbenchError("unknown-view", viewOfId(id));
      const current = currentLayout();
      const sideChange =
        zone === "center" &&
        options.side !== undefined &&
        options.side !== (current.side?.includes(id) === true);
      if (zoneIn(current, id) === zone && index === undefined && !sideChange) return;
      const opening = zoneIn(current, id) === undefined;
      change((layout) => {
        let placed = placeView(layout, id, zone, isLive, index);
        if (zone === "center" && options.side !== undefined)
          placed = setSide(placed, id, options.side);
        return opening ? { ...placed, active: id } : placed;
      });
    },
    setActive(id) {
      const current = currentLayout();
      if (current.active === id || zoneIn(current, id) === undefined) return;
      change((layout) => ({ ...layout, active: id }));
    },
    menu(menu, context = {}) {
      return buildMenu(menu, read(MENUS_POINT), menuCommands, context);
    },
    keybindings,
    palette() {
      if (!commands) return [];
      const bound = keybindings();
      return commands
        .list()
        .filter((entry) => runnable(entry.id) !== undefined)
        .map((entry): PaletteEntry => {
          const { title, description } = commandLabels(entry, l10n, locale());
          const keybinding = bound.find((k) => k.command === entry.id)?.key;
          return {
            command: entry.id,
            title,
            description,
            ...(keybinding ? { keybinding } : {}),
            fragment: entry.fragment,
          };
        })
        .sort((a, b) => a.title.localeCompare(b.title, locale()));
    },
    keyCommand: (event, context, prefix) => commandForKey(keybindings(), event, context, prefix),
    isKeyPrefix: (chord) =>
      keybindings().some((k) => k.key.startsWith(`${normalizeChord(chord)} `)),
    statusbar: (context = {}) =>
      buildStatusbar(read(STATUSBAR_POINT), (id) => runnable(id) !== undefined, context, text),
    activitybar: () =>
      buildActivitybar(
        read(ACTIVITYBAR_POINT),
        (id) => workbench.view(id) !== undefined,
        (id) => runnable(id) !== undefined,
        text,
        locale(),
        (id) => workbench.menu(id).length > 0,
      ),
    dialogs,
    notifications,
    async execute(id) {
      try {
        await workbench.run(id);
      } catch (error) {
        const reason = error instanceof Error ? error : new Error(String(error));
        const cause = reason.cause instanceof Error ? `: ${reason.cause.message}` : "";
        void notifications
          .show(COMMAND_FAILED_NOTIFICATION, {
            command: titleOf(id) ?? id,
            error: `${reason.message}${cause}`,
          })
          .catch(() => undefined);
      }
    },
    async run<T>(id: string, input?: unknown): Promise<T> {
      if (!commands) throw new WorkbenchError("no-commands", id);
      return commands.call<T>(id, input);
    },
    setSurfaceSource(next) {
      if (source === next) return;
      unfollow?.();
      unfollow = undefined;
      undockAll();
      source = next;
      unfollow = next?.onRemoved?.((surfaceId) => workbench.closeSurface(surfaceId));
    },
    openSurface(surfaceId, options = {}) {
      const title = source?.title(surfaceId);
      if (!source || title === undefined) throw new WorkbenchError("unknown-surface", surfaceId);
      if (docked.some((d) => d.surfaceId === surfaceId)) {
        tell(surfaceId, true); // keep the source's placement in step with the dock
        return;
      }
      const from = source;
      docked = [
        ...docked,
        {
          id: `${SURFACE_PANEL_PREFIX}${surfaceId}`,
          surfaceId,
          title: options.title ?? title,
          component: async <T>() => (await from.component(surfaceId)) as T,
        },
      ];
      from.docked(surfaceId, true);
      notify();
    },
    closeSurface(surfaceId) {
      if (!docked.some((d) => d.surfaceId === surfaceId)) return;
      docked = docked.filter((d) => d.surfaceId !== surfaceId);
      tell(surfaceId, false);
      notify();
    },
    docked: () => docked,
    text: (key, fallback, params) => text(SYSTEM_WORKBENCH_ID, key, fallback, params),
    locale,
    observe(listener) {
      const own = (s: WorkbenchState) => listener(s);
      listeners.add(own);
      own(state());
      return () => {
        listeners.delete(own);
      };
    },
  };

  function keybindings(): WorkbenchKeybinding[] {
    if (!commands) return [];
    return commands
      .keybindings()
      .filter((k) => runnable(k.command) !== undefined)
      .map(({ key, command, when, fragment }) => ({
        key: normalizeChord(key),
        command,
        ...(when !== undefined ? { when } : {}),
        fragment,
      }));
  }

  /** A live command's title in the locale. */
  function titleOf(id: string): string | undefined {
    const entry = commands?.get(id);
    return entry ? commandLabels(entry, l10n, locale()).title : undefined;
  }

  const menuCommands = {
    title: (command: string) => (runnable(command) ? titleOf(command) : undefined),
    keybinding(command: string) {
      return keybindings().find((k) => k.command === command)?.key;
    },
    text: (namespace: string, key: string, fallback: string) => text(namespace, key, fallback),
  };

  const module: WorkbenchModule = {
    openSurface({ surfaceId, title }) {
      workbench.openSurface(surfaceId, title === undefined ? {} : { title });
      return {};
    },
    closeSurface({ surfaceId }) {
      workbench.closeSurface(surfaceId);
      return {};
    },
    openView({ view, zone, ...options }) {
      return { id: workbench.open(view, zone, options) };
    },
    async closeView({ id }) {
      return { closed: await workbench.requestClose(id) };
    },
    updateView({ id, ...options }) {
      return { id: workbench.update(id, options) };
    },
    listViews() {
      const active = workbench.layout().active;
      return { ...(active !== undefined ? { active } : {}), views: [...workbench.openViews()] };
    },
    async getContext() {
      const { describe } = options;
      if (!describe) return { views: [] };
      const active = workbench.layout().active;
      const described = await Promise.all(
        workbench.opened().map(async (id) => {
          const context = await describe(viewOfId(id)).catch((error: unknown) => {
            console.warn(`[system.workbench] ${id} not described:`, error);
            return undefined;
          });
          const view = workbench.view(viewOfId(id));
          const zone = workbench.zoneOf(id);
          if (!context || !view || !zone) return undefined;
          return { view: id, title: workbench.title(id), zone, active: id === active, ...context };
        }),
      );
      return { views: described.filter((v) => v !== undefined) };
    },
  };

  return {
    workbench,
    module,
    activate(context) {
      const stops = [context.extensions.observe(VIEWS_POINT, (all) => sync(all))];
      for (const point of context.extensions.names) {
        if (point === VIEWS_POINT) continue;
        stops.push(
          context.extensions.observe(point, (all) => {
            points.set(point, all);
            dropLeft();
            notify();
          }),
        );
      }
      // The chrome titles and binds commands: it follows the bus too.
      let first = true;
      if (commands) {
        stops.push(
          commands.observe(() => {
            if (!first) notify();
          }),
        );
      }
      // Every label follows the interface language: views, pending requests and the chrome.
      if (l10n) {
        let initial = true;
        stops.push(
          l10n.observe(() => {
            if (initial) return;
            sync(viewExtensions);
            dialogs.retranslate();
            notifications.retranslate();
            notify();
          }),
        );
        initial = false;
      }
      first = false;
      return () => {
        for (const stop of stops) stop();
        points.clear();
        dropLeft();
        views = []; // the saved layouts stay as they are
        undockAll();
        notify();
      };
    },
  };
}
