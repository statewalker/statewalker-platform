// The page (an application's, through its web/main.tsx: `startPage`). It holds no application logic: it connects to its app runtime's view hub
// as one subscriber (another tab or an agent is another), and shows every surface the hub sends.
//
//   - the state: webrun-views' ClientStub (writes and runs, pending, refusals), mirrored into
//     web_core and drawn by webrun-views-react (shadcn/ui on Tailwind), with this page's
//     components (components.tsx);
//   - the chrome: the workbench object's surface, drawn in the header as the menu bar, with its
//     dialogs and notifications (workbench.tsx); the settings object, while open, as a modal
//     (settings-dialog.tsx);
//   - the layout: DockView, themed by the same shadcn tokens (web/styles.css). Where a surface
//     goes is what its fragment's client half says (core.sdk/client's `SurfaceInfo`, surfaces.ts): a
//     side column on the left (the explorer), an aside on the right (File Properties), the
//     settings dialog, or, by default, the editors' group. Closing a panel runs the object's `close` action: it closes for every
//     connection, as the objects are shared. A surface the hub deletes closes its panel;
//   - phones (#635): below 768 px wide, or below 1024 and 480 high (landscape), no docking: one
//     surface at a time, chosen in a tab strip; on a touch screen 44 px targets and long presses.
//
// What only a page can do it does itself, as items of the menus the client halves give (the
// explorer's: mount a folder the person picks, re-grant access) and its own (lock the vault). The
// storages this browser holds the page serves to the runtime, on every host
// (@statewalker/core.shell.browser).

import { folderHandles } from "@statewalker/core.host.browser";
import {
  type AttachSnapshot,
  attachWorkspace,
  type Branding,
  type ClientHalf,
  isRuntimeEvent,
  type LayoutView,
  type RuntimeLink,
} from "@statewalker/core.sdk";
import { deviceLinkIn, inviteIn } from "@statewalker/core.sdk/access/sign-in";
import type { ClientModule } from "@statewalker/core.sdk/client";
import { connectionViewOf, isViewStateId } from "@statewalker/core.sdk/views";
import type { PointMenuEntry } from "@statewalker/core.ui.view-shadcn";
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
  cn,
  fileIconName,
  Icon,
  nameDialogClose,
  PointMenu,
  setAssetBase,
  toast,
} from "@statewalker/core.ui.view-shadcn";
import {
  APPEARANCE_VIEW,
  BROWSER_DATA_VIEW,
  ChoosePerspective,
  DIALOGS_VIEW_PREFIX,
  type FileMoved,
  isEditor,
  KeepViewState,
  OpenViewStates,
  OUTLINE_VIEW_PREFIX,
  PEOPLE_VIEW,
  PLACE_VIEW,
  PROPERTIES_VIEW_PREFIX,
  ShowOutline,
  ShowSettings,
  ShowWorkbench,
  YOU_VIEW,
} from "@statewalker/system.workbench/api";
import { ClientStub, type Port } from "@statewalker/webrun-views";
import {
  CardChrome,
  type SurfaceMirror,
  useSurfaceMirror,
  ViewsSurface,
} from "@statewalker/webrun-views-react";
import {
  type DockviewApi,
  type DockviewGroupPanel,
  DockviewReact,
  type DockviewReadyEvent,
  type IDockviewHeaderActionsProps,
  type IDockviewPanel,
  type IDockviewPanelHeaderProps,
  type IDockviewPanelProps,
} from "dockview-react";
import {
  type ComponentProps,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import {
  APPLICATION,
  type ApplicationName,
  activateInstalled,
  addedVisitor,
  addressAt,
  addStyles,
  applicationIn,
  applicationsElsewhere,
  applicationsHere,
  BASE,
  BOOT,
  type ClientHalfSource,
  call,
  canStartHere,
  chooseApplication,
  configurePage,
  connect,
  content,
  currentApplication,
  deleteApplication,
  deleteForGood,
  entryOf,
  HOST,
  type Invitation,
  isNewHost,
  isOpenHost,
  type LoadedHalf,
  leaveApplication,
  loadClientHalf,
  moving,
  myApplications,
  NoAccess,
  nameOwnRuntime,
  nameThisBrowser,
  narrow,
  needsNoLogin,
  newApplication,
  offline,
  onSignedOut,
  openAnother,
  openApplication,
  openElsewhere,
  openRuntime,
  ownsRuntime,
  pageLink,
  pageStorages,
  person,
  RUNTIME,
  renameApplication,
  request,
  restoreApplication,
  rt,
  run,
  running,
  runPageItem,
  type SignedIn,
  servePageStorages,
  showInAddress,
  signedInAs,
  visitorAdded,
} from "../connection/index.js";
import { pageVault } from "../vault/index.js";
import {
  appPlaces,
  type DescribedPlaces,
  inLocale,
  type OwnPlaces,
  PERSPECTIVE_GROUP,
} from "./app-places.js";
import { applyAppearance, startAppearance } from "./appearance.js";
import { ApplicationsMenu } from "./applications-menu.js";
import { goToArea } from "./areas.js";
import { Bell } from "./bell.js";
import { applyBrand, BrandMark, HostBadges, type PageBrand } from "./brand.js";
import { InBrowserLanguage } from "./browser-language.js";
import { keepCentre } from "./centre.js";
import { type ColumnProps, ColumnRows, NamesColumn } from "./column.js";
import { pageRegistry } from "./components.js";
import { PageDirection, type TextDirection, textDirection } from "./direction.js";
import {
  addBeside,
  assistantSpot,
  chosenFor,
  followMoves,
  homeInPlace,
  isWorkedIn,
  lastPane,
  moveEntries,
  moveTo,
  opensBehind,
  oppositeOf,
  placingOrder,
  rememberChoice,
  type Spot,
  spotFor,
  spotOpposite,
  stoodCentred,
  viewIn,
  workedIn,
  zoneOf,
} from "./dock.js";
import { pageProperties } from "./document-properties.js";
import { refuseStrayFiles } from "./dropped.js";
import { useEditorMenu } from "./editor-menu.js";
import { pressOnEnter } from "./enter.js";
import {
  column,
  columnDrawer,
  type Frame,
  listedInFront,
  pageFrame,
  setFrame,
  useOpen,
} from "./frame.js";
import { keepKeys } from "./keys-kept.js";
import { openLayout, soon } from "./layout.js";
import { type DeviceMode, deviceMode, layouts, pruneLayout, stackFront } from "./layouts.js";
import { useLeaving } from "./leaving.js";
import { LinkToast, useLink } from "./link.js";
import { NewDevice } from "./link-device.js";
import { onMayWrite, tellRefused, useMemberView } from "./member.js";
import type { Placed } from "./menus.js";
import { newViews } from "./new-views.js";
import { hideOpening, isOpening, keepOpening } from "./opening.js";
import { isOutline, outlineComes } from "./outline-comes.js";
import { pageOutlines } from "./outlines.js";
import { ownEntries, placeEntries, resetViews } from "./own-places.js";
import { pageTabs } from "./page-tabs.js";
import { pagePalettes } from "./palettes.js";
import { DocumentArea, HandStrip } from "./palettes-view.js";
import { CENTRE, PanelId } from "./panel.js";
import { focusIn, servePanes } from "./panes.js";
import { Drawer, type PhoneAction, PhoneBar, phonePlace } from "./phone.js";
import { openPicker } from "./picker.js";
import { Moved, MovedAway, Taken, TakenAway } from "./place-settings.js";
import {
  arrangeAs,
  arrangementOf,
  asViews,
  bringsFirst,
  Centred,
  centreViews,
  isHere,
  openedBy,
  placeButtons,
  shownHere,
  sizeLeft,
  sizeSides,
} from "./place-views.js";
import { placeOfGroup, Rail, type RailButton, type RailView, railViews } from "./rail.js";
import { fileOf, opened } from "./recent.js";
import { refusedHalf } from "./refused-half.js";
import { pageSelections } from "./selections.js";
import { onShowView } from "./show-view.js";
import { type Column, foldedIn, pageSides, SIDES, type Side } from "./sides.js";
import { SignIn } from "./sign-in.js";
import { titleRows } from "./slots.js";
import { isOwnConnectionView, pageItems, pageSurfaces } from "./surfaces.js";
import { BACK_KEY, FORWARD_KEY, goIn, TabHistory } from "./tab-history.js";
import { apartFrom, filePath, fileTitle } from "./tab-titles.js";
import { keptTabs } from "./tabs.js";
import { Toolbox } from "./toolbox.js";
import { pageTools, panelAt } from "./tools.js";
import { VaultDialog } from "./vault-dialog.js";
import type { ChosenZone } from "./view-place.js";
import { useKeptScroll } from "./view-scroll.js";
import { viewStates } from "./view-states.js";
import {
  argsOf,
  askedHere,
  commandList,
  focusRequest,
  type MenuItem,
  OnlyReadNote,
  openBehind,
  PAGE,
  PageItems,
  PageTexts,
  pageNotices,
  passOver,
  runCommand,
  runOn,
  StatusBar,
  takesKeys,
  useCoarse,
  useLook,
  useMenus,
  useModel,
  useNarrow,
  useT,
  viewList,
} from "./workbench.js";
import { followWriting, writtenIn } from "./writing.js";

const WORKBENCH = "workbench";
const SETTINGS = "settings";
/** The views the groups of the settings dialog show (what this browser keeps, the model's key): they
 * stay open once the dialog is closed. */
const inSettings = new Set<string>([
  APPEARANCE_VIEW,
  BROWSER_DATA_VIEW,
  PEOPLE_VIEW,
  PLACE_VIEW,
  YOU_VIEW,
]);
const isInSettings = (id: string) => {
  // told while the dialog is closed too: one left open is no tab
  const { settingsViews } = (pageClient?.model(WORKBENCH) ?? {}) as { settingsViews?: string[] };
  for (const view of settingsViews ?? []) inSettings.add(view);
  const { groups } = (pageClient?.model(SETTINGS) ?? {}) as {
    groups?: { view?: { id: string } }[];
  };
  for (const { view } of groups ?? []) if (view) inSettings.add(view.id);
  return inSettings.has(id);
};
/** Surfaces that are not panels: the workbench is the header's menu bar, settings a dialog, and
 * the views a client half places in it (the explorer's mounts) are drawn inside it; a connection
 * view (`<view>@<client>`: this page's own state of a view, the explorer's window of rows) is
 * read by its view's components; what the member's pages keep of a view (`viewStateId`) by the page
 * as it draws it; a view in another's slot is drawn there. */
const notPanel = (id: string) =>
  id === WORKBENCH ||
  (!!pageClient && isOwnConnectionView(id, pageClient.clientId, (s) => !!pageClient?.surface(s))) ||
  id === SETTINGS ||
  isInSettings(id) ||
  isViewStateId(id) ||
  id.startsWith(DIALOGS_VIEW_PREFIX) ||
  pageSurfaces.info(id)?.zone === "settings" ||
  // listed in the assistant's column
  (pageFrame() === "assistant" && pageSurfaces.inColumn(id)) ||
  !!pageSurfaces.slot(pageClient?.model(id));
const MirrorCtx = createContext<SurfaceMirror | undefined>(undefined);
/** This page's client stub: whose connection views are not panels. */
let pageClient: ClientStub | undefined;

/** The surface in front on this page (the status bar's items follow it), as the dock or the
 * phone's stack reports it, and told to the runtime too. */
const front = {
  id: "",
  listeners: new Set<() => void>(),
  set(client: ClientStub, shown: string) {
    const id = shown === CENTRE ? "" : shown;
    if (id && client.surface(WORKBENCH)) runOn(client, WORKBENCH, "activate", { id });
    // and to their own view, which a member who only reads may use too: the project they work in
    const own = client.surfaceIds().find((one) => one.startsWith(DIALOGS_VIEW_PREFIX));
    if (id && own) runOn(client, own, "activate", { id });
    if (id === front.id) return;
    front.id = id;
    if (pageSurfaces.info(id)?.listed) listedInFront.set(id);
    const file = fileOf(id);
    if (file) opened.add(RUNTIME, file);
    for (const l of front.listeners) l();
  },
  subscribe(l: () => void) {
    front.listeners.add(l);
    return () => void front.listeners.delete(l);
  },
};
const useFront = () => useSyncExternalStore(front.subscribe, () => front.id);
/** The project whose files' tabs need not name it (`PageOptions.homeProject`). */
let HOME_PROJECT: string | undefined;
/** The running application's brand in the header, as the runtime describes it (brand.tsx). */
let BRAND: PageBrand = { title: "" };

/** A view's data model, with that of this page's own connection view of it over it. */
const modelOf = (surfaceId: string, client?: ClientStub): unknown => {
  const model = client?.model(surfaceId);
  const own = client?.surfaceIds().find((id) => connectionViewOf(id)?.of === surfaceId);
  if (!own || !notPanel(own)) return model;
  return { ...(model as object), ...(client?.model(own) as object) };
};

/** Whether the document worked in has layers. */
const ofLayers = () => pageOutlines.current()?.value.layers === true;

/** A tab's title: what the surface's client half says, else an editor's file (tab-titles.ts), with
 * the editor's own name for itself where it says one: `editor` in its data. */
const titleOf = (surfaceId: string, t: ReturnType<typeof useT>, client?: ClientStub) => {
  // the parts of a drawing lie over one another
  if (surfaceId.startsWith(OUTLINE_VIEW_PREFIX) && ofLayers()) return t("outline.layers", "Layers");
  const model = modelOf(surfaceId, client);
  const { editor, uri } = (model ?? {}) as { editor?: unknown; uri?: unknown };
  const said = pageSurfaces.title(surfaceId, model, t);
  if (said && client && typeof uri === "string" && !isEditor(surfaceId)) {
    // the versions of two files of one name
    const others = client.surfaceIds().flatMap((id) => {
      const other = id === surfaceId || notPanel(id) ? undefined : client.model(id);
      const about = (other as { uri?: unknown } | undefined)?.uri;
      return typeof about === "string" && pageSurfaces.title(id, other, t) === said ? [about] : [];
    });
    return [said, apartFrom(uri, others)].filter(Boolean).join(" · ");
  }
  return (
    said ??
    fileTitle(
      surfaceId,
      pageTabs.all().map((tab) => tab.surfaceId),
      typeof editor === "string" && editor ? editor : undefined,
    ) ??
    surfaceId
  );
};

/** A tab's icon: what its client half says, else its view type's (sent with the surface), else
 * its file's type. */
const iconOf = (surfaceId: string, client?: ClientStub) =>
  pageSurfaces.icon(surfaceId, client?.model(surfaceId)) ??
  fileIconName(surfaceId.replace(/#.*$/, ""));

/** What `read` says of a group, read again as the page's layout changes. */
function useGroup<T>(api: DockviewApi, read: () => T): T {
  const subscribe = useCallback(
    (cb: () => void) => {
      const offs = [api.onDidLayoutChange(cb), api.onDidActivePanelChange(cb)];
      return () => {
        for (const off of offs) off.dispose();
      };
    },
    [api],
  );
  return useSyncExternalStore(subscribe, read);
}

/** Where the group of a panel is on the page: at a side, in the centre, or in a window of its own. */
type GroupPlace = Side | "main" | "floating";
const useGroupPlace = (api: DockviewApi, group: () => DockviewGroupPanel): GroupPlace =>
  useGroup(api, () => {
    const at = group();
    return at.api.location.type === "grid" ? placeOfGroup(at, pageSides) : "floating";
  });

/** A panel's tab: DockView's default tab (its classes), with the surface's icon and the menu that
 * moves the view, opened by its button, a right click or a long press, or, on the tab, by the menu
 * key or Shift+F10. */
export function SurfaceTab({
  api,
  containerApi,
  params: made,
}: IDockviewPanelHeaderProps<{ surfaceId: string }>) {
  // the tab's header is not drawn again with its panel's parameters
  const surfaceId = useSyncExternalStore(pageTabs.subscribe, () => pageTabs.get(api.id)?.surfaceId);
  const params = { surfaceId: surfaceId ?? made.surfaceId };
  const [title, setTitle] = useState(api.title);
  const [icon, setIcon] = useState("");
  useEffect(() => {
    const off = api.onDidTitleChange((e) => setTitle(e.title));
    return () => off.dispose();
  }, [api]);
  // the view type's icon comes with the surface's data model, perhaps after the tab
  useEffect(() => {
    setIcon(iconOf(params.surfaceId, pageClient));
    return pageClient?.onChange((id) => {
      if (id === params.surfaceId) setIcon(iconOf(id, pageClient));
    });
  }, [params.surfaceId]);
  const t = useT();
  const openMenu = useContext(TabMenu);
  const place = useGroupPlace(containerApi, () => api.group);
  const compact = place !== "main";
  const path = filePath(params.surfaceId, HOME_PROJECT);
  return (
    <div
      className="dv-default-tab gap-1.5"
      title={path ?? title}
      data-tab={params.surfaceId}
      data-panel-id={api.id}
      data-listed={pageSurfaces.info(params.surfaceId)?.listed || undefined}
    >
      {icon ? <Icon name={icon} className="size-3.5" /> : null}
      <span className="dv-default-tab-content" dir="auto">
        {title}
      </span>
      {compact ? null : (
        <button
          type="button"
          className="dv-default-tab-action"
          tabIndex={-1}
          aria-haspopup="menu"
          aria-label={t("tab.menu", "Move {title}", { title: title ?? "" })}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            const { left, bottom } = e.currentTarget.getBoundingClientRect();
            openMenu(api.id, { x: left, y: bottom });
          }}
        >
          <Icon name="chevron-down" plain className="size-3.5" />
        </button>
      )}
      {/* the one view at the start is its icon's to hide, a window's row has its own */}
      {place === "start" || place === "floating" ? null : (
        <button
          type="button"
          // at the end and below it shows on the tab in front, and under the pointer (styles.css)
          className={cn("dv-default-tab-action", compact && "sw-tab-close")}
          tabIndex={-1}
          aria-label={t("tab.closeView", "Close")}
          title={t("tab.closeView", "Close")}
          onPointerDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.preventDefault();
            api.close();
          }}
        >
          <Icon name="x" plain className="size-3.5" />
        </button>
      )}
    </div>
  );
}

