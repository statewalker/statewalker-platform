// The tools of the documents (core.sdk/client's `tools`): each panel shows its own over its view
// (toolbox.tsx). The menu bar and the keys follow the document worked in, as the Outline does
// (followed.ts).

import type {
  DocumentOutline,
  DocumentProperties,
  EditorTool,
  GoToPlace,
  SelectionPlace,
} from "@statewalker/core.sdk/client";
import { SameScope } from "@statewalker/core.ui.view-shadcn";
import { isEditor } from "@statewalker/system.workbench/api";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { pageProperties } from "./document-properties.js";
import { FollowedViews } from "./followed.js";
import { matches, typing } from "./keys.js";
import { pageOutlines } from "./outlines.js";
import { pageTabs } from "./page-tabs.js";
import { usePanelId } from "./panel.js";
import { pagePlaces } from "./places.js";
import { fileOf } from "./recent.js";
import { pageSelections } from "./selections.js";

/** A view's tools, and the component that told them. */
type Told = { panelId: string; by: object; value: readonly EditorTool[] };

export class Tools extends FollowedViews<readonly EditorTool[]> {
  /** The tools of side panels (`usePanelTools`), one per panel: shown while it is in front. */
  readonly #panels = new Map<string, Told>();
  /** Where the views' own controls are drawn (`ToolControls`), by panel: its toolbox's end. */
  readonly #slots = new Map<string, HTMLElement>();

