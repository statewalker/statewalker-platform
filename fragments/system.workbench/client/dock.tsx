// The dock: one dockview whose groups are the workbench's zones (desktop: all four; tablet: the
// centre). It follows the model (panels added, moved between zones, closed, made active) and
// tells the model what the user does (closing a tab, dragging a panel to another zone, clicking
// a tab). Groups are tagged with their zone; a group the user splits off keeps the zone its first
// panel came from.
import {
  Button,
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@statewalker/ui.view.shadcn";
import {
  type AddPanelPositionOptions,
  type DockviewApi,
  type DockviewDndStrategy,
  type DockviewGroupPanel,
  DockviewReact,
  type DockviewReadyEvent,
  type DockviewTheme,
  type IDockviewHeaderActionsProps,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
  themeLight,
} from "dockview-react";
import {
  Component,
  type ComponentType,
  createContext,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  fillText,
  type MenuNode,
  SURFACE_PANEL_PREFIX,
  type ViewPanel as ViewPanelModel,
  viewOfId,
  type Workbench,
  type WorkbenchState,
  type Zone,
} from "../src/index.js";
import { Icon } from "./icons.js";
import { contextMenuFamily, dropdownMenuFamily, MenuEntries } from "./menus.js";

export const WorkbenchContext = createContext<Workbench | undefined>(undefined);

/** Re-render after every change to the model (for parts rendered outside WorkbenchView's tree). */
export function useRevision(workbench: Workbench | undefined): void {
  const [, setRevision] = useState(0);
  useEffect(() => workbench?.observe(() => setRevision((r) => r + 1)), [workbench]);
}

interface ViewParams {
  readonly view: string;
}

interface SurfaceParams {
  readonly surface: string;
}

const isSurface = (id: string) => id.startsWith(SURFACE_PANEL_PREFIX);

/**
 * What a group holds: a zone's views, the centre's views opened to the side (`side`, a group
 * split right of the centre), or the docked surfaces (`dock`, at the right edge).
 */
type GroupTag = Zone | "side" | "dock";

/** Tag `group` (its element too, `data-zone`, which the CSS styles side panels' headers by). */
function tagGroup(tags: Map<string, GroupTag>, group: DockviewGroupPanel, tag: GroupTag) {
  tags.set(group.id, tag);
  group.element.setAttribute("data-zone", tag);
}

/** The zone of a group's tag (the side group is in the centre zone). */
const zoneOfTag = (tag: GroupTag): Zone | undefined =>
  tag === "dock" ? undefined : tag === "side" ? "center" : tag;

/** A group of `zone`, if the dock has one. */
function groupOf(
  api: DockviewApi,
  tags: Map<string, GroupTag>,
  zone: GroupTag,
): DockviewGroupPanel | undefined {
  return api.groups.find((g) => tags.get(g.id) === zone);
}

/** Where a new group of `zone` goes: the sides and the bottom at the dock's edges. */
function positionFor(
  api: DockviewApi,
  tags: Map<string, GroupTag>,
  zone: GroupTag,
): AddPanelPositionOptions | undefined {
  // No group yet: the first one. Once there are groups, always an explicit place: dockview would
  // otherwise add to its active group, whatever zone (or the docked surfaces) it holds.
  if (api.groups.length === 0) return undefined;
  if (zone === "left") return { direction: "left" };
  if (zone === "dock") return { direction: "right" };
  if (zone === "right") {
    const dock = groupOf(api, tags, "dock");
    return dock ? { referenceGroup: dock, direction: "left" } : { direction: "right" };
  }
  if (zone === "bottom") return { direction: "below" };
  if (zone === "side") {
    const center = groupOf(api, tags, "center");
    if (center) return { referenceGroup: center, direction: "right" };
    const right = groupOf(api, tags, "right") ?? groupOf(api, tags, "dock");
    return right ? { referenceGroup: right, direction: "left" } : { direction: "right" };
  }
  const side = groupOf(api, tags, "side");
  if (side) return { referenceGroup: side, direction: "left" };
  const left = groupOf(api, tags, "left");
  if (left) return { referenceGroup: left, direction: "right" };
  const right = groupOf(api, tags, "right");
  if (right) return { referenceGroup: right, direction: "left" };
  const bottom = groupOf(api, tags, "bottom");
  if (bottom) return { referenceGroup: bottom, direction: "above" };
  const dock = groupOf(api, tags, "dock");
  if (dock) return { referenceGroup: dock, direction: "left" };
  return { direction: "left" };
}

/**
 * Make the dock's panels the open views of `zones` and the docked surfaces: re-key the renamed
 * in place, close the gone, add the new ones to their zone's group, move those whose zone
 * changed, and show the active view when it changed since `shown` (a surface the user brings
 * forward stays in front).
 */
function syncDock(
  api: DockviewApi,
  workbench: Workbench,
  { layout, docked }: WorkbenchState,
  zones: readonly Zone[],
  tags: Map<string, GroupTag>,
  shown: string | undefined,
) {
  const want = new Map<string, GroupTag>();
  const side = new Set(layout.side ?? []);
  for (const zone of zones)
    for (const id of layout.zones[zone])
      want.set(id, zone === "center" && side.has(id) ? "side" : zone);
  // An instance `update-view` re-keyed takes its old panel's place. Swapping the panels may move
  // dockview's active panel (its group becomes active, statewalker/statewalker-platform#147):
  // the one active before stays so, or the re-keyed panel when it was the old one.
  const activeBefore = api.activePanel?.id;
  let activeAfter = activeBefore;
  for (const id of want.keys()) {
    if (api.getPanel(id)) continue;
    const previous = workbench.previousId(id);
    const old = previous === undefined ? undefined : api.getPanel(previous);
    if (!old || want.has(old.id)) continue;
    const view = workbench.view(viewOfId(id));
    if (!view) continue;
    api.addPanel<ViewParams>({
      id,
      component: "view",
      title: workbench.title(id),
      params: { view: id },
      position: {
        referenceGroup: old.group,
        direction: "within",
        index: old.group.panels.indexOf(old),
      },
      ...(api.activePanel?.id === old.id ? {} : { inactive: true }),
    });
    if (activeAfter === old.id) activeAfter = id;
    old.api.close();
  }
  if (activeAfter !== undefined && api.activePanel?.id !== activeAfter)
    api.getPanel(activeAfter)?.api.setActive();
  for (const panel of [...api.panels]) {
    const keep = isSurface(panel.id) ? docked.some((d) => d.id === panel.id) : want.has(panel.id);
    if (!keep) panel.api.close();
  }
  const place = (id: string, zone: GroupTag, add: (position?: AddPanelPositionOptions) => void) => {
    const panel = api.getPanel(id);
    if (!panel) {
      const group = groupOf(api, tags, zone);
      add(group ? { referenceGroup: group, direction: "within" } : positionFor(api, tags, zone));
      const added = api.getPanel(id);
      if (added && !tags.has(added.group.id)) tagGroup(tags, added.group, zone);
      return;
    }
    if (!tags.has(panel.group.id)) tagGroup(tags, panel.group, zone);
    if (tags.get(panel.group.id) === zone) return;
    let group = groupOf(api, tags, zone);
    if (!group) {
      group = api.addGroup(positionFor(api, tags, zone) ?? { direction: "right" });
      tagGroup(tags, group, zone);
    }
    panel.api.moveTo({ group, position: "center" });
  };
  for (const [id, zone] of want) {
    const view = workbench.view(viewOfId(id));
    if (!view) continue;
    const title = workbench.title(id);
    place(id, zone, (position) =>
      api.addPanel<ViewParams>({
        id,
        component: "view",
        title,
        params: { view: id },
        ...(position ? { position } : {}),
      }),
    );
    // A view's title follows the interface language, and its panel.
    const panel = api.getPanel(id);
    if (panel && panel.title !== title) panel.api.setTitle(title);
  }
  // Docked surfaces share a group of their own, at the right edge.
  for (const surface of docked) {
    place(surface.id, "dock", (position) =>
      api.addPanel<SurfaceParams>({
        id: surface.id,
        component: "surface",
        title: surface.title,
        params: { surface: surface.surfaceId },
        ...(position ? { position } : {}),
      }),
    );
  }
  const active = layout.active;
  if (active !== shown && active !== undefined && want.has(active)) {
    if (api.activePanel?.id !== active) api.getPanel(active)?.api.setActive();
  }
}

/**
 * The dock: the open views of `zones` in one dockview. `dnd` is dockview's drag strategy
 * (`pointer` on a tablet: touch and mouse drag alike). `onActive` hears the dock's active panel.
 */
export function ZoneDock({
  workbench,
  zones,
  dnd,
  onActive,
}: {
  workbench: Workbench;
  zones: readonly Zone[];
  dnd: DockviewDndStrategy;
  onActive: (panel: string | undefined) => void;
}) {
  const [api, setApi] = useState<DockviewApi>();
  // Cleared before dockview disposes its panels on unmount, so that is not read as the user
  // closing them.
  const alive = useRef(true);
  useLayoutEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  useEffect(() => {
    if (!api) return;
    const tags = new Map<string, GroupTag>();
    let syncing = false;
    /** The model's active view the dock last showed. */
    let shown: string | undefined;
    const user = () => alive.current && !syncing;
    /** Read the zones back from the groups the user dragged panels to. */
    function readBack() {
      for (const panel of api?.panels ?? []) {
        if (isSurface(panel.id)) continue;
        const current = workbench.zoneOf(panel.id);
        if (current === undefined) continue;
        let tag = tags.get(panel.group.id);
        if (tag === undefined) {
          tag = current === "center" && workbench.isSide(panel.id) ? "side" : current;
          tagGroup(tags, panel.group, tag);
        }
        // The docked surfaces' group is no zone: a view there keeps its zone, and the next sync
        // moves it back to that zone's group.
        const zone = zoneOfTag(tag);
        if (zone === undefined) continue;
        const side = tag === "side";
        if (zone !== current) workbench.move(panel.id, zone, undefined, { side });
        else if (zone === "center" && side !== workbench.isSide(panel.id))
          workbench.move(panel.id, zone, undefined, { side });
      }
    }
    const subscriptions = [
      api.onDidRemovePanel((panel) => {
        if (!user()) return;
        if (isSurface(panel.id))
          workbench.closeSurface(panel.id.slice(SURFACE_PANEL_PREFIX.length));
        // A panel closed by dockview itself (not our tab, which asks the view first).
        else workbench.close(panel.id);
      }),
      api.onDidRemoveGroup((group) => {
        tags.delete(group.id);
      }),
      api.onDidActivePanelChange(({ panel }) => {
        if (!alive.current) return;
        onActive(panel?.id);
        if (user() && panel && !isSurface(panel.id)) workbench.setActive(panel.id);
      }),
      api.onDidLayoutChange(() => {
        if (user()) readBack();
      }),
    ];
    const stop = workbench.observe((state) => {
      syncing = true;
      try {
        syncDock(api, workbench, state, zones, tags, shown);
        shown = state.layout.active;
      } finally {
        syncing = false;
      }
      onActive(api.activePanel?.id);
    });
    return () => {
      stop();
      for (const s of subscriptions) s.dispose();
    };
  }, [api, workbench, zones, onActive]);

  return (
    <div data-testid="dock" data-dnd={dnd} className="h-full min-w-0 flex-1">
      <DockviewReact
        components={components}
        defaultTabComponent={WorkbenchTab}
        rightHeaderActionsComponent={ViewActions}
        onReady={(event: DockviewReadyEvent) => setApi(event.api)}
        theme={theme}
        dndStrategy={dnd}
        className="h-full w-full"
      />
    </div>
  );
}

/** dockview's light theme with its colours taken from the shadcn tokens (client/styles.css). */
const theme: DockviewTheme = {
  ...themeLight,
  name: "workbench",
  className: `${themeLight.className} dockview-theme-workbench`,
};

/** The group's header actions for its active view (`ViewTitleActions`). */
function ViewActions({ activePanel }: IDockviewHeaderActionsProps) {
  const workbench = useContext(WorkbenchContext);
  useRevision(workbench);
  const view = activePanel?.id;
  if (!workbench || !view || isSurface(view)) return null;
  return <ViewTitleActions workbench={workbench} view={view} />;
}

/**
 * A view's title actions, in its dock group's header or a phone's header: the `view/title`
 * entries of the `navigation` group that have an icon as buttons (Save, say), and every entry in
 * the "View actions" menu. 44 px tall on a touch screen.
 */
export function ViewTitleActions({ workbench, view }: { workbench: Workbench; view: string }) {
  useRevision(workbench);
  const nodes = workbench.menu("view/title", workbench.whenContext({ target: view, active: view }));
  if (nodes.length === 0) return null;
  const run = (command: string) => void workbench.execute(command);
  const buttons = nodes.filter(
    (n): n is Extract<MenuNode, { kind: "command" }> =>
      n.kind === "command" && n.group === "navigation" && n.icon !== undefined,
  );
  return (
    <div data-testid="view-actions" className="flex h-full items-center gap-0.5 px-1">
      {buttons.map((node) => (
        <Button
          key={node.key}
          variant="ghost"
          size="icon-xs"
          className="pointer-coarse:size-11!"
          aria-label={node.title}
          title={node.title}
          onClick={() => run(node.command)}
        >
          <Icon name={node.icon} className="size-3.5 pointer-coarse:size-5!" />
        </Button>
      ))}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            className="pointer-coarse:size-11!"
            aria-label={workbench.text("view.actions", "View actions")}
            title={workbench.text("view.actions", "View actions")}
          >
            <Icon name="ellipsis" className="size-3.5 pointer-coarse:size-5!" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <MenuEntries nodes={nodes} family={dropdownMenuFamily} run={run} />
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/** Close `ids` one after another, each asking its view first (`requestClose`). */
async function closeAll(workbench: Workbench, ids: readonly string[]) {
  for (const id of ids) {
    if (isSurface(id)) workbench.closeSurface(id.slice(SURFACE_PANEL_PREFIX.length));
    else await workbench.requestClose(id);
  }
}

/**
 * A tab: the view's icon, its title, and a close button that shows a dot while the view is
 * dirty; a middle click closes it; its context menu closes it, the others, those to its right
 * or all, then the `view/tab` entries. Closing asks the view first (`onWillClose`).
 */
function WorkbenchTab({ api }: IDockviewPanelHeaderProps) {
  const workbench = useContext(WorkbenchContext);
  useRevision(workbench);
  const middle = useRef(false);
  const id = api.id;
  const [title, setTitle] = useState(api.title ?? id);
  useEffect(() => {
    const d = api.onDidTitleChange((event) => setTitle(event.title));
    return () => d.dispose();
  }, [api]);
  if (!workbench) return <span className="dv-default-tab-content">{title}</span>;
  const surface = isSurface(id);
  const view = surface ? undefined : workbench.view(viewOfId(id));
  const dirty = !surface && workbench.isDirty(id);
  const close = (ids: readonly string[]) => void closeAll(workbench, ids);
  const siblings = api.group.panels.map((p) => p.id);
  const at = siblings.indexOf(id);
  const t = (key: string, fallback: string) => workbench.text(key, fallback);
  const entries = surface
    ? []
    : workbench.menu("view/tab", workbench.whenContext({ target: id, active: id }));
  const stop = (event: { preventDefault(): void }) => event.preventDefault();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          data-testid="dockview-dv-default-tab"
          data-dirty={dirty || undefined}
          className="dv-default-tab group/tab"
          onPointerDown={(event) => {
            middle.current = event.button === 1;
          }}
          onPointerUp={(event) => {
            if (middle.current && event.button === 1) close([id]);
            middle.current = false;
          }}
          onPointerLeave={() => {
            middle.current = false;
          }}
        >
          {view?.icon !== undefined && (
            <span className="dv-tab-icon">
              <Icon name={view.icon} className="size-3.5" />
            </span>
          )}
          <span className="dv-default-tab-content">{title}</span>
          <button
            type="button"
            className="dv-default-tab-action"
            aria-label={workbench.text("view.close", "Close {title}", { title })}
            onPointerDown={stop}
            onClick={(event: ReactMouseEvent) => {
              event.preventDefault();
              close([id]);
            }}
          >
            {dirty ? (
              <>
                <span className="dv-tab-dirty group-hover/tab:hidden" aria-hidden="true" />
                <Icon name="x" className="hidden size-3.5 group-hover/tab:block" />
              </>
            ) : (
              <Icon name="x" className="size-3.5" />
            )}
          </button>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onSelect={() => close([id])}>{t("tab.close", "Close")}</ContextMenuItem>
        <ContextMenuItem
          disabled={siblings.length < 2}
          onSelect={() => close(siblings.filter((s) => s !== id))}
        >
          {t("tab.close-others", "Close Others")}
        </ContextMenuItem>
        <ContextMenuItem
          disabled={at === siblings.length - 1}
          onSelect={() => close(siblings.slice(at + 1))}
        >
          {t("tab.close-right", "Close to the Right")}
        </ContextMenuItem>
        <ContextMenuItem onSelect={() => close(siblings)}>
          {t("tab.close-all", "Close All")}
        </ContextMenuItem>
        {entries.length > 0 && <ContextMenuSeparator />}
        <MenuEntries
          nodes={entries}
          family={contextMenuFamily}
          run={(command) => void workbench.execute(command)}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/**
 * A view's dock panel. A press inside it makes it the dock's active panel: dockview activates a
 * panel when the focus enters it, and none enters when its content still holds the focus from
 * before another panel became active (statewalker/statewalker-platform#147).
 */
function ViewPanel({ api, params }: IDockviewPanelProps<ViewParams>) {
  const workbench = useContext(WorkbenchContext);
  if (!workbench) return null;
  return (
    <div
      className="contents"
      onPointerDownCapture={() => {
        if (!api.isActive || !api.isGroupActive) api.setActive();
      }}
    >
      <ViewContent workbench={workbench} view={params.view} />
    </div>
  );
}

function SurfacePanel({ params }: IDockviewPanelProps<SurfaceParams>) {
  const workbench = useContext(WorkbenchContext);
  return workbench ? <SurfaceContent workbench={workbench} surface={params.surface} /> : null;
}

const components = { view: ViewPanel, surface: SurfacePanel };

/**
 * One open view, wherever it shows (a dock panel, a drawer, a phone's one panel): its
 * component, resolved through the view's lazy reference and given its `panel`, with its
 * context menu. `view` is the open view's identity (a view's id, or an instance's).
 */
export function ViewContent({ workbench, view }: { workbench: Workbench; view: string }) {
  useRevision(workbench);
  const [loaded, setLoaded] = useState<{
    View?: ComponentType<{ panel: ViewPanelModel }>;
    error?: unknown;
  }>({});
  const viewId = viewOfId(view);
  useEffect(() => {
    const entry = workbench.view(viewId);
    if (!entry) return;
    let live = true;
    setLoaded({});
    entry.component<ComponentType<{ panel: ViewPanelModel }>>().then(
      (View) => live && setLoaded({ View }),
      (error: unknown) => live && setLoaded({ error }),
    );
    return () => {
      live = false;
    };
  }, [workbench, viewId]);
  const panel = workbench.panel(view);
  const input = workbench.input(view);
  const { View } = loaded;
  // Rendered again when the view, its panel or its input changes, not on every model change.
  const element = useMemo(() => (View ? <View panel={panel} /> : undefined), [View, panel, input]);

  let content: ReactNode;
  if (loaded.error !== undefined) content = <ViewFailure view={view} error={loaded.error} />;
  else if (!element) content = <Loading />;
  else content = <ViewBoundary view={view}>{element}</ViewBoundary>;
  return (
    <ViewContextMenu workbench={workbench} view={view}>
      {content}
    </ViewContextMenu>
  );
}

/**
 * The `view/context` entries for this view, on right click (none: the browser's own menu). The
 * entries are read when the menu opens, after the view's own `onContextMenu` set its context for
 * what is under the pointer: the inner element hears the event after the view and before the
 * menu's trigger, and keeps it from the trigger when there is nothing to show.
 */
function ViewContextMenu({
  workbench,
  view,
  children,
}: {
  workbench: Workbench;
  view: string;
  children: ReactNode;
}) {
  useRevision(workbench);
  const entries = () =>
    workbench.menu("view/context", workbench.whenContext({ target: view, active: view }));
  const nodes = entries();
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div className="h-full w-full overflow-auto">
          {/* biome-ignore lint/a11y/noStaticElementInteractions: it only gates the menu's events */}
          <div
            className="contents"
            onContextMenu={(event) => {
              if (entries().length === 0) event.stopPropagation();
            }}
            onPointerDown={(event) => {
              // A touch's long press opens the menu from its press, with the context as it is.
              if (event.pointerType === "touch" && entries().length === 0) event.stopPropagation();
            }}
          >
            {children}
          </div>
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <MenuEntries
          nodes={nodes}
          family={contextMenuFamily}
          run={(command) => void workbench.execute(command)}
        />
      </ContextMenuContent>
    </ContextMenu>
  );
}

/** One docked surface: its component, from the workbench's surface source. */
export function SurfaceContent({ workbench, surface }: { workbench: Workbench; surface: string }) {
  const [loaded, setLoaded] = useState<{ Surface?: ComponentType; error?: unknown }>({});
  useEffect(() => {
    const docked = workbench.docked().find((d) => d.surfaceId === surface);
    if (!docked) return;
    let live = true;
    docked.component<ComponentType>().then(
      (Surface) => live && setLoaded({ Surface }),
      (error: unknown) => live && setLoaded({ error }),
    );
    return () => {
      live = false;
    };
  }, [workbench, surface]);

  const name = `surface ${surface}`;
  if (loaded.error !== undefined) return <ViewFailure view={name} error={loaded.error} />;
  if (!loaded.Surface) return <Loading />;
  return (
    <ViewBoundary view={name}>
      <div data-testid="docked-surface" data-surface={surface} className="h-full overflow-auto">
        <loaded.Surface />
      </div>
    </ViewBoundary>
  );
}

/** A view or surface still loading, in the interface language. */
function Loading() {
  const workbench = useContext(WorkbenchContext);
  return (
    <div className="p-4 text-sm text-muted-foreground">
      {workbench?.text("view.loading", "Loading…") ?? "Loading…"}
    </div>
  );
}

function ViewFailure({ view, error }: { view: string; error: unknown }) {
  const workbench = useContext(WorkbenchContext);
  const params = { view, error: error instanceof Error ? error.message : String(error) };
  const fallback = "The view {view} failed: {error}";
  return (
    <div role="alert" className="p-4 text-sm text-destructive">
      {workbench ? workbench.text("view.failed", fallback, params) : fillText(fallback, params)}
    </div>
  );
}

/** A view that throws while rendering shows its error in its panel; the rest goes on. */
class ViewBoundary extends Component<{ view: string; children: ReactNode }, { error?: unknown }> {
  override state: { error?: unknown } = {};
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    if (this.state.error !== undefined)
      return <ViewFailure view={this.props.view} error={this.state.error} />;
    return this.props.children;
  }
}