/** The surfaces the mirror shows, in arrival order; re-renders on every create and delete.
 * `which`: those to keep (default: the panels). */
function useSurfaceIds(
  mirror: SurfaceMirror | undefined,
  which: (id: string) => boolean = (id) => !notPanel(id),
): string[] {
  const subscribe = (cb: () => void) => mirror?.onChange(cb) ?? (() => {});
  const snapshot = () => mirror?.surfaceIds().join("\n") ?? "";
  return useSyncExternalStore(subscribe, snapshot)
    .split("\n")
    .filter((id) => id && which(id));
}

/** Whether a surface's data model arrived: its type's `place` is known. Its version comes last. */
const hasModel = (client: ClientStub, id: string) =>
  !client.surface(id)?.profile || client.version(id) !== undefined;

/** Those of `ids` whose data model arrived; re-renders as they do. */
function useWithModel(client: ClientStub, ids: readonly string[]): string[] {
  const subscribe = useCallback((cb: () => void) => client.onChange(cb), [client]);
  return useSyncExternalStore(subscribe, () => ids.filter((id) => hasModel(client, id)).join("\n"))
    .split("\n")
    .filter(Boolean);
}

/** This member's own dialogs (an approval of their call, an agent's question in their turn): the
 * runtime sends this page only its user's (#328); each is drawn as a modal, not as a panel. */
function MemberDialogs({ mirror }: { mirror: SurfaceMirror }) {
  const ids = useSurfaceIds(mirror, (id) => id.startsWith(DIALOGS_VIEW_PREFIX));
  return (
    <>
      {ids.map((id) => (
        <ViewsSurface key={id} mirror={mirror} surfaceId={id} />
      ))}
    </>
  );
}

/** Over a file that is edited here, for a member who only reads: why nothing can be typed. */
function OnlyRead({ surfaceId }: { surfaceId: string }) {
  return pageClient && isEditor(surfaceId) ? (
    <OnlyReadNote client={pageClient} surfaceId={surfaceId} />
  ) : null;
}

/** What a panel shows: its view, drawn anew when a tab shows another file. */
function PanelView({
  mirror,
  panelId,
  surfaceId,
}: {
  mirror: SurfaceMirror;
  panelId: string;
  surfaceId: string;
}) {
  const shown = useRef(surfaceId);
  // before the new view tells of itself
  useLayoutEffect(() => {
    if (shown.current !== surfaceId) pageOutlines.forget(panelId);
    shown.current = surfaceId;
  }, [panelId, surfaceId]);
  return (
    <PanelId.Provider value={panelId}>
      {/* the panel is the frame: a view's cards draw none of their own */}
      <CardChrome.Provider value="flat">
        <OnlyRead surfaceId={surfaceId} />
        <ViewsSurface key={surfaceId} mirror={mirror} surfaceId={surfaceId} />
      </CardChrome.Provider>
    </PanelId.Provider>
  );
}

function SurfacePanel({ api, params }: IDockviewPanelProps<{ surfaceId: string }>) {
  const mirror = useContext(MirrorCtx);
  // the dock is left-to-right (statewalker-root#912); a panel's contents follow the document
  const dir = textDirection(useContext(PageTexts).locale);
  const root = useRef<HTMLDivElement>(null);
  const moves = useCallback(
    (moved: () => void) => {
      // docked in another group, or floating: once its element is there
      const later = () => void requestAnimationFrame(moved);
      const offs = [api.onDidGroupChange(later), api.onDidLocationChange(later)];
      return () => {
        for (const off of offs) off.dispose();
      };
    },
    [api],
  );
  useKeptScroll(root, params.surfaceId, moves);
  const { menu, onContextMenu } = useEditorMenu(api.id);
  return (
    <div dir={dir} className="flex h-full flex-col bg-background" onContextMenu={onContextMenu}>
      {menu}
      <Toolbox panelId={api.id} />
      <DocumentArea panelId={api.id}>
        <div
          ref={root}
          // a file has nearly the whole of its tab
          className={cn(
            "min-h-0 min-w-0 flex-1 overflow-auto",
            isEditor(params.surfaceId) ? "p-2" : "p-4",
          )}
          data-panel={params.surfaceId}
          data-panel-id={api.id}
        >
          {mirror ? (
            <PanelView mirror={mirror} panelId={api.id} surfaceId={params.surfaceId} />
          ) : null}
        </div>
      </DocumentArea>
    </div>
  );
}

/** The page's panels: the views everybody sees, and this page's own tabs of files, once their
 * editors are here. */
function usePanels(ids: readonly string[]): string[] {
  const tabs = useSyncExternalStore(pageTabs.subscribe, pageTabs.all);
  return useMemo(
    () => [
      ...ids.filter((id) => !isEditor(id)),
      ...tabs.filter((t) => ids.includes(t.surfaceId)).map((t) => t.id),
    ],
    [ids, tabs],
  );
}

/** Keeps the page's tabs in step with the editors there are: one whose file moved follows it, one
 * whose editor closed goes. */
function useTabsOf(client: ClientStub) {
  useEffect(() => {
    let followed = 0;
    const follow = (id: string, now: boolean) => {
      if (id !== WORKBENCH && !id.startsWith(DIALOGS_VIEW_PREFIX)) return;
      const moves = ((client.model(id) as { moves?: FileMoved[] }).moves ?? []).filter(
        (m) => m.n > followed,
      );
      for (const { from, to, n } of moves) {
        followed = Math.max(followed, n);
        if (!now) continue;
        viewStates.moved(from, to);
        pageTabs.moved(from, to);
      }
    };
    // what moved before this page started is not in its tabs
    for (const id of client.surfaceIds()) follow(id, false);
    const here = new Set(client.surfaceIds().filter(isEditor));
    return client.onChange((id) => {
      follow(id, true);
      if (!isEditor(id)) return;
      if (client.surface(id)) here.add(id);
      else if (here.delete(id)) pageTabs.gone(id);
    });
  }, [client]);
}

/** How long a view a command shows is waited for, to give it the keys. */
const KEYS_WITHIN = 5000;

/** Calls `show` with each view the runtime brings to the front (the workbench's `focus`: a view this
 * page's menu shows), from now on; a file's editor gets a tab, given to `onFile`. `keys`: the view
 * takes the keys, as a command run here asked for it. */
function useFocus(
  client: ClientStub,
  show: (id: string, keys: boolean) => void,
  onFile: (tab: string, keys: boolean) => void,
) {
  const latest = useRef<(asked: string, model: unknown, own: boolean) => void>(() => {});
  latest.current = (asked, model, own) => {
    // a view in a slot comes to the front with the view it is in
    const id = pageSurfaces.outermost(asked, (s) => client.model(s));
    if (!isEditor(id)) {
      if (askedHere(model)) outlineComes.use(id);
      return show(id, takesKeys(model, own));
    }
    const tab = pageTabs.show(id);
    // one an agent opens, or another page, was not asked for here
    if (askedHere(model)) pageTabs.opened(tab);
    onFile(tab, takesKeys(model, own));
  };
  useEffect(() => {
    // what was asked before this page showed anything is not asked of it
    focusRequest(client.model(WORKBENCH), false);
    return client.onChange((id) => {
      const own = id.startsWith(DIALOGS_VIEW_PREFIX);
      const view = own || id === WORKBENCH ? focusRequest(client.model(id), own) : undefined;
      if (view) latest.current(view, client.model(id), own);
    });
  }, [client]);
}

/** A panel came to the front: the Outline and the toolbox follow the document worked in. */
function inFront(panelId: string, worked: boolean) {
  pageTabs.inFront(panelId);
  pageOutlines.inFront(panelId, worked);
  pageProperties.inFront(panelId, worked);
  pageTools.inFront(panelId, worked);
}

/** Brings a view to the front with `show` when the Outline view goes to an entry of it, or a client half
 * asks for it. */
function useReveal(show: (id: string) => void) {
  const latest = useRef(show);
  latest.current = show;
  useEffect(() => pageOutlines.onReveal((id) => latest.current(id)), []);
  useEffect(() => onShowView((id) => latest.current(id)), []);
}

type Point = { x: number; y: number };
/** Opens the menu of a panel's tab at a point. */
const TabMenu = createContext<(panelId: string, at: Point) => void>(() => {});

/** Whether a panel is a file's tab docked in the centre. */
const isFile = (panel: IDockviewPanel | undefined): panel is IDockviewPanel =>
  !!panel &&
  !!pageTabs.get(panel.id) &&
  panel.group.api.location.type === "grid" &&
  zoneOf(panel) === "main";

/** The pane a file's tab was opened from (tabs.ts). */
const openerOf = (panelId: string) => pageTabs.get(panelId)?.opener;

/** Before a group's tabs: Back and Forward of the tab in front, or what a window is moved by. */
function GroupStart({ activePanel, group, containerApi }: IDockviewHeaderActionsProps) {
  const place = useGroupPlace(containerApi, () => group);
  // its place, for the page's styles
  useLayoutEffect(() => {
    group.element.dataset.place = place;
  }, [group, place]);
  return place === "floating" ? (
    <span aria-hidden className="flex h-full items-center ps-1.5 text-muted-foreground">
      <Icon name="grip-vertical" plain className="size-3.5" />
    </span>
  ) : (
    <TabHistory id={activePanel?.id} />
  );
}

/** Puts a view back in the page, where it would open by itself. */
const DockBack = createContext<(panelId: string) => void>(() => {});

/** After a group's tabs: at the page's start the buttons of the view shown (`TitleTools`), at its end
 * and below the one that folds the side away, in a window those that dock it again and close it. */
export function GroupEnd({ activePanel, group, containerApi }: IDockviewHeaderActionsProps) {
  const t = useT();
  const place = useGroupPlace(containerApi, () => group);
  // one between the documents, or below some of them, is of no side that folds
  const side = useGroup(containerApi, () => pageSides.at(group.id));
  const dockBack = useContext(DockBack);
  const row = useRef<HTMLDivElement>(null);
  const id = activePanel?.id;
  useLayoutEffect(
    () => (id && place === "start" && row.current ? titleRows.give(id, row.current) : undefined),
    [id, place],
  );
  if (place === "start")
    return <div ref={row} data-title-tools className="flex h-full items-center pe-1" />;
  if (place === "main" || !activePanel) return null;
  const button = (icon: string, label: string, onClick: () => void) => (
    <Button
      variant="ghost"
      size="icon"
      className="size-7 text-muted-foreground"
      aria-label={label}
      title={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onClick}
    >
      <Icon name={icon} plain />
    </Button>
  );
  if (place !== "floating")
    return side !== place ? null : (
      <div className="flex h-full items-center pe-1">
        {button(
          side === "below" ? "chevron-down" : "panel-right-close",
          t("side.hide", "Hide These Panels"),
          () => toggleSide(side),
        )}
      </div>
    );
  return (
    <div className="flex h-full items-center gap-0.5 pe-1">
      {button("panel-right-close", t("tab.dock", "Put back in the page"), () =>
        dockBack(activePanel.id),
      )}
      {button("x", t("tab.closeView", "Close"), () => activePanel.api.close())}
    </div>
  );
}

/** In the centre while no document is open: how to open one. */
function EmptyCentre() {
  const t = useT();
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 bg-background p-6 text-center text-muted-foreground text-sm">
      <p>{t("centre.empty", "Files and views you open are shown here.")}</p>
      <Button variant="outline" size="sm" onClick={() => commandList.open()}>
        <Icon name="search" plain />
        {t("menu.commands", "Find a Command…")}
      </Button>
    </div>
  );
}