  /** The tools of a panel, its own or its document's. */
  readonly of = (panelId: string): readonly EditorTool[] | undefined =>
    (this.#panels.get(panelId) ?? this.published.get(panelId))?.value;

  /** What the menu bar shows: the tools of the panel in front that has its own, else the document's. */
  override current = (): Told | undefined =>
    this.#panels.get(this.front() ?? "") ?? this.published.get(this.followed() ?? "");

  override has = (panelId: string): boolean =>
    this.#panels.has(panelId) || this.published.has(panelId);

  /** The tools of `by`, a panel at the side; undefined: none any more. */
  publishPanel(panelId: string, by: object, value: readonly EditorTool[] | undefined): void {
    if (value) this.#panels.set(panelId, { panelId, by, value });
    else if (this.#panels.get(panelId)?.by !== by) return;
    else this.#panels.delete(panelId);
    this.emit();
  }

  override inFront(panelId: string, worked: boolean): void {
    const before = [this.current(), this.#file];
    if (worked || fileOf(pageTabs.surfaceOf(panelId))) this.#file = panelId;
    super.inFront(panelId, worked);
    if (this.current() !== before[0] || this.#file !== before[1]) this.emit();
  }

  /** `by` is no longer drawn: its tools would act on nothing. */
  retire(by: object): void {
    for (const p of [...this.#panels.values()])
      if (p.by === by) this.publishPanel(p.panelId, by, undefined);
    for (const p of [...this.published.values()])
      if (p.by === by) this.publish(p.panelId, by, undefined);
  }

  /** The view whose file is worked in, also while a panel with tools of its own is. */
  #file: string | undefined;
  override keep(panelIds: readonly string[]): void {
    const closed = this.#file !== undefined && !panelIds.includes(this.#file);
    if (closed) this.#file = undefined;
    super.keep(panelIds);
    if (closed) this.emit();
  }
  file = (): string | undefined =>
    this.#file === undefined ? undefined : fileOf(pageTabs.surfaceOf(this.#file));

  slot = (panelId: string): HTMLElement | null => this.#slots.get(panelId) ?? null;
  setSlot = (panelId: string, slot: HTMLElement | null): void => {
    if (slot) this.#slots.set(panelId, slot);
    else this.#slots.delete(panelId);
    this.emit();
  };
}

export const pageTools = new Tools();

/** A tool's title in the page's language, which `t` gives. */
export const titleOfTool = (
  tool: EditorTool,
  t: (key: string, english: string, params?: Record<string, unknown>) => string,
): string => (typeof tool.label === "string" ? tool.label : t(...tool.label));

/** The choices of a tool's value, as entries of the submenu it is in a menu. */
export const choicesOf = ({ value }: EditorTool) =>
  value?.type === "choice"
    ? value.choices.map(({ id, label }) => ({
        label,
        checked: id === value.is,
        onSelect: () => value.set(id),
      }))
    : undefined;

const NONE: readonly EditorTool[] = [];

/** The tools of the document worked in; undefined without one. */
export function useTools(tools = pageTools): readonly EditorTool[] | undefined {
  return useSyncExternalStore(tools.subscribe, tools.current)?.value;
}

/** The tools of the panel `panelId`; undefined when it has none. */
export function useToolsOf(panelId: string, tools = pageTools): readonly EditorTool[] | undefined {
  return useSyncExternalStore(tools.subscribe, () => tools.of(panelId));
}

/** The file whose editor or viewer is the one worked in (`resource://…`), for a panel that tells of
 * it; undefined without one. */
export function useWorkedFile(tools = pageTools): string | undefined {
  return useSyncExternalStore(tools.subscribe, tools.file);
}

/** The view in front. */
export function frontView(tools = pageTools): string | undefined {
  const panel = tools.front();
  return panel === undefined ? undefined : pageTabs.surfaceOf(panel);
}

/** What a view's component drawn by the page's React tells of the document it shows: its tools,
 * its outline, where its selection is and, once it can, how to go to a place of it, as a client half's DOM component does
 * with `context.tools`, `context.outline`, `context.selection` and `context.places`.
 * Give values that change only when what they say does (`useMemo`). */
export function useDocument(
  surfaceId: string,
  {
    tools = NONE,
    outline,
    goTo,
    selection,
    properties,
  }: {
    tools?: readonly EditorTool[];
    outline?: DocumentOutline;
    goTo?: GoToPlace;
    selection?: SelectionPlace;
    properties?: DocumentProperties;
  },
): void {
  const by = useRef({}).current;
  const panel = usePanelId(surfaceId);
  useEffect(() => pageTools.publish(panel, by, tools), [panel, by, tools]);
  useEffect(() => pageOutlines.publish(panel, by, outline), [panel, by, outline]);
  useEffect(() => pageProperties.publish(panel, by, properties), [panel, by, properties]);
  useEffect(() => pageSelections.publish(panel, by, selection), [panel, by, selection]);
  useEffect(
    () => pagePlaces.publish({ panelId: panel, surfaceId }, by, goTo),
    [panel, surfaceId, by, goTo],
  );
  useEffect(
    () => () => {
      pageTools.retire(by);
      pageOutlines.retire(by);
      pagePlaces.retire(by);
      pageSelections.retire(by);
      pageProperties.retire(by);
    },
    [by],
  );
}

/** The tools of a panel at the side (a repository's), for its toolbox, and for the menu bar while the
 * panel is the view in front: after it come those of the document worked in again, which stays
 * the one the Outline and the like follow. Give a value that changes only when it says something
 * new (`useMemo`). */
export function usePanelTools(surfaceId: string, tools: readonly EditorTool[] | undefined): void {
  const by = useRef({}).current;
  const panel = usePanelId(surfaceId);
  useEffect(() => pageTools.publishPanel(panel, by, tools), [panel, by, tools]);
  useEffect(() => () => pageTools.retire(by), [by]);
}

/** Controls of a view's own in its panel's toolbox that no tool says (a field to find in the
 * document): drawn there, in its component's tree. A zoom or a page number is a tool's `value`. Its component calls `useDocument`. */
export function ToolControls({ surfaceId, children }: { surfaceId: string; children: ReactNode }) {
  const panel = usePanelId(surfaceId);
  const slot = useSyncExternalStore(pageTools.subscribe, () => pageTools.slot(panel));
  return slot ? createPortal(<SameScope>{children}</SameScope>, slot) : null;
}

/** The dock's panel an element is in: a tab's own id, else its view's. */
export const panelAt = (at: Element | undefined): string | undefined => {
  const panel = at?.closest<HTMLElement>("[data-panel]")?.dataset;
  return panel?.panelId ?? panel?.panel;
};

/** What a key is for: `document`, when it is pressed in a file's editor or viewer, in another view
 * with tools, or in the toolbox, so the keys of what is selected elsewhere (the explorer's Delete)
 * are not for it; and `tool`, the document's tool it runs. A click on plain text (a page, a preview)
 * leaves the focus outside every view: the key is then for the view in front. */
export function keyOwner(e: KeyboardEvent, tools = pageTools) {
  const at = e.target instanceof Element ? e.target : undefined;
  const current = tools.current();
  const toolbox = at?.closest<HTMLElement>("[data-toolbox]")?.dataset.toolbox;
  const panel = toolbox ?? panelAt(at) ?? tools.front();
  const document = !!panel && (isEditor(pageTabs.surfaceOf(panel)) || tools.has(panel));
  const mine = document && panel === current?.panelId && !typing(e.target);
  return {
    document,
    tool: mine
      ? current?.value.find((i) => i.key && i.run && i.enabled !== false && matches(i.key, e))
      : undefined,
  };
}