/** The width of a pane, or of a file opened from one, that splits the centre: half of what it
 * splits, so the columns at the sides keep theirs. */
function halfOf(
  api: DockviewApi,
  surfaceId: string,
  { position, width }: Spot,
  /** It is halved whatever the views are: the assistant's page. */
  always = false,
) {
  if (width || !position || !("referencePanel" in position) || position.direction === "within")
    return undefined;
  const beside = position.referencePanel;
  if (!always && ![surfaceId, beside].some((id) => pageSurfaces.info(id)?.opposite))
    return undefined;
  const from = api.getPanel(beside);
  return from && isWorkedIn(from) ? Math.round(from.group.api.width / 2) : undefined;
}

/** Unfolds the side a view goes to. */
function revealAt(api: DockviewApi, { position }: Spot, dir: TextDirection) {
  if (!position) return;
  if ("referencePanel" in position)
    pageSides.reveal(api.getPanel(position.referencePanel)?.group.id);
  // in a column of its own at an edge, beside those folded there
  else if (position.direction === "below") pageSides.unfold("below");
  else pageSides.unfold((position.direction === "left") === (dir === "ltr") ? "start" : "end");
}

/** The side a view the application's layout opens is folded at: what stands at the end and below
 * waits for its icon (at the start too, in the assistant's page), unless that side is open already.
 * So does an Outline that another page opened by itself. */
function foldsAt(surfaceId: string, zone: string): Side | undefined {
  const waits = outlineComes.waits(surfaceId);
  if (!waits && !pageSurfaces.laidOut().includes(surfaceId)) return undefined;
  const side =
    zone === "aside"
      ? "end"
      : zone === "below"
        ? "below"
        : // its names are in the assistant's column
          zone === "side" && (waits || pageFrame() === "assistant")
          ? "start"
          : undefined;
  return side && (pageSides.isFolded(side) || !pageSides.has(side)) ? side : undefined;
}

/** The application's places on this page: which is in front, those of its views that are open, and a
 * way to each. `open`: the panels there are, in any place; `mode`: how the page is drawn. */
function useAppPlaces(
  client: ClientStub,
  open: readonly string[],
  withModel: readonly string[],
  mode: DeviceMode,
) {
  const version = useSyncExternalStore(appPlaces.subscribe, appPlaces.version);
  useEffect(() => {
    if (!appPlaces.on || !withModel.length) return;
    const views = open.filter((id) => !pageTabs.get(id));
    const told = views
      .filter((id) => withModel.includes(id))
      .map((id) => ({ id, by: openedBy(client, id) }));
    appPlaces.settle(told, views);
    newViews.seen(told.map(({ by }) => by));
  }, [client, open, withModel]);
  /** Enters a place; the first time, when nothing of it is open, or when it is in front already, its
   * first view comes. */
  const enter = (id: string) => {
    const again = id === appPlaces.front()?.id;
    appPlaces.enter(id);
    fill(again);
  };
  const fill = (again = false) => {
    const has = open.some((panel) => !pageTabs.get(panel) && isHere(client, panel));
    const [first] = appPlaces.commands();
    if (first && bringsFirst({ again, has, left: !!appPlaces.left(mode) }))
      void runCommand(client, WORKBENCH, { command: first });
  };
  const views = () => open.filter((id) => !pageTabs.get(id));
  /** Shows the places of another perspective, here and on the person's other devices. */
  const choose = (id: string) => {
    void runCommand(client, WORKBENCH, {
      command: ChoosePerspective.id,
      args: { perspective: id },
    });
    if (appPlaces.choose(id, views())) fill();
  };
  // what they chose on another device
  const { perspective, perspectives, placed } = useModel(client, useMemberView(client) ?? "");
  const follow = useRef(() => {});
  follow.current = () => {
    if (perspectives && placed) appPlaces.own({ perspectives, placed } as OwnPlaces, perspective);
    if (typeof perspective === "string" && appPlaces.follow(perspective, views())) fill();
  };
  useEffect(() => follow.current(), [perspective, perspectives, placed]);
  const t = useT();
  const { locale } = useContext(PageTexts);
  useEffect(() => {
    perspectiveList.open = () => {
      const shown = appPlaces.perspective()?.id;
      openPicker({
        title: ["perspectives", "Perspectives"],
        placeholder: ["perspectives.find", "Find a perspective"],
        items: () =>
          appPlaces.perspectives().map(({ id, title, icon, places }) => {
            const names = places.map((p) => inLocale(p.title, locale)).join(", ");
            return {
              id,
              label: inLocale(title, locale) ?? id,
              icon,
              detail: [
                ...(id === shown ? [t("perspectives.shown", "shown now")] : []),
                ...(appPlaces.isShared(id) ? [t("perspectives.shared", "shared")] : []),
                names,
              ].join(" · "),
              choose: () => choose(id),
            };
          }),
      });
    };
  });
  return { version, enter };
}

/** Brings the views back where the application has them, set by the page that draws the dock. */
const resetLayout = { run: () => {} };

/** The perspectives to choose from, set by what shows their places. */
const perspectiveList = { open: () => {} };

/** The places as buttons, the one in front pressed. */
function usePlaceButtons(enter: (id: string) => void): RailButton[] {
  const t = useT();
  const { locale } = useContext(PageTexts);
  useSyncExternalStore(newViews.subscribe, newViews.version);
  const front = appPlaces.front()?.id;
  return appPlaces.list().map((place) => {
    const { id, icon } = place;
    const title = inLocale(place.title, locale) ?? id;
    const fresh = appPlaces.commands(place).some(newViews.has);
    return {
      id,
      title,
      icon,
      fresh,
      ...(fresh ? { says: t("places.new", "{place}, with something new", { place: title }) } : {}),
      pressed: id === front,
      onClick: () => enter(id),
    };
  });
}

/** The perspective whose places are shown, as a button that lists them all; none with one alone. */
function usePerspectiveButton(): RailButton | undefined {
  const t = useT();
  const { locale } = useContext(PageTexts);
  const shown = appPlaces.perspective();
  if (!shown) return undefined;
  const title = inLocale(shown.title, locale) ?? shown.id;
  return {
    id: shown.id,
    title,
    icon: shown.icon,
    says: t("perspectives.button", "Perspective: {title}. Choose another", { title }),
    onClick: () => perspectiveList.open(),
  };
}

/** Tells of the views that an install brought while the page is open: in which place they are, and a
 * way there. */
function useArrivals(
  entryOf: (command: string) => RailButton | undefined,
  enter: (id: string) => void,
) {
  const t = useT();
  const { locale } = useContext(PageTexts);
  useSyncExternalStore(newViews.subscribe, newViews.version);
  const latest = useRef({ entryOf, enter });
  latest.current = { entryOf, enter };
  const named = newViews.arrived().filter((command) => entryOf(command));
  const news = named.join("\n");
  useEffect(() => {
    if (!news) return;
    const commands = news.split("\n");
    newViews.told(commands);
    const places = [appPlaces.front(), ...appPlaces.list()];
    const homes = commands.map((c) => places.find((p) => p && appPlaces.commands(p).includes(c)));
    for (const place of new Set(homes)) {
      const here = commands.filter((_, i) => homes[i] === place);
      const views = here.map((c) => latest.current.entryOf(c)?.title).join(", ");
      const name = place && (inLocale(place.title, locale) ?? place.id);
      toast.info(
        name
          ? t("places.arrived", "New in {place}: {views}", { place: name, views })
          : t("views.arrived", "New under All Views: {views}", { views }),
        {
          duration: 15_000,
          action: {
            label: t("places.go", "Show"),
            onClick: () => {
              if (place) appPlaces.enter(place.id);
              latest.current.entryOf(here[0] ?? "")?.onClick();
            },
          },
        },
      );
    }
  }, [news]);
}

/** The panels brought to the front, the last one first; kept as the dock is drawn again (another
 * device mode or direction, the explorer opened again). */
let recent: readonly string[] = [];

function Dock({
  mirror,
  client,
  mode,
  dir,
}: {
  mirror: SurfaceMirror;
  client: ClientStub;
  mode: DeviceMode;
  /** The page's direction: the zones are placed for it, and its arrangement kept apart. */
  dir: TextDirection;
}) {
  const t = useT();
  const texts = useContext(PageTexts);
  const { locale } = texts;
  const [api, setApi] = useState<DockviewApi>();
  const surfaces = useSurfaceIds(mirror);
  const open = usePanels(surfaces);
  const withModel = useWithModel(client, surfaces);
  // what a screen reader is told as the panels move
  const said = useMemo(
    (): ComponentProps<typeof DockviewReact>["messages"] => ({
      panelOpened: (title) => t("panels.opened", "{title} opened", { title }),
      panelClosed: (title) => t("panels.closed", "{title} closed", { title }),
      groupMaximized: (title) => t("panels.maximized", "{title} maximized", { title }),
      groupRestored: (title) => t("panels.restored", "{title} restored", { title }),
      groupFloated: (title) => t("panels.floated", "{title} in a window of its own", { title }),
      groupDocked: (title) => t("panels.docked", "{title} docked", { title }),
    }),
    [texts],
  );
  const places = useAppPlaces(client, open, withModel, mode);
  const [centred] = useState(() => new Centred(stoodCentred(layouts.load(RUNTIME, mode, dir))));
  centred.keep(open);
  const ids = shownHere(open, client, (id) => {
    const panel = api?.getPanel(id);
    const stands =
      panel && (zoneOf(panel) === "main" || panel.group.api.location.type === "floating");
    return centred.of(id, stands, () => chosenFor(client, RUNTIME, mode, pageTabs.surfaceOf(id)));
  });
  /** The place drawn, by its version. */
  const drawn = useRef(places.version);
  /** The view to bring to the front once it is here, as its place comes. */
  const awaited = useRef<{ id: string; keys: boolean }>(undefined);
  const ready = useMemo(
    () => ids.filter((id) => withModel.includes(pageTabs.surfaceOf(id))),
    [ids, withModel],
  );
  const wanted = useSyncExternalStore(pageTabs.subscribe, pageTabs.wanted);
  const [closing] = useState(() => new Set<string>());
  const restored = useRef(false);
  const dock = useRef<HTMLDivElement>(null);
  const bring = (id: string, keys = false) => {
    outlineComes.shown(id);
    if (pageSurfaces.inColumn(id)) column.set(true);
    const panel = api?.getPanel(id);
    if (appPlaces.on && !panel) {
      awaited.current = { id, keys };
      // its place is known with its data
      if (!withModel.includes(pageTabs.surfaceOf(id)) || ids.includes(id)) return;
      const [place] = appPlaces.of(id, openedBy(client, id));
      if (place) appPlaces.enter(place);
      else if (open.includes(id)) appPlaces.take(id);
      return;
    }
    pageSides.reveal(panel?.group.id);
    panel?.api.setActive();
    if (keys && dock.current) focusIn(dock.current, id, KEYS_WITHIN);
  };
  const bringing = useRef(bring);
  bringing.current = bring;
  useFocus(client, bring, (tab, keys) => {
    if (keys && dock.current) focusIn(dock.current, tab, KEYS_WITHIN);
  });
  useReveal(bring);
  useEffect(followWriting, []);
  useEffect(keepKeys, []);
  useEffect(
    () =>
      api &&
      outlineComes.connect({
        api,
        outlines: pageOutlines,
        sides: pageSides,
        runtime: RUNTIME,
        mayOpen: () =>
          mode === "desktop" &&
          pageFrame() === "workbench" &&
          (!appPlaces.on || appPlaces.commands().includes(ShowOutline.id)),
        open: () => openBehind(client, ShowOutline.id),
      }),
    [api, client, mode],
  );
  useEffect(() => pageTabs.onOpened((tab, changes) => outlineComes.opened(tab, changes)), []);
  // the views the person uses: one they use at its side stays in front
  useEffect(() => {
    const element = dock.current;
    const used = (e: Event) => {
      const at = e.target as Element;
      const tab = at.closest(".dv-tab")?.querySelector<HTMLElement>("[data-tab]");
      outlineComes.use(tab?.dataset.panelId ?? panelAt(at));
    };
    const events = ["pointerdown", "keydown"];
    for (const type of events) element?.addEventListener(type, used, true);
    return () => {
      for (const type of events) element?.removeEventListener(type, used, true);
    };
  }, []);

  const [menu, setMenu] = useState<{ id: string; at: Point }>();
  const openMenu = useCallback((id: string, at: Point) => setMenu({ id, at }), []);
  // the tab that takes the focus, and the click around its text, is DockView's, made again when
  // the panel changes group: the dock listens for them all
  useEffect(() => {
    const element = dock.current;
    if (!element) return;
    const open = (e: Event, at?: Point) => {
      const tab = (e.target as Element).closest(".dv-tab");
      const id = tab?.querySelector<HTMLElement>("[data-tab]")?.dataset.panelId;
      if (!tab || !id) return;
      e.preventDefault();
      const { left, bottom } = tab.getBoundingClientRect();
      openMenu(id, at ?? { x: left, y: bottom });
    };
    // the menu key's own event gives no point to open at
    const onMenu = (e: MouseEvent) =>
      open(e, e.clientX || e.clientY ? { x: e.clientX, y: e.clientY } : undefined);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ContextMenu" || (e.shiftKey && e.key === "F10")) open(e);
    };
    element.addEventListener("contextmenu", onMenu);
    element.addEventListener("keydown", onKey);
    return () => {
      element.removeEventListener("contextmenu", onMenu);
      element.removeEventListener("keydown", onKey);
    };
  }, [openMenu]);
  const closeMenu = (id: string) => {
    setMenu(undefined);
    // the focus goes back to the tab, wherever it is by then
    setTimeout(() =>
      dock.current
        ?.querySelector(`[data-tab][data-panel-id="${CSS.escape(id)}"]`)
        ?.closest<HTMLElement>(".dv-tab")
        ?.focus(),
    );
  };
  /** Moves a view to a zone, for the views of its type later too; without one, to where it opens by
   * itself (`where`: at first). */
  const moveView = (id: string, zone: ChosenZone | undefined, where = zone) => {
    const panel = api?.getPanel(id);
    if (!api || !panel) return;
    const surfaceId = viewIn(panel);
    rememberChoice(client, RUNTIME, mode, surfaceId, zone);
    const spot = spotFor(api, client, dir, recent, id, where, surfaceId);
    revealAt(api, spot, dir);
    moveTo(api, panel, spot, dir);
  };
  const dockBack = (id: string) => {
    moveView(id, undefined);
    // it floats by itself: at the end instead
    if (api?.getPanel(id)?.group.api.location.type === "floating") moveView(id, "aside");
  };
  const menuItems = (id: string): PointMenuEntry[] => {
    const panel = api?.getPanel(id);
    if (!api || !panel) return [];
    const moves = moveEntries(panel.group.api.location.type === "floating", dir);
    const places = placeEntries(client, openedBy(client, id), { t, locale });
    return [
      ...moves.map(({ text, zone }) => ({
        label: t(...text),
        separator: !zone,
        onSelect: () => moveView(id, zone),
      })),
      ...(places.length
        ? [
            {
              label: t("places", "Places"),
              separator: true,
              items: places,
              onSelect: () => undefined,
            },
          ]
        : []),
      { label: t("tab.closeView", "Close"), separator: true, onSelect: () => panel.api.close() },
    ];
  };
  // a tab the person drags takes the place it is dropped at, and the centre stays
  useEffect(() => {
    if (!api) return;
    const follows = followMoves(api);
    const centre = () => {
      if (restored.current) keepCentre(api, dir);
    };
    // once DockView is done with the group it changed
    const offs = [api.onDidMovePanel, api.onDidRemoveGroup, api.onDidRemovePanel].map((event) =>
      event(() => queueMicrotask(centre)),
    );
    return () => {
      follows.dispose();
      for (const off of offs) off.dispose();
    };
  }, [api, dir]);

  // the tab in front is whole in its row, however many there are and however narrow a side makes it
  useEffect(() => {
    if (!api) return;
    const front = () => dock.current?.querySelectorAll(".dv-tab.dv-active-tab") ?? [];
    // its row gives way to the button of the tabs without room, and its title comes with its data
    const sized =
      typeof ResizeObserver === "undefined"
        ? undefined
        : new ResizeObserver(() => {
            for (const tab of front()) whole(tab);
          });
    let asked = 0;
    const show = () => {
      cancelAnimationFrame(asked);
      asked = requestAnimationFrame(() => {
        sized?.disconnect();
        for (const tab of front()) {
          whole(tab);
          sized?.observe(tab);
          if (tab.parentElement) sized?.observe(tab.parentElement);
        }
      });
    };
    const offs = [api.onDidLayoutChange(show), api.onDidActivePanelChange(show)];
    return () => {
      cancelAnimationFrame(asked);
      sized?.disconnect();
      for (const off of offs) off.dispose();
    };
  }, [api]);

  // the panes ask what only the dock knows: what covers the opposite one
  useEffect(() => {
    const element = dock.current;
    if (!api || !element) return;
    const front = (pane: string) => oppositeOf(api, pane, openerOf)?.group.activePanel;
    const off = servePanes({
      cover(pane) {
        const shown = front(pane);
        return shown && pageTabs.get(shown.id) ? shown.id : undefined;
      },
      uncover(pane) {
        const other = api.getPanel(pageSurfaces.info(pane)?.opposite ?? "");
        const here = api.getPanel(pane);
        if (!other || !here || other.group === here.group) return;
        other.api.setActive();
        here.api.setActive();
        focusIn(element, pane);
      },
      cross(pane) {
        const shown = front(pane);
        shown?.api.setActive();
        if (shown) focusIn(element, shown.id);
      },
    });
    // Escape in a file goes back to the pane it was opened from, unless the file takes it
    const onEscape = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const id = (e.target as Element).closest<HTMLElement>("[data-panel]")?.dataset.panelId;
      const own = id ? api.getPanel(id) : undefined;
      // it closes a window that opens as one (the help); what is typed in its search goes first
      const floats =
        own?.group.api.location.type === "floating" &&
        pageSurfaces
          .wishes(viewIn(own), client.model(viewIn(own)))
          .some((p) => "zone" in p && p.zone === "floating");
      if (own && floats) {
        const field = e.target as HTMLInputElement;
        if (field.type === "search" && field.value) return;
        e.preventDefault();
        own.api.close();
        if (api.activePanel) focusIn(element, api.activePanel.id);
        return;
      }
      const pane = id ? openerOf(id) : undefined;
      if (!pane || !oppositeOf(api, pane, openerOf)) return;
      e.preventDefault();
      api.getPanel(pane)?.api.setActive();
      focusIn(element, pane);
    };
    element.addEventListener("keydown", onEscape);
    return () => {
      off();
      element.removeEventListener("keydown", onEscape);
    };
  }, [api]);

  // This mode's arrangement, kept as it changes (N7).
  useEffect(() => {
    if (!api) return;
    const save = () => {
      if (restored.current)
        layouts.save(RUNTIME, mode, { ...api.toJSON(), folded: pageSides.folded() }, dir);
    };
    const layout = api.onDidLayoutChange(save);
    const sides = pageSides.subscribe(save);
    return () => {
      layout.dispose();
      sides();
    };
  }, [api, mode, dir]);

  // how this place is left, as another one comes
  useLeaving(
    () => (api && restored.current ? arrangementOf(api, client, recent) : undefined),
    mode,
  );

  // The panel in front, told to the runtime (File Properties shows its file). Before
  // the panels are added, so the first ones count too.
  useEffect(() => {
    const off = api?.onDidActivePanelChange(({ panel }) => {
      if (!panel || pageSides.keepOut(panel.group.id)) return;
      pageSides.reveal(panel.group.id);
      recent = [panel.id, ...recent.filter((id) => id !== panel.id)];
      inFront(panel.id, isWorkedIn(panel));
      front.set(client, pageTabs.surfaceOf(panel.id));
    });
    return () => off?.dispose();
  }, [api, client]);

  useEffect(
    () =>
      api &&
      pageSides.connect(api, dir, (group) =>
        group.panels.some((panel) => zoneOf(panel) === "main"),
      ),
    [api, dir],
  );

  // Panels follow the surfaces: one per surface, gone with it. The first ones come back where
  // this mode's saved arrangement had them.
  useEffect(() => {
    if (!api) return;
    if (!restored.current && ids.length) {
      restored.current = true;
      const kept = layouts.load(RUNTIME, mode, dir) as { panels?: object } | undefined;
      const saved = pruneLayout(
        // one without the centre's page was kept before there were places to a side: the views open
        // where they belong instead
        kept?.panels && CENTRE in kept.panels ? kept : undefined,
        // the centre's page too: the columns share the page anew without it
        [...ids, CENTRE],
        (id) => !!pageSurfaces.info(pageTabs.surfaceOf(id))?.embeds,
      );
      if (saved) {
        api.fromJSON(saved);
        pageSides.restore(foldedIn(saved.folded));
        // the active panel alone was told: the Outline follows the document beside it
        const document = workedIn(api, recent);
        if (document) inFront(document, true);
        const active = api.activePanel;
        if (active) inFront(active.id, isWorkedIn(active));
        // titled in today's language, not the saved one
        for (const panel of api.panels) panel.api.setTitle(titleOf(viewIn(panel), t, client));
      }
    }
    const closeOthers = () => {
      for (const panel of api.panels)
        if (panel.id !== CENTRE && !ids.includes(panel.id)) {
          closing.add(panel.id);
          panel.api.close();
        }
    };
    const entered = drawn.current !== places.version;
    drawn.current = places.version;
    const left = entered ? appPlaces.left(mode) : undefined;
    // the views of the place before make room first
    if (entered) closeOthers();
    keepCentre(api, dir);
    const fresh = ready.filter((id) => ids.includes(id) && !api.getPanel(id));
    const before = (id: string) => left?.views.find((v) => v.id === id)?.zone;
    const placing = placingOrder(fresh, client);
    if (left) {
      const rank = (id: string) => left.views.findIndex((v) => v.id === id) >>> 0;
      placing.sort((a, b) => rank(a) - rank(b));
    }
    for (const id of placing) {
      const surfaceId = pageTabs.surfaceOf(id);
      const homeId = pageSurfaces.home();
      const home = homeId ? api.getPanel(homeId) : undefined;
      const was = before(id);
      const chosen = was ?? chosenFor(client, RUNTIME, mode, surfaceId);
      const spot = spotFor(api, client, dir, recent, id, chosen, surfaceId);
      Object.assign(spot, sizeLeft(left, was));
      // a file opens opposite the pane it is opened from, or last used; without panes, beside the
      // one worked in, whichever group of the centre that is
      const pane = isEditor(surfaceId) ? (openerOf(id) ?? lastPane(api, recent)) : undefined;
      const opposite = pane && spotOpposite(api, pane, openerOf, dir);
      // one thing in the middle, and what it opens beside it
      const assistant =
        pageFrame() === "assistant" &&
        !chosen &&
        !spot.floating &&
        (spot.zone ?? pageSurfaces.zone(surfaceId)) === "main";
      const beside = isEditor(surfaceId)
        ? recent.map((r) => api.getPanel(r)).find(isFile)
        : undefined;
      // one of a pair goes opposite the other, over the files opened from it
      const mate = chosen ? undefined : pageSurfaces.info(surfaceId)?.opposite;
      const paired = mate && spotOpposite(api, mate, openerOf, dir);
      if (paired) spot.position = paired;
      else if (opposite) spot.position = opposite;
      else if (assistant)
        spot.position = assistantSpot(api, surfaceId, recent, dir) ?? spot.position;
      else if (beside) spot.position = { referencePanel: beside.id, direction: "within" };
      // what the application opens at the end and below waits there, folded
      const folds = was ? undefined : foldsAt(surfaceId, spot.zone ?? pageSurfaces.zone(surfaceId));
      if (!folds) revealAt(api, spot, dir);
      const half = halfOf(api, surfaceId, spot, assistant);
      const quiet = outlineComes.behind(surfaceId);
      const added = addBeside(
        api,
        () =>
          api.addPanel({
            id,
            ...(half ? { initialWidth: half } : {}),
            ...(quiet || opensBehind(api, surfaceId, spot, fresh) ? { inactive: true } : {}),
            component: "surface",
            title: titleOf(surfaceId, t, client),
            tabComponent: "surface",
            params: { surfaceId, ...(spot.zone ? { zone: spot.zone } : {}) },
            // an embedded page loads again when its element moves in the document: it stays put instead
            ...(pageSurfaces.info(surfaceId)?.embeds ? { renderer: "always" as const } : {}),
            ...(spot.floating
              ? { floating: spot.floating }
              : spot.position
                ? { position: spot.position }
                : {}),
          }),
        spot,
        dir,
      );
      if (quiet) outlineComes.arrived(added);
      const homeWidth = homeId ? pageSurfaces.info(homeId)?.width : undefined;
      const homePanel = homeId ? api.getPanel(homeId) : undefined;
      if (homeWidth && homeInPlace(homePanel) && (id === homeId || (!spot.editor && home)))
        homePanel?.group.api.setSize({ width: homeWidth });
      if (folds) pageSides.foldNew(folds, added.group, folds === "end" ? spot.width : spot.height);
    }
    closeOthers();
    keepCentre(api, dir);
    if (entered) {
      sizeSides(api, left, dir);
      arrangeAs(api, left, recent);
    }
    const asked = awaited.current;
    if (asked && open.includes(asked.id) && withModel.includes(pageTabs.surfaceOf(asked.id))) {
      awaited.current = undefined;
      bringing.current(asked.id, asked.keys);
    }
    // a tab that shows another file now
    for (const panel of api.panels) {
      const surfaceId = pageTabs.surfaceOf(panel.id);
      if (surfaceId === viewIn(panel)) continue;
      panel.api.updateParameters({ surfaceId });
      panel.api.setTitle(titleOf(surfaceId, t, client));
      if (api.activePanel === panel) front.set(client, surfaceId);
    }
    // two files of one name each say more, and two views of them
    for (const panel of api.panels) {
      const about = (client.model(viewIn(panel)) as { uri?: unknown } | undefined)?.uri;
      if (!isEditor(viewIn(panel)) && typeof about !== "string") continue;
      const title = titleOf(viewIn(panel), t, client);
      if (panel.title !== title) panel.api.setTitle(title);
    }
    const panel = wanted ? api.getPanel(wanted) : undefined;
    if (panel === undefined) return;
    // asked for: its side opens, though it is the one last worked in there
    pageSides.reveal(panel.group.id);
    if (api.activePanel === panel) pageTabs.inFront(panel.id);
    else panel.api.setActive();
    const keys = api.getPanel(pageTabs.keysTo(panel.id) ?? "");
    // a pane the file covers after all has no keys to take
    if (!keys || (keys !== panel && keys.group === panel.group)) return;
    keys.api.setActive();
    if (dock.current) focusIn(dock.current, keys.id);
  }, [api, ids, open, ready, withModel, closing, t, client, dir, mode, wanted, places.version]);

  // A change of language retitles the panels, and a drawing worked in its Outline.
  const layered = useSyncExternalStore(pageOutlines.subscribe, ofLayers);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `t` changes with the texts
  useEffect(() => {
    for (const panel of api?.panels ?? []) panel.api.setTitle(titleOf(viewIn(panel), t, client));
  }, [api, layered, useContext(PageTexts)]);
  // A title computed from the view's model (an explorer names its folder), or its view type's
  // (sent with the surface), known once it arrives.
  useEffect(
    () =>
      client.onChange((changed) => {
        // this page's own state of a view may name it (a pane, its folder)
        const id = notPanel(changed) ? (connectionViewOf(changed)?.of ?? changed) : changed;
        const title = pageSurfaces.info(id)?.title;
        if (typeof title === "function" || !title)
          for (const panel of api?.panels ?? []) {
            if (viewIn(panel) !== id) continue;
            const next = titleOf(id, t, client);
            if (panel.api.title === next) continue;
            panel.api.setTitle(next);
            // another view of its name may have to say more now
            if (!isEditor(id))
              for (const other of api?.panels ?? [])
                if (other !== panel && !isEditor(viewIn(other)))
                  other.api.setTitle(titleOf(viewIn(other), t, client));
          }
      }),
    [api, client, t],
  );

  // A column closed gives its place to the others of the centre, not to the explorer's.
  useEffect(() => {
    if (!api) return;
    const homeOf = () => {
      const home = api.getPanel(pageSurfaces.home() ?? "");
      return homeInPlace(home) && home?.group.api.isVisible ? home.group.api : undefined;
    };
    let width = homeOf()?.width;
    const offs = [
      api.onDidLayoutChange(() => {
        width = homeOf()?.width;
      }),
      api.onDidRemoveGroup(() => {
        const home = homeOf();
        // alone, it takes the page
        if (home && width && api.groups.some((g) => g.panels.some(isWorkedIn)))
          home.setSize({ width });
      }),
    ];
    return () => {
      for (const off of offs) off.dispose();
    };
  }, [api]);

  // A panel the person closes: a file's tab is this page's, another view closes for everyone (the
  // explorer only hides).
  useEffect(() => {
    const off = api?.onDidRemovePanel((panel) => {
      if (panel.id === CENTRE || closing.delete(panel.id) || pageSurfaces.info(panel.id)?.home)
        return;
      outlineComes.closed(panel);
      if (pageTabs.get(panel.id)) pageTabs.close(panel.id);
      else if (client.surface(panel.id)) void client.run(panel.id, { name: "close" });
    });
    return () => off?.dispose();
  }, [api, client, closing]);

  // DockView stays left-to-right under a right-to-left page (statewalker-root#912: its drop
  // targets, tab reordering and tab overflow break under dir="rtl"); only the zones are mirrored.
  // `isolate`: the floating windows' layers stay inside the dock, under dialogs and menus.
  return (
    <>
      {/* its room is kept from the start: the dock is laid out once, at the width it keeps */}
      {api ? (
        <DockRail
          api={api}
          client={client}
          mirror={mirror}
          bring={bring}
          openMenu={openMenu}
          enter={places.enter}
        />
      ) : (
        <span
          className={cn(
            "shrink-0",
            pageFrame() === "workbench"
              ? appPlaces.on
                ? "w-17"
                : "w-11"
              : column.isOpen()
                ? "w-64"
                : "w-12",
          )}
        />
      )}
      <div ref={dock} dir="ltr" className="sw-sheet isolate min-w-0 flex-1">
        <TabMenu.Provider value={openMenu}>
          <DockBack.Provider value={dockBack}>
            <DockviewReact
              floatingGroupBounds="boundedWithinViewport"
              // a window has one row: its empty part moves it
              floatingGroupDragHandle="tabbar"
              theme={{ name: "shadcn", className: "dockview-theme-shadcn" }}
              components={{ surface: SurfacePanel, centre: EmptyCentre }}
              messages={said}
              tabComponents={{ surface: SurfaceTab, centre: () => <span data-centre /> }}
              prefixHeaderActionsComponent={GroupStart}
              rightHeaderActionsComponent={GroupEnd}
              onReady={(e: DockviewReadyEvent) => setApi(e.api)}
            />
          </DockBack.Provider>
        </TabMenu.Provider>
      </div>
      {menu ? (
        <PointMenu
          at={menu.at}
          items={menuItems(menu.id)}
          label={t("tab.menu", "Move {title}", {
            title: titleOf(pageTabs.surfaceOf(menu.id), t, client),
          })}
          onClose={() => closeMenu(menu.id)}
        />
      ) : null}
    </>
  );
}

/** What the icon bar and the assistant's column have beside the views that are open: the items of
 * fragments, at the foot every other view and the settings. */
function useRailItems(client: ClientStub, open: readonly string[]) {
  const t = useT();
  const wb = useModel(client, WORKBENCH);
  const menus = useMenus(client, wb.menus);
  const run = (item: MenuItem) =>
    void (
      runPageItem(item) ||
      runCommand(client, WORKBENCH, { command: item.command, args: argsOf(item) })
    );
  const buttonOf = (item: MenuItem): RailButton => ({
    id: item.command,
    title: item.title,
    icon: item.icon ?? "app-window",
    onClick: () => run(item),
  });
  const settings = (menus.bar as { items: MenuItem[] }[])
    .flatMap((m) => m.items)
    .find((item) => item.command === ShowSettings.id);
  // a view that is not open, as its menu entry names it
  const named = [
    ...(menus.bar as { items: MenuItem[] }[]).flatMap((m) => m.items),
    ...(menus.activity as MenuItem[]),
  ];
  const entryOf = (command: string): RailButton | undefined => {
    const item = named.find((i) => i.command === command && !Object.keys(argsOf(i)).length);
    const says = newViews.has(command) && t("views.new", "{view}, new", { view: item?.title });
    return item && { ...buttonOf(item), pressed: false, ...(says ? { says } : {}) };
  };
  return {
    entryOf,
    // one after another, so the tabs are in their order; the first once more: it is in front
    openAll: async (commands: readonly string[]) => {
      const [first] = commands;
      for (const command of first && commands.length > 1 ? [...commands, first] : commands)
        await runCommand(client, WORKBENCH, { command });
    },
    start: ((menus.start ?? []) as MenuItem[]).map(buttonOf),
    // a fragment's own button opens a view: one is enough while that is docked here
    more: (menus.activity as MenuItem[]).filter((item) => !open.includes(item.title)).map(buttonOf),
    foot: [
      {
        id: "views",
        title: t("views.all", "All Views"),
        icon: "blocks",
        onClick: () => viewList.open(),
      },
      ...(settings ? [{ ...buttonOf({ icon: "settings", ...settings }), id: "settings" }] : []),
    ] as RailButton[],
  };
}

/** Who uses the page: the name this browser signs in with, else its runtime's owner's. */
function usePerson(client: ClientStub) {
  const [name, setName] = useState(RUNTIME.split("/")[0] ?? "");
  useEffect(() => {
    let shown = true;
    needsNoLogin()
      .then((open) => (open ? undefined : person.name()))
      .then((n) => shown && n && setName(n))
      .catch(() => undefined);
    return () => {
      shown = false;
    };
  }, []);
  return {
    name,
    onClick: () =>
      void runCommand(client, WORKBENCH, { command: ShowSettings.id, args: { group: "you" } }),
  };
}

/** The menus as one button, with the workbench's dialogs and toasts; and the bell. */
function ColumnTools({ mirror, client }: { mirror: SurfaceMirror; client: ClientStub }) {
  return (
    <>
      {client.surface(WORKBENCH) ? <ViewsSurface mirror={mirror} surfaceId={WORKBENCH} /> : null}
      <Bell notices={pageNotices} />
    </>
  );
}

/** The views the application lists in the assistant's column. */
function ColumnLists({ mirror }: { mirror: SurfaceMirror }) {
  const ids = useSurfaceIds(mirror, pageSurfaces.inColumn);
  return ids.map((id) => (
    <div key={id} data-column-view={id}>
      <ViewsSurface mirror={mirror} surfaceId={id} />
    </div>
  ));
}

/** The person's applications (applications-menu.tsx), with the one the page shows. */
function PageApplications({ className }: { className?: string }) {
  const current = currentApplication();
  if (!current) return null;
  return (
    <ApplicationsMenu
      className={className}
      applications={{
        current,
        list: myApplications,
        elsewhere: applicationsElsewhere,
        openElsewhere,
        open: openApplication,
        create: newApplication,
        rename: renameApplication,
        remove: deleteApplication,
        leave: leaveApplication,
        restore: restoreApplication,
        deleteForGood,
        added: addedVisitor,
      }}
    />
  );
}

/** The assistant's column (column.tsx) beside the dock. */
function DockColumn({
  mirror,
  client,
  ...rows
}: Pick<ColumnProps, "start" | "views" | "foot"> & {
  mirror: SurfaceMirror;
  client: ClientStub;
}) {
  const t = useT();
  return (
    <NamesColumn
      label={t("views", "Views")}
      brand={
        <>
          <BrandMark brand={BRAND} />
          <PageApplications className="-ms-2 mt-0.5 max-w-full" />
        </>
      }
      tools={<ColumnTools mirror={mirror} client={client} />}
      person={usePerson(client)}
      open={useOpen(column)}
      toggle={column.toggle}
      {...rows}
    >
      <ColumnLists mirror={mirror} />
    </NamesColumn>
  );
}

/** The dock's icon bar (rail.tsx): its views at the sides, then the activity items of fragments,
 * at the foot every other view and the settings; in the assistant's page, its column. */
function DockRail({
  api,
  client,
  mirror,
  bring,
  openMenu,
  enter,
}: {
  api: DockviewApi;
  client: ClientStub;
  mirror: SurfaceMirror;
  bring(id: string): void;
  openMenu(id: string, at: Point): void;
  /** Enters a place of the application. */
  enter(id: string): void;
}) {
  const t = useT();
  const known = useRef("");
  const views = useSyncExternalStore(
    useCallback(
      (cb: () => void) => {
        const hear = () => {
          const now = JSON.stringify({
            sides: railViews(api, pageSides),
            centre: appPlaces.on ? centreViews(api, client) : [],
          });
          if (now === known.current) return;
          known.current = now;
          cb();
        };
        const offs = [api.onDidLayoutChange(hear), api.onDidActivePanelChange(hear)];
        const off = pageSides.subscribe(hear);
        // the command that opened a view comes with its data
        const named = client.onChange(() => void (appPlaces.on && hear()));
        hear();
        return () => {
          off();
          named();
          for (const one of offs) one.dispose();
        };
      },
      [api, client],
    ),
    () => known.current,
  );
  const { sides: shown, centre } = useMemo(
    () =>
      JSON.parse(views || '{"sides":[],"centre":[]}') as {
        sides: RailView[];
        centre: { id: string; shown: boolean }[];
      },
    [views],
  );
  const nameOf = (id: string) => titleOf(pageTabs.surfaceOf(id), t, client);
  const icon = (id: string) => iconOf(pageTabs.surfaceOf(id), client);
  // a view's name and icon come with its data
  useSyncExternalStore(
    useCallback((cb: () => void) => client.onChange(cb), [client]),
    () => [...shown, ...centre].map(({ id }) => `${nameOf(id)}:${icon(id)}`).join("\n"),
  );
  const buttons = shown.map(
    ({ id, side, shown: pressed }, i): RailButton => ({
      id,
      title: nameOf(id),
      icon: icon(id),
      pressed,
      apart: i > 0 && side !== shown[i - 1]?.side,
      onClick: () => {
        if (pressed) {
          outlineComes.folds(side);
          pageSides.fold(side);
        } else {
          bring(id);
          outlineComes.use(id);
        }
      },
      onMenu: (at) => openMenu(id, at),
    }),
  );
  const centred = centre.map(
    ({ id, shown }): RailButton => ({
      id,
      title: nameOf(id),
      icon: icon(id),
      pressed: shown,
      onClick: () => bring(id),
      onMenu: (at) => openMenu(id, at),
    }),
  );
  const { start, more, foot, entryOf, openAll } = useRailItems(
    client,
    buttons.map((b) => b.title),
  );
  const places = usePlaceButtons(enter);
  const perspective = usePerspectiveButton();
  const { locale } = useContext(PageTexts);
  useArrivals(entryOf, enter);
  if (appPlaces.on) {
    const views = placeButtons(
      [...buttons, ...centred].map((b) => ({
        by: openedBy(client, b.id),
        button: { ...b, apart: false },
      })),
      entryOf,
      openAll,
      locale,
      recent,
    );
    if (pageFrame() === "assistant")
      return (
        <DockColumn
          mirror={mirror}
          client={client}
          start={[...start, ...(perspective ? [perspective] : []), ...places]}
          views={views}
          foot={foot}
        />
      );
    return (
      <Rail
        label={t("views", "Views")}
        perspective={perspective}
        places={{ label: t("places", "Places"), buttons: places }}
        views={views}
        foot={foot}
      />
    );
  }
  if (pageFrame() === "assistant")
    return (
      <DockColumn
        mirror={mirror}
        client={client}
        start={start}
        views={[...buttons, ...more]}
        foot={foot}
      />
    );
  return (
    <Rail
      label={t("views", "Views")}
      views={[...buttons, ...more.map((b, i) => ({ ...b, apart: i === 0 && buttons.length > 0 }))]}
      foot={foot}
    />
  );
}

/** A view on a phone. */
function StackPanel({
  className,
  ...view
}: {
  className?: string | undefined;
  mirror: SurfaceMirror;
  panelId: string;
  surfaceId: string;
}) {
  const root = useRef<HTMLDivElement>(null);
  useKeptScroll(root, view.surfaceId);
  return (
    <div
      ref={root}
      className={cn("min-h-0 flex-1 overflow-auto", className)}
      data-panel={view.surfaceId}
      data-panel-id={view.panelId}
    >
      <PanelView {...view} />
    </div>
  );
}

/** Scrolls an element into its row. */
const whole = (element: Element | null) =>
  element?.scrollIntoView?.({ block: "nearest", inline: "nearest" });

/** Phones: a file at a time, a new one in front; the views of the sides in drawers. While no file
 * is open the page shows them itself, the home view first. */
function Stack({
  mirror,
  client,
  dir,
}: {
  mirror: SurfaceMirror;
  client: ClientStub;
  dir: TextDirection;
}) {
  const t = useT();
  const surfaces = useSurfaceIds(mirror);
  const open = usePanels(surfaces);
  const withModel = useWithModel(client, surfaces);
  const appPlace = useAppPlaces(client, open, withModel, "phone");
  const placeRow = usePlaceButtons(appPlace.enter);
  const ids = shownHere(open, client);
  const wb = useModel(client, WORKBENCH);
  const menus = useMenus(client, wb.menus);
  // a view's wishes come with its data model
  const views = asViews(ids, client);
  const places = new Map(
    views.map((view) => {
      const at = phonePlace(view, views);
      // a place has one drawer for its views
      return [view.id, appPlaces.on && at === "end" ? "start" : at] as const;
    }),
  );
  // a view's place is known with its data, which may come after it
  const isReady = (id: string) => withModel.includes(pageTabs.surfaceOf(id));
  const at = (place: "front" | Column) =>
    ids.filter((id) => isReady(id) && places.get(id) === place);
  const files = at("front");
  const wanted = useSyncExternalStore(pageTabs.subscribe, pageTabs.wanted);
  const home = pageSurfaces.home() ?? "";
  const [file, setFile] = useState("");
  /** The view last shown at each side, and the side whose drawer is open. */
  const [last, setLast] = useState<Partial<Record<Column, string>>>({});
  const [drawer, setDrawer] = useState<Column>();
  /** Without a file: the view shown in its place. */
  const [alone, setAlone] = useState(home);
  // what the person writes in stays in front of a view that opens by itself
  const writes = writtenIn() ?? "";
  const active = files.length
    ? files.includes(file)
      ? file
      : files.includes(writes)
        ? writes
        : (files.at(-1) ?? "")
    : ids.includes(alone)
      ? alone
      : ids.includes(home)
        ? home
        : (ids[0] ?? home);
  /** The view to show once its data is here; `quiet`: without opening a drawer. */
  const [awaited, setAwaited] = useState<{ id: string; quiet: boolean }>();
  const show = (id: string, quiet = false) => {
    if (!ids.includes(id)) {
      // in another place, or not here yet: its data tells
      if (!appPlaces.on) return;
      setAwaited({ id, quiet });
      const [place] = appPlaces.of(id, openedBy(client, id));
      if (!open.includes(id) || !isReady(id)) return;
      if (place) appPlaces.enter(place);
      else appPlaces.take(id);
      return;
    }
    setAwaited(isReady(id) ? undefined : { id, quiet });
    if (!isReady(id)) return;
    const place = places.get(id);
    if (!place || place === "front") {
      setFile(id);
      setDrawer(undefined);
      return;
    }
    setAlone(id);
    setLast({ ...last, [place]: id });
    if (files.length && !quiet) setDrawer(place);
  };
  const latest = useRef(show);
  latest.current = show;
  useFocus(
    client,
    (id) => latest.current(id),
    () => setDrawer(undefined),
  );
  useReveal((id) => latest.current(id));
  useEffect(followWriting, []);
  const awaitedIsHere = !!awaited && isReady(awaited.id) && open.includes(awaited.id);
  useEffect(() => {
    if (awaited && awaitedIsHere) latest.current(awaited.id, awaited.quiet);
  }, [awaited, awaitedIsHere, appPlace.version]);
  const [seen, setSeen] = useState<string[]>([]);
  useEffect(() => {
    if (!wanted || !ids.includes(wanted)) return;
    latest.current(wanted);
    // in front already: nothing changes that would tell
    if (wanted === active) pageTabs.inFront(wanted);
  }, [wanted, ids, active]);
  const surfaceId = useSyncExternalStore(pageTabs.subscribe, () => pageTabs.surfaceOf(active));
  // the view on screen, told to the runtime (File Properties shows its file); the phone's layout
  // is the view in front, kept and restored as the dock's are (N7)
  const restored = useRef(false);
  const cameWith = useRef(appPlace.version);
  useEffect(() => {
    front.set(client, surfaceId);
    // a phone has one place for every view: only one with an outline is followed
    if (active) inFront(active, false);
    if (restored.current) layouts.save(RUNTIME, "phone", { active }, dir);
    // a link in a drawer led the file's tab elsewhere; what left with its place didn't
    if (cameWith.current === appPlace.version) setDrawer(undefined);
    cameWith.current = appPlace.version;
  }, [active, surfaceId, client, dir, appPlace.version]);
  // one decision per change of the surfaces: the first ones bring back the saved tab
  useEffect(() => {
    if (ids.join("\n") === seen.join("\n")) return;
    const first = !restored.current && ids.length > 0;
    const saved = first
      ? (layouts.load(RUNTIME, "phone", dir) as { active?: string } | undefined)?.active
      : undefined;
    const next = stackFront({
      ids,
      seen,
      active,
      home,
      saved,
      layout: pageSurfaces.laidOut(),
      behind: isOutline,
    });
    // the views there at the start open no drawer; of those that come with a place, the one asked for
    // is shown, not the last
    const asked = !!awaited && ids.includes(awaited.id);
    if (active && writtenIn()) setFile(active);
    else if (next !== active && !asked) latest.current(next, first);
    if (first) restored.current = true;
    setSeen(ids);
  }, [ids, seen, active, home, awaited]);

  const assistant = pageFrame() === "assistant";
  const nameOf = (id: string) => titleOf(pageTabs.surfaceOf(id), t, client);
  // a view's own data may name it anew (a pane, its folder)
  useSyncExternalStore(
    useCallback((cb: () => void) => client.onChange(cb), [client]),
    () => ids.map(nameOf).join("\n"),
  );
  // the pane the file was opened from, while it is there
  const opener = ids.find((id) => id === openerOf(active));
  const shown = drawer && at(drawer);
  const inDrawer = drawer && shown?.find((id) => id === last[drawer]);
  const drawn = inDrawer ?? shown?.[0];
  // the view it was opened for went, answered or closed: back to the file, not to the next view. One
  // left in another place is open still
  const went = !!drawer && !!last[drawer] && !open.includes(last[drawer]);
  useEffect(() => {
    if (went) setDrawer(undefined);
  }, [went]);
  // the view in an open drawer is the one in front: its tools are shown, then the file's again
  const over = drawer ? drawn : undefined;
  // what tells of the file leaves it in sight, with its tools
  const sheet =
    !!over && (over.startsWith(OUTLINE_VIEW_PREFIX) || over.startsWith(PROPERTIES_VIEW_PREFIX));
  const worked = sheet ? active : (over ?? active);
  useEffect(() => {
    const at = over ?? active;
    if (at) pageTools.inFront(at, false);
    // what Close Tab closes, and what the runtime takes for the view worked in
    front.set(client, pageTabs.surfaceOf(at));
  }, [over, active, client]);
  const sideAction = (side: Column): PhoneAction[] => {
    const there = at(side);
    const id = there.find((v) => v === last[side]) ?? there[0];
    if (!id) return [];
    const isHome = there.includes(home);
    return [
      {
        id: side,
        label: isHome ? nameOf(home) : sideLabel(side, dir, t),
        icon: isHome ? iconOf(home, client) : sideIcon(side, dir),
        ...(isHome ? {} : { short: t("side.more", "More") }),
        pressed: files.length ? drawer === side : active === id,
        run: () => (drawer === side ? setDrawer(undefined) : show(id)),
      },
    ];
  };
  // the place's views that are not open yet
  const { entryOf, openAll } = useRailItems(client, []);
  const { locale } = useContext(PageTexts);
  useArrivals(entryOf, appPlace.enter);
  const perspective = usePerspectiveButton();
  const here = at("start");
  const others = placeButtons(
    here.map((id) => ({
      by: openedBy(client, id),
      button: { id, title: "", icon: "", pressed: true, onClick() {} },
    })),
    entryOf,
    openAll,
    locale,
  )
    .filter((b) => !b.pressed)
    .map((b): PhoneAction => ({ id: b.id, label: b.title, icon: b.icon, run: b.onClick }));
  const placeActions = placeRow.map(
    ({ id, title, icon, pressed = false, fresh = false, onClick }): PhoneAction => ({
      id,
      label: title,
      icon,
      pressed,
      fresh,
      run() {
        const [first] = at("start");
        if (!pressed || !first) onClick();
        else if (drawer) setDrawer(undefined);
        else show(last.start && at("start").includes(last.start) ? last.start : first);
      },
    }),
  );
  const closing = (id: string) => t("tab.closeNamed", "Close {title}", { title: nameOf(id) });
  /** Closes a file's tab here, another view for everyone, as on a wider page. */
  const leave = (id: string) => {
    if (pageTabs.get(id)) pageTabs.close(id);
    else void client.run(id, { name: "close" });
  };
  // without a file the views of the side shown are in the row, as files are
  const place = places.get(active);
  const alike = !files.length && place && place !== "front" ? at(place) : [];
  // in the assistant's page the other chats are in the column's list
  const tabs = files.filter(
    (id) => id === active || !assistant || !pageSurfaces.info(pageTabs.surfaceOf(id))?.listed,
  );
  const row = alike.length + others.length > 1 ? alike : tabs;
  const act = (item: MenuItem) => ({
    id: `${item.command}:${item.title}`,
    label: item.title,
    icon: item.icon ?? "app-window",
    run: () =>
      void (
        runPageItem(item) ||
        runCommand(client, WORKBENCH, { command: item.command, args: argsOf(item) })
      ),
  });
  // those with an icon: the bar has no room for words
  const status = (menus.status as MenuItem[])
    .filter((item) => item.icon && (!item.when?.length || item.when.includes(surfaceId)))
    .sort((a, b) => Number(a.align === "end") - Number(b.align === "end"));
  const inMenus = new Set(
    (menus.bar as { items: MenuItem[] }[]).flatMap((m) => m.items.map((item) => item.command)),
  );
  return (
    <>
      <main className="relative flex min-h-0 flex-1 flex-col">
        {row.length ? (
          <nav
            className="sw-bar flex shrink-0 gap-1 overflow-x-auto border-b px-1 py-0.5 [scrollbar-width:none]"
            aria-label={t("views", "Views")}
          >
            {files.length ? (
              <TabHistory id={active} leave={opener ? () => show(opener) : undefined} />
            ) : null}
            {row.map((id) => {
              const short = pageSurfaces.info(pageTabs.surfaceOf(id))?.shortTitle;
              return (
                <span
                  key={id}
                  // whole in the row, however many there are
                  ref={id === active ? whole : undefined}
                  className={cn(
                    "flex shrink-0 items-center rounded-control",
                    id === active && "bg-background shadow-xs",
                  )}
                >
                  <Button
                    size="sm"
                    variant="ghost"
                    className="max-w-56"
                    aria-current={id === active || undefined}
                    onClick={() => show(id)}
                  >
                    <span className="truncate" dir="auto">
                      {short ? t(...short) : nameOf(id)}
                    </span>
                  </Button>
                  {id === active && id !== home ? (
                    <Button
                      size="icon-xs"
                      variant="ghost"
                      className="text-muted-foreground"
                      aria-label={closing(id)}
                      onClick={() => leave(id)}
                    >
                      <Icon name="x" plain />
                    </Button>
                  ) : null}
                </span>
              );
            })}
            {files.length
              ? null
              : others.map(({ id, label, run }) => (
                  <Button key={id} size="sm" variant="ghost" className="shrink-0" onClick={run}>
                    {label}
                  </Button>
                ))}
          </nav>
        ) : null}
        <StackPanel
          key={active}
          className={isEditor(surfaceId) ? "p-2" : "p-3"}
          mirror={mirror}
          panelId={active}
          surfaceId={surfaceId}
        />
        {drawer && drawn ? (
          <Drawer
            side={drawer}
            sheet={sheet}
            title={nameOf(drawn)}
            leave={drawn === home ? undefined : { label: closing(drawn), run: () => leave(drawn) }}
            closeLabel={t("tab.closeView", "Close")}
            onClose={() => setDrawer(undefined)}
            views={[
              ...(shown ?? []).map((id) => ({
                id,
                label: nameOf(id),
                icon: iconOf(id, client),
                pressed: id === drawn,
                run: () => show(id),
              })),
              ...others,
            ]}
          >
            <StackPanel
              key={drawn}
              className="p-3"
              mirror={mirror}
              panelId={drawn}
              surfaceId={drawn}
            />
          </Drawer>
        ) : null}
      </main>
      <HandStrip foot panelId={worked} />
      <Toolbox
        fixed
        panelId={worked}
        className="flex-nowrap overflow-x-auto border-t border-b-0 [scrollbar-width:none]"
      />
      {assistant ? (
        <PhoneColumn
          mirror={mirror}
          client={client}
          views={ids
            .filter((id) => places.get(id) !== "front" && isReady(id))
            .map((id) => ({
              id,
              title: nameOf(id),
              icon: iconOf(id, client),
              onClick: () => show(id),
            }))}
        />
      ) : null}
      {assistant ? null : (
        <PhoneBar
          label={t("actions", "Actions")}
          places={
            appPlaces.on ? { label: t("places", "Places"), actions: placeActions } : undefined
          }
          perspective={
            perspective && {
              id: perspective.id,
              label: perspective.says ?? perspective.title,
              short: perspective.title,
              icon: perspective.icon,
              run: perspective.onClick,
            }
          }
          actions={
            // the commands are in the menus: the places need the room
            appPlaces.on
              ? status.filter((item) => !inMenus.has(item.command)).map(act)
              : [
                  ...sideAction("start"),
                  ...(menus.activity as MenuItem[]).map(act),
                  ...status.map(act),
                  {
                    id: "commands",
                    label: t("commands", "Commands"),
                    icon: "command",
                    run: () => commandList.open(),
                  },
                  ...sideAction("end"),
                ]
          }
        />
      )}
    </>
  );
}

/** The assistant's column on a phone: a drawer over the page, closed by what is chosen in it. */
function PhoneColumn({
  mirror,
  client,
  views,
}: {
  mirror: SurfaceMirror;
  client: ClientStub;
  views: readonly RailButton[];
}) {
  const t = useT();
  const items = useRailItems(
    client,
    views.map((v) => v.title),
  );
  const who = usePerson(client);
  const close = () => columnDrawer.set(false);
  // a chat chosen in the list comes to the front
  const active = useFront();
  // biome-ignore lint/correctness/useExhaustiveDependencies: as the view in front changes
  useEffect(close, [active]);
  if (!useOpen(columnDrawer)) return null;
  const closing = (buttons: readonly RailButton[]) =>
    buttons.map((b) => ({
      ...b,
      onClick: () => {
        close();
        b.onClick();
      },
    }));
  return (
    <Drawer
      side="start"
      title={BRAND.title}
      views={[]}
      closeLabel={t("tab.closeView", "Close")}
      onClose={close}
      className="sw-bar"
    >
      <nav
        aria-label={t("views", "Views")}
        data-column="drawer"
        className="flex min-h-0 flex-1 flex-col gap-2 p-2 pb-[env(safe-area-inset-bottom)]"
      >
        <ColumnRows
          start={closing(items.start)}
          views={closing([...views, ...items.more])}
          foot={closing(items.foot)}
          person={{
            ...who,
            onClick: () => {
              close();
              who.onClick();
            },
          }}
        >
          <ColumnLists mirror={mirror} />
        </ColumnRows>
      </nav>
    </Drawer>
  );
}

/** The workbench's status bar: the items fragments put there, run as a menu item is. */
function Status({ client }: { client: ClientStub }) {
  const wb = useModel(client, WORKBENCH);
  const active = useFront();
  const items = useMenus(client, wb.menus).status as MenuItem[];
  const run = (item: MenuItem) =>
    runPageItem(item) ||
    runCommand(client, WORKBENCH, { command: item.command, args: argsOf(item) });
  return <StatusBar items={items} active={active} run={run} />;
}

/** The name of a side's button, in the page's direction. */
const sideLabel = (side: Side, dir: TextDirection, t: ReturnType<typeof useT>) =>
  side === "below"
    ? t("side.below", "Below")
    : (side === "start") === (dir === "ltr")
      ? t("side.left", "Left Side")
      : t("side.right", "Right Side");
const sideIcon = (side: Side, dir: TextDirection) =>
  side === "below"
    ? "panel-bottom"
    : (side === "start") === (dir === "ltr")
      ? "panel-left"
      : "panel-right";
const useSide = (side: Side) =>
  useSyncExternalStore(pageSides.subscribe, () => pageSides.stateOf(side));

/** The person folds a side, or shows it again. */
function toggleSide(side: Side) {
  if (!pageSides.isFolded(side)) outlineComes.folds(side);
  pageSides.toggle(side);
  if (!pageSides.isFolded(side)) outlineComes.unfolds(side);
}

/** Folds a side of the page away, and back; nothing where there is no such side. */
function SideButton({ side, className }: { side: Side; className?: string }) {
  const t = useT();
  const dir = textDirection(useContext(PageTexts).locale);
  const state = useSide(side);
  if (!state) return null;
  const label = sideLabel(side, dir, t);
  return (
    <Button
      variant="ghost"
      size="icon"
      className={cn("size-7 text-muted-foreground", className)}
      aria-label={label}
      aria-pressed={state === "open"}
      title={label}
      onClick={() => toggleSide(side)}
    >
      <Icon name={sideIcon(side, dir)} className="size-4" />
    </Button>
  );
}

/** Opens the assistant's column on a phone. */
function DrawerButton() {
  const label = useT()("column.open", "Open the Column");
  return (
    <Button
      variant="ghost"
      size="icon"
      className="-ms-1.5 text-muted-foreground"
      aria-label={label}
      aria-expanded={useOpen(columnDrawer)}
      onClick={() => columnDrawer.set(true)}
    >
      <Icon name="panel-left" plain className="rtl:-scale-x-100" />
    </Button>
  );
}

function Header({ children }: { children: React.ReactNode }) {
  return (
    <header className="sw-bar flex flex-wrap items-center gap-2 border-b px-3 py-1.5 max-md:flex-nowrap max-md:py-0">
      {pageFrame() === "assistant" ? <DrawerButton /> : null}
      <SideButton side="start" className="-ms-1.5" />
      <BrandMark brand={BRAND} />
      <PageApplications className="-ms-2" />
      {children}
      <HostBadges host={HOST} runtime={RUNTIME} brand={BRAND} link={useLink()} />
      <Bell notices={pageNotices} className="max-md:ms-auto" />
      <SideButton side="end" className="-me-1.5" />
    </header>
  );
}

/** Browsers keep Ctrl+W for their own tabs. */
const CLOSE_KEY = "Alt+W";

/** What only a page can do, as menu items: the client halves' (the explorer mounts the storages
 * this browser holds; a folder the person picks is a user gesture) and the page's own (lock the
 * vault). */
function usePageItems(): Record<string, Placed[]> {
  const t = useT();
  const given = pageItems.all();
  const entries = (menu: string): Placed[] =>
    (given[menu] ?? []).map((item) => ({
      label: t(...item.label),
      ...(item.icon ? { icon: item.icon } : {}),
      ...(item.key ? { hint: item.key } : {}),
      group: item.group,
      order: item.order,
      onSelect: () => void item.run(),
    }));
  const menus = Object.fromEntries(Object.keys(given).map((menu) => [menu, entries(menu)]));
  const tab = useSyncExternalStore(pageTabs.subscribe, pageTabs.last);
  const way = (to: "back" | "forward", label: string, key: string, order: number): Placed[] =>
    tab?.[to].length
      ? [
          {
            label,
            icon: to === "back" ? "arrow-left" : "arrow-right",
            hint: key,
            group: "history",
            order,
            onSelect: () => goIn(tab.id, to),
          },
        ]
      : [];
  // the view in front when that is no file (a panel, a window, a phone's drawer): it closes, not the
  // file behind it. The home view stays: files are opened from it.
  const inFrontNow = useFront();
  const beside =
    inFrontNow && !isEditor(inFrontNow) && inFrontNow !== pageSurfaces.home() && pageClient
      ? {
          title: titleOf(inFrontNow, t, pageClient),
          close: () => void pageClient?.run(inFrontNow, { name: "close" }),
        }
      : undefined;
  const { locale } = useContext(PageTexts);
  const dir = textDirection(locale);
  const states = { start: useSide("start"), end: useSide("end"), below: useSide("below") };
  const sides = SIDES.flatMap((side, i): Placed[] =>
    states[side]
      ? [
          {
            label: sideLabel(side, dir, t),
            icon: sideIcon(side, dir),
            group: "appearance",
            order: 10 + i,
            onSelect: () => toggleSide(side),
          },
        ]
      : [],
  );
  const open = useOpen(column);
  const narrow = useNarrow();
  const names: Placed[] =
    pageFrame() === "assistant" && !narrow
      ? [
          {
            label: open
              ? t("column.fold", "Fold the Column")
              : t("column.unfold", "Unfold the Column"),
            icon: "panel-left",
            group: "appearance",
            order: 9,
            onSelect: column.toggle,
          },
        ]
      : [];
  useSyncExternalStore(appPlaces.subscribe, appPlaces.version);
  const arrangement: Placed[] = [
    ...(appPlaces.perspectives().length
      ? [
          {
            label: t("perspectives.choose", "Choose a Perspective…"),
            icon: "layout-grid",
            group: PERSPECTIVE_GROUP,
            order: 100,
            onSelect: () => perspectiveList.open(),
          },
        ]
      : []),
    ...(pageClient ? ownEntries(pageClient, { t, locale }) : []),
    ...(narrow
      ? []
      : [
          {
            label: t("layout.reset", "Reset Layout"),
            icon: "rotate-ccw",
            // beside what changes the places, where there are some
            ...(appPlaces.current()
              ? { group: PERSPECTIVE_GROUP, order: 105 }
              : { group: "appearance", order: 20 }),
            words: t(
              "layout.reset.words",
              "put back, perspective, places, views, arrange, default, restore",
            ).split(/,\s*/),
            onSelect: () => resetLayout.run(),
          },
        ]),
  ];
  return {
    ...menus,
    view: [
      ...(menus.view ?? []),
      ...arrangement,
      ...names,
      ...sides,
      ...(narrow
        ? []
        : [
            {
              label: t("areas.next", "Next Area"),
              hint: "F6",
              group: "history",
              order: 3,
              onSelect: () => goToArea(1),
            },
            {
              label: t("areas.previous", "Previous Area"),
              hint: "Shift+F6",
              group: "history",
              order: 4,
              onSelect: () => goToArea(-1),
            },
          ]),
      ...way("back", t("tab.back", "Back"), BACK_KEY, 1),
      ...way("forward", t("tab.forward", "Forward"), FORWARD_KEY, 2),
    ],
    file: [
      ...(menus.file ?? []),
      ...(tab || beside
        ? [
            {
              label: beside
                ? t("tab.closeNamed", "Close {title}", { title: beside.title })
                : t("tab.close", "Close Tab"),
              icon: "x",
              hint: CLOSE_KEY,
              group: "close",
              onSelect: () => (beside ? beside.close() : tab && pageTabs.close(tab.id)),
            },
          ]
        : []),
      {
        label: t("menu.lockVault", "Lock Vault"),
        icon: "lock",
        group: "open.storage",
        order: 3,
        onSelect: () => pageVault.lock(),
      },
    ],
  };
}

/** The user's preferences: the texts and the language for everything under it (from the workbench
 * object), their theme, style and accent (from their own view), and `lang` and `dir` on the document. */
function Preferences({ client, children }: { client: ClientStub; children: React.ReactNode }) {
  const wb = useModel(client, WORKBENCH);
  const locale = String(wb.locale ?? "en");
  const texts = wb.texts as Record<string, string> | undefined;
  const value = useMemo(() => ({ locale, texts: texts ?? {} }), [locale, texts]);
  const { theme, style, accent } = useLook(client).look;
  nameDialogClose(texts?.["page.tab.closeView"] ?? "Close");
  // not before the settings are here: until then the page is drawn as this browser kept it
  useEffect(() => {
    if (theme !== undefined) applyAppearance({ theme, style, accent });
  }, [theme, style, accent]);
  useEffect(() => {
    // in the person's language and colours, so once both are known
    if (!texts || theme === undefined) return;
    const say = (key: string, english: string) => texts[`page.${key}`] ?? english;
    keepOpening({
      opening: say("opening.now", "Opening…"),
      slow: say("opening.slow", "Still opening. The first time takes longer."),
      failed: say(
        "opening.failed",
        "The application could not be loaded. Check the connection, then load this page again.",
      ),
    });
    // biome-ignore lint/correctness/useExhaustiveDependencies: the look's parts change the colours
  }, [texts, theme, style, accent]);
  return (
    <PageDirection locale={locale}>
      <PageTexts.Provider value={value}>{children}</PageTexts.Provider>
    </PageDirection>
  );
}

type AppProps = {
  client: ClientStub;
  registry: ReturnType<typeof pageRegistry>["registry"];
};

function App(props: AppProps) {
  return (
    <Preferences client={props.client}>
      <Shell {...props} />
    </Preferences>
  );
}

function Shell(props: AppProps) {
  return useLink() === "ended" ? <AccessEnded /> : <Workspace {...props} />;
}

function Workspace({ client, registry }: AppProps) {
  const mirror = useSurfaceMirror(client, { registry });
  const narrow = useNarrow();
  const mode = deviceMode({ narrow, coarse: useCoarse() });
  const dir = textDirection(useContext(PageTexts).locale);
  // For checks from outside (scripts/run.ts): what web_core refused is `pm.mirror.errors`.
  useEffect(
    () => void Object.assign((window as unknown as { pm: object }).pm, { mirror }),
    [mirror],
  );
  // the assistant's column has what the header has, but on a phone
  const bars = narrow || pageFrame() === "workbench";
  const items = usePageItems();
  const ids = useSurfaceIds(mirror);
  const panels = usePanels(ids);
  useEffect(() => {
    pageOutlines.keep(panels);
    pageTools.keep(panels);
    pageSelections.keep(panels);
    pageProperties.keep(panels);
  }, [panels]);
  useTabsOf(client);
  // The home panel (the explorer), closed by the person, comes back with its view: a fresh layout.
  const [dockKey, setDockKey] = useState(0);
  useEffect(() => {
    resetLayout.run = () => {
      // drawn anew: nothing of how it stood is kept as the dock goes
      flushSync(() => setDockKey(-1));
      layouts.forget(RUNTIME, mode, dir);
      pagePalettes.reset();
      resetViews(client);
      appPlaces.reset();
      setDockKey(Date.now());
      const [first] = appPlaces.commands();
      if (first) void runCommand(client, WORKBENCH, { command: first });
    };
  });
  const homeOpen = useRef(true);
  useEffect(() => {
    const home = pageSurfaces.home();
    if (!home) return;
    const open = ids.includes(home);
    if (open && !homeOpen.current) setDockKey((k) => k + 1);
    homeOpen.current = open;
  }, [ids]);
  return (
    <MirrorCtx.Provider value={mirror}>
      <PageItems.Provider value={items}>
        {/* fixed and clipped: the dock rounds its size to whole pixels, so at a fractional scale it
            is a fraction larger than the window. In the document's flow that gave the page a
            scrollbar, which resized the dock, which took the scrollbar away, without end. */}
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys of the fields in it */}
        <div
          className="sw-page fixed inset-0 flex flex-col overflow-hidden"
          onKeyDown={pressOnEnter}
        >
          {bars ? (
            <Header>
              {mirror && client.surface(WORKBENCH) ? (
                <ViewsSurface mirror={mirror} surfaceId={WORKBENCH} />
              ) : null}
            </Header>
          ) : null}
          <LinkToast state={useLink()} onRetry={pageLink.retry} />
          {mirror && client.surface(SETTINGS) ? (
            <ViewsSurface mirror={mirror} surfaceId={SETTINGS} />
          ) : null}
          {mirror ? <MemberDialogs mirror={mirror} /> : null}
          {mirror ? (
            narrow ? (
              <Stack key={dir} mirror={mirror} client={client} dir={dir} />
            ) : (
              <main className="flex min-h-0 flex-1">
                {dockKey < 0 ? null : (
                  <Dock
                    key={`${dockKey}:${mode}:${dir}`}
                    mirror={mirror}
                    client={client}
                    mode={mode}
                    dir={dir}
                  />
                )}
              </main>
            )
          ) : null}
          {narrow || !bars ? null : <Status client={client} />}
          <VaultDialog />
        </div>
      </PageItems.Provider>
    </MirrorCtx.Provider>
  );
}

/** Somebody whom this server does not know works in this browser: the page goes on there, unless its
 * address asks for the server, or for an application that is not in this browser. */
function goesOnHere(): boolean {
  const all = applicationsHere();
  const id = applicationIn(location.hash);
  if (new URLSearchParams(location.search).has("host") || !all.length) return false;
  if (id && !all.some((a) => a.id === id)) return false;
  location.replace(addressAt("browser", id));
  return true;
}

/** Waits until somebody is signed in: at once on a development host, or with this browser's key;
 * otherwise the sign-in screen is drawn until an invite is taken. Who it is, where people sign in. */
async function signedIn(): Promise<SignedIn | undefined> {
  if (await needsNoLogin()) return undefined;
  // an invite leaves the address at once: it is not kept in the history, nor copied with it
  const invited = inviteIn(location.hash);
  const opened = deviceLinkIn(location.hash);
  if (invited || opened) history.replaceState(null, "", `${location.pathname}${location.search}`);
  const {
    signed: already,
    linking,
    pending,
    current,
    refused,
    why,
  } = await entryOf(person, invited, opened);
  if (already) {
    signedInAs(already);
    return already;
  }
  const isNew = !invited && !linking && (await isNewHost());
  const isOpen = !linking && (await isOpenHost());
  const toBrowser = () => location.assign(addressAt("browser"));
  if (!invited && !linking && !refused && !isNew && goesOnHere()) return new Promise(() => {});
  const startHere = !current && (await canStartHere()) ? toBrowser : undefined;
  hideOpening(true);
  const box = document.createElement("div");
  document.body.append(box);
  const root = createRoot(box);
  // what the link gives, and whether it still does: an invite that ended says so at once
  let invitation: Invitation | undefined;
  let ended: string | undefined;
  if (invited)
    await person.invited(invited.invite).then(
      (found) => {
        invitation = found;
      },
      (e) => {
        ended = String((e as Error)?.message ?? e);
      },
    );
  const signed = await new Promise<SignedIn>((onSignedIn) =>
    root.render(
      <InBrowserLanguage>
        {linking ? (
          <NewDevice
            given={linking}
            resumed={pending}
            current={current}
            who={person}
            onSignedIn={onSignedIn}
          />
        ) : (
          <SignIn
            invited={ended ? undefined : invited}
            invitation={invitation}
            ended={ended ?? why}
            setUp={isNew ? (name) => person.setUp(name) : undefined}
            start={isOpen && !current ? () => person.start() : undefined}
            startHere={startHere}
            current={current}
            refused={refused}
            enroll={(invite) => person.enroll(invite)}
            decline={(invite) => person.decline(invite)}
            passkey={person.hasPasskeys() ? () => person.openWithPasskey() : undefined}
            addPasskey={person.hasPasskeys() ? () => person.addPasskey() : undefined}
            onSignedIn={onSignedIn}
          />
        )}
      </InBrowserLanguage>,
    ),
  );
  root.unmount();
  box.remove();
  hideOpening(false);
  signedInAs(signed);
  return signed;
}

/** This page's tabs: those kept for it, their editors opened again; the first time, the files its
 * layout opened (`first`) and those open that no page shows (an agent's, a command's). */
async function startTabs(
  client: ClientStub,
  close: (surfaceId: string) => Promise<unknown>,
  first: readonly string[],
) {
  const runs = (command: string, args: object) => rt("run", command, args);
  pageTabs.connect({ page: PAGE, client, close, run: runs });
  const kept = keptTabs.load(RUNTIME);
  if (kept) pageTabs.restore(kept);
  const free = await pageTabs.tell();
  passOver(pageTabs.asked());
  // a file whose storage is not ready comes later; its tab is there
  if (kept) return await soon(pageTabs.reopen());
  for (const id of new Set([...first, ...free])) pageTabs.show(id);
}

/** How long a page that starts waits for what was kept of its views. */
const STATES = 2000;

/** Reads what the member's pages kept of their views, before any is drawn, and tells the runtime
 * what this one keeps from now on. */
async function startStates(client: ClientStub) {
  viewStates.connect({
    page: PAGE,
    client,
    keep: (view, state) => rt("run", KeepViewState.id, { view, state, page: PAGE }),
  });
  addEventListener("pagehide", () => viewStates.tellAll());
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") viewStates.tellAll();
  });
  try {
    const answer = (await soon(rt("run", OpenViewStates.id, {}))) as
      | { opened: string[] }
      | undefined;
    if (!answer) return;
    const { opened } = answer;
    // with what it holds: an object arrives before its values
    const here = () => opened.every((id) => client.surface(id) && client.model(id)?.state);
    if (here()) return;
    await new Promise<void>((resolve) => {
      const end = () => {
        clearTimeout(timer);
        off();
        resolve();
      };
      const timer = setTimeout(end, STATES);
      const off = client.onChange(() => here() && end());
    });
  } catch (e) {
    // the views start afresh
    console.warn("What was kept of the views was not read", e);
  }
}

async function boot(onCreate: PageOptions["onCreate"], afterStart: PageOptions["afterStart"]) {
  const start = (): PageStart => ({
    rt,
    run,
    hasOpfs: !!pageStorages.opfs,
    application: APPLICATION,
  });
  type Described = DescribedPlaces & {
    branding?: Partial<Branding>;
    frame?: Frame;
    layout?: LayoutView[];
    fragments?: string[];
    /** What the host's list of applications calls it. */
    listed?: ApplicationName;
  };
  // a new version of the page starts now, before there is any work
  if (await offline.renewed()) return new Promise<void>(() => {});
  await nameThisBrowser(moving.isForDevelopment);
  const signed = await signedIn();
  visitorAdded(signed?.added);
  const gone = async () => !!(await (moving.here ? moving.state() : moving.away()));
  const chosen = await chooseApplication(gone, !!signed?.runtime);
  if (moving.here) {
    // before its moves are asked for: they go by its name
    if (!chosen) await nameOwnRuntime(async () => !!(await moving.state()));
    // the application may have left this tab: never made anew here
    let went = await moving.state();
    const half = went?.state;
    if (half === "opening" || half === "taking")
      went = await moving.resume().catch(() => moving.state());
    // the server kept what was on its way here
    if (half === "taking" && !went) throw new Moved({ to: location.origin, state: "gone" });
    if (went && went.state !== "here") throw new Moved(went);
    void offline.keep();
  }
  if (!(await needsNoLogin())) onSignedOut(() => location.reload());
  const open = () =>
    openRuntime(
      () => rt("describe") as Promise<Described>,
      async () => {
        const away = await moving.away();
        if (away) throw new Taken(away); // a browser has it: never made anew here
        const [owner] = RUNTIME.split("/");
        await rt("create", { id: RUNTIME, owner, application: APPLICATION });
        await onCreate?.(start());
      },
    );
  const described = await open().catch(async (e) => {
    if (chosen || !(await openAnother().catch(() => false))) throw e;
    return open();
  });
  showInAddress(described.listed);
  // the application's brand: the header, the tab's title and favicon, its tokens and fonts
  BRAND = applyBrand(described.branding, BASE);
  startAppearance(described.branding ?? {}, BASE, RUNTIME);
  setFrame(described.frame, described.branding?.greeting);
  appPlaces.start(described, RUNTIME);
  const ways = (now: DescribedPlaces) => [
    ...new Set(
      [now, ...(now.perspectives ?? [])].flatMap(({ places = [] }) =>
        places.flatMap((place) => appPlaces.commands(place)),
      ),
    ),
  ];
  newViews.start(ways(described), described.fragments ?? [], RUNTIME);
  const startedWith = described.fragments?.join();
  // Attach (statewalker/statewalker-root#739): the snapshot names the fragments' client halves.
  // Each defines its components before the first surface arrives, and gives the adapters it
  // provides on this page's own Workspace, built with the same tokens as the runtime's.
  const link: RuntimeLink = { run: (command, args) => rt("run", command, args), content };
  const page = pageRegistry({
    ...link,
    watch: (uri, changed) => {
      const { workspace } = attached;
      // made here, so that a lost connection tells of it too
      const own = workspace.resource(uri).uri.replace(/\/+$/, "");
      const under = uri.endsWith("/") ? `${own}/` : undefined;
      return workspace.onChange((other) => {
        if (other === own || (under && other.startsWith(under))) changed(other);
      });
    },
  });
  const snapshot = (await rt("attach")) as AttachSnapshot;
  const halves: ClientHalf[] = [];
  const starts: NonNullable<ClientModule["start"]>[] = [];
  // only the build's and the installed archives': a runtime whose code somebody else wrote names
  // no script of its own (connection/client-half.ts)
  const source: ClientHalfSource = {
    base: BASE,
    owner: ownsRuntime,
    read: (id, hash) => rt("clientHalf", id, hash) as Promise<string>,
  };
  // all at once: one after the other, each would wait for the network in its turn
  const loading = snapshot.clients.map((info) => ({ info, half: loadClientHalf(info, source) }));
  // one that fails is told of below, in its turn
  for (const { half } of loading) half.catch(() => undefined);
  for (const { info, half: coming } of loading) {
    const { id, hash, components } = info;
    const refuse = (refusal: Extract<LoadedHalf, { refused: string }>) => {
      if (refusal.error) console.error(`${id}: its client half did not load`, refusal.error);
      for (const name of components) page.component?.(name, refusedHalf(id, refusal));
    };
    const loaded = await coming;
    if ("refused" in loaded) {
      refuse(loaded);
      continue;
    }
    const { half, styles } = loaded;
    if (hash === undefined) {
      half.activate?.(page);
      halves.push({ id, contributes: half.contributes });
    } else
      try {
        halves.push(activateInstalled(id, half, page.installed(id), link, halves));
        if (styles !== undefined) addStyles(id, styles);
      } catch (error) {
        // an installed fragment's failure is its own: the page starts without it
        refuse({ refused: "failed", error });
        continue;
      }
    const begin = half.start;
    if (begin)
      starts.push(
        hash === undefined
          ? begin
          : async (context) => {
              try {
                await begin(context);
              } catch (error) {
                console.error(`${id}: its client half did not start`, error);
              }
            },
      );
  }
  // the storages this browser holds, served to the runtime wherever it runs: before the view hub
  // resumes the page's surfaces, so an Explorer restored there lists them instead of failing
  await servePageStorages(RUNTIME);
  const attached = attachWorkspace(snapshot, link, halves);
  // what the runtime reports (another tab's write, an agent's): this page's memos recompute
  const changes: string[] = [];
  attached.workspace.onChange((uri) => changes.push(uri));
  // Connected again: recompute everything, since events of the gap are lost.
  await pageLink.keep(async (closed, again) => {
    const port = await connect(RUNTIME, closed, "events");
    port.addEventListener("message", (e) => {
      const event = JSON.parse(String(e.data));
      if (isRuntimeEvent(event)) attached.apply(event);
    });
    port.start?.();
    if (again) attached.reset();
  });
  Object.assign((window as unknown as { pm: object }).pm, {
    workspace: attached.workspace,
    changes,
    content,
  });
  const client = new ClientStub(PAGE);
  onMayWrite(client, () => location.reload());
  pageClient = client;
  pageSurfaces.open = () => client.surfaceIds();
  // what is installed or removed changes the places
  let fragmentsNow: string | undefined;
  client.onChange((surfaceId) => {
    if (surfaceId !== WORKBENCH) return;
    const { fragments } = (client.model(WORKBENCH) ?? {}) as { fragments?: string[] };
    const now = fragments?.join();
    if (!now || now === fragmentsNow) return;
    const first = fragmentsNow === undefined && now === startedWith;
    fragmentsNow = now;
    if (first) return;
    void (rt("describe") as Promise<Described>)
      .then((described) => {
        appPlaces.update(described);
        newViews.update(ways(described), described.fragments ?? []);
      })
      .catch(() => undefined);
  });
  // a file's own Close button closes this page's tab of it
  const send = client.run.bind(client);
  const act: typeof send = (surfaceId, event) =>
    tellRefused(event.name, running(send(surfaceId, event)));
  const close = (surfaceId: string) => act(surfaceId, { name: "close" });
  client.run = (surfaceId, event) => {
    if (event.name !== "close" || !isEditor(surfaceId)) return act(surfaceId, event);
    const tab = pageTabs.last();
    if (tab?.surfaceId === surfaceId) pageTabs.close(tab.id);
    else pageTabs.gone(surfaceId);
    return Promise.resolve({ accepted: true, seq: 0 });
  };
  // Connected again, the page keeps the surfaces; the hello names them and the hub resumes them.
  await pageLink.keep(async (closed, again) => {
    client.connect(await connect(RUNTIME, closed));
    if (again)
      void pageTabs
        .reopen()
        .then(() => pageTabs.tell())
        .catch(() => undefined);
    if (again) viewStates.tellAll();
  });
  refuseStrayFiles();
  // closed or loaded again, it says so; one shown again from the browser's memory is back
  addEventListener("pagehide", () => pageTabs.leave());
  addEventListener("pageshow", (e) => {
    if (e.persisted) void pageTabs.tell().catch(() => undefined);
  });
  // the network is back: no need to wait for the next try
  addEventListener("online", pageLink.retry);
  // the application's initial layout (statewalker-platform#340): its views open, each in its dock
  // area, before the dock is drawn, so each lands where the layout puts it
  const first = appPlaces.commands(appPlaces.list()[0])[0];
  const laidOut = await openLayout(
    described.layout?.length ? described.layout : first ? [{ command: first }] : [],
    described.fragments ?? [],
    (command, args) => rt("run", command, args),
    (surfaceId, at) => {
      if (at === "column") pageSurfaces.list(surfaceId);
      pageSurfaces.place(surfaceId, at === "column" ? "side" : at);
    },
  );
  pageSurfaces.laidOut(laidOut);
  await startTabs(client, close, laidOut.filter(isEditor));
  await startStates(client);
  // what the client halves do once the page runs (a Guest's Invite opens its view, in front of
  // the layout's): before the dock is drawn, so a half holds the page's context (the sandbox's
  // `narrow`) before any of its views mounts
  for (const begin of starts)
    await soon(Promise.resolve(begin({ run: link.run, content, request, narrow })));
  createRoot(document.getElementById("root") as HTMLElement).render(
    <App client={client} registry={page.registry} />,
  );
  await run(ShowWorkbench, {});
  // what the application does once the page runs (apps/files' data carried over, for one)
  await afterStart?.(start());
}

// For the scenario run in a browser (scripts/run.ts browser): the same JSON API as every other
// host, and connections of this page's own kind, bridged: each frame received goes to
// `window.pmFrame(id, data)`, which the runner exposes; `send` posts one.
const bridged: Port[] = [];

/** What an application's page entry (web/main.tsx) gives: where its build is (`base`: the entry's
 * own URL, as `new URL(".", import.meta.url)`), its default runtime and application (the address's
 * `?runtime=` and `?app=` win), what it does with a runtime it has just created (seed files), and
 * the project whose files' tabs need not name it. */
export interface PageOptions {
  base: URL;
  runtime: string;
  application: string;
  /** Runs once when the page creates its runtime: an application's first data. */
  onCreate?(page: PageStart): Promise<void> | void;
  homeProject?: string;
  /** Runs once the page shows its runtime: an application's own start (it may carry data over). */
  afterStart?(page: PageStart): Promise<void> | void;
}

/** What `afterStart` is given: the page's runtime methods and commands, whether this browser
 * holds an OPFS storage, and the application the runtime runs. */
export interface PageStart {
  rt(method: string, ...args: unknown[]): Promise<unknown>;
  run: typeof run;
  hasOpfs: boolean;
  application: string;
}

/** Starts the page: connects to its app runtime (creating it, seeded, when it does not exist),
 * serves this browser's storages to it, and draws every surface its view hub sends. */
/** Why the page did not start, drawn in place of the workbench (it never drew: `boot` draws last). */
function Failure({ error }: { error: unknown }) {
  const t = useT();
  // the host's failure arrives as its stack: its first line, without the error's name
  const message = String((error as Error)?.message ?? error)
    .split("\n")[0]
    ?.replace(/^\w*Error: /, "");
  return (
    <div className="flex h-dvh items-start justify-center p-6">
      <Alert variant="destructive" className="max-w-xl">
        <Icon name="alert" />
        <AlertTitle>{t("failure.title", "The application did not start")}</AlertTitle>
        <AlertDescription>{message}</AlertDescription>
      </Alert>
    </div>
  );
}

/** In place of the workspace, for somebody who has no access to it (any more): why, and the way
 * on. */
function AccessEnded() {
  const t = useT();
  return (
    <div className="flex h-dvh items-start justify-center p-6">
      <Alert className="max-w-xl">
        <Icon name="lock" />
        <AlertTitle>{t("access.title", "You don't have access to this workspace")}</AlertTitle>
        <AlertDescription>
          {t(
            "access.text",
            "You left it, an owner ended your access, or it was deleted. To come back, ask an owner to add you again, then reload this page.",
          )}
          <span className="mt-2 flex flex-wrap gap-2">
            <Button size="sm" onClick={() => location.assign(location.pathname)}>
              {t("access.own", "Open My Own Workspace")}
            </Button>
            <Button size="sm" variant="outline" onClick={() => location.reload()}>
              {t("access.reload", "Reload")}
            </Button>
          </span>
        </AlertDescription>
      </Alert>
    </div>
  );
}

function showFailure(error: unknown) {
  const root = document.getElementById("root") as HTMLElement;
  if (isOpening(root))
    createRoot(root).render(
      <InBrowserLanguage>
        {error instanceof NoAccess ? (
          <AccessEnded />
        ) : error instanceof Moved ? (
          <MovedAway note={error.note} />
        ) : error instanceof Taken ? (
          <TakenAway away={error.away} />
        ) : (
          <Failure error={error} />
        )}
      </InBrowserLanguage>,
    );
}

export function startPage({
  base,
  runtime,
  application,
  onCreate,
  homeProject,
  afterStart,
}: PageOptions): void {
  configurePage({ base, runtime, application });
  HOME_PROJECT = homeProject;
  // Asset icons are files of the build.
  setAssetBase(base);
  Object.assign(window, {
    pm: {
      call,
      /** A command of the page's own application, whatever its runtime is called. */
      run: (command: string, args: object) => rt("run", command, args),
      async connect(name: string, kind?: "runtime" | "events" | "storage") {
        const p = await connect(name, undefined, kind);
        const id = bridged.push(p) - 1;
        p.addEventListener("message", (e) =>
          (window as unknown as { pmFrame(i: number, d: unknown): void }).pmFrame(id, e.data),
        );
        p.start?.();
        return id;
      },
      send: (id: number, data: string) => bridged[id]?.postMessage(data),
      handles: folderHandles,
      booted: BOOT
        ? boot(onCreate, afterStart).catch(async (e) => {
            // no network, and the application is in this browser
            if (await moving.onlyHere()) {
              location.replace(moving.linkHere());
              return;
            }
            showFailure(e);
            throw e;
          })
        : Promise.resolve(),
    },
  });
}
