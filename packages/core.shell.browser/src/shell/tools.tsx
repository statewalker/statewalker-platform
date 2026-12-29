// The tools of the document worked in (core.sdk/client's `tools`), which the toolbox (toolbox.tsx)
// and the menu bar show, and their keys. They follow the document as the Outline does
// (followed.ts), and go with it: without an editor in front there is no toolbox.

import type { DocumentOutline, EditorTool, GoToPlace } from "@statewalker/core.sdk/client";
import { SameScope } from "@statewalker/core.ui.view-shadcn";
import { isEditor } from "@statewalker/system.workbench/api";
import { type ReactNode, useEffect, useRef, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { FollowedViews } from "./followed.js";
import { matches, typing } from "./keys.js";
import { pageOutlines } from "./outlines.js";
import { pageTabs } from "./page-tabs.js";
import { usePanelId } from "./panel.js";
import { pagePlaces } from "./places.js";
import { fileOf } from "./recent.js";

/** A view's tools, and the component that told them. */
type Told = { panelId: string; by: object; value: readonly EditorTool[] };

export class Tools extends FollowedViews<readonly EditorTool[]> {
  /** The tools of side panels (`usePanelTools`), one per panel: shown while it is in front. */
  readonly #panels = new Map<string, Told>();
  /** Where the followed view's own controls are drawn (`ToolControls`): the toolbox's end. */
  #slot: HTMLElement | null = null;

  /** What is shown: the tools of the panel in front that has its own, else the document's. */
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
    const before = this.current();
    super.inFront(panelId, worked);
    if (this.current() !== before) this.emit();
  }

  /** `by` is no longer drawn: its tools would act on nothing. */
  retire(by: object): void {
    for (const p of [...this.#panels.values()])
      if (p.by === by) this.publishPanel(p.panelId, by, undefined);
    for (const p of [...this.published.values()])
      if (p.by === by) this.publish(p.panelId, by, undefined);
  }

  slot = (): HTMLElement | null => this.#slot;
  setSlot = (slot: HTMLElement | null): void => {
    this.#slot = slot;
    this.emit();
  };
}

export const pageTools = new Tools();

const NONE: readonly EditorTool[] = [];

/** The tools of the document worked in; undefined without one. */
export function useTools(tools = pageTools): readonly EditorTool[] | undefined {
  return useSyncExternalStore(tools.subscribe, tools.current)?.value;
}

/** The file whose editor or viewer is the one worked in (`resource://…`), for a panel that tells of
 * it; undefined without one. */
export function useWorkedFile(tools = pageTools): string | undefined {
  return useSyncExternalStore(tools.subscribe, () => {
    const shown = tools.followed();
    return shown === undefined ? undefined : fileOf(pageTabs.surfaceOf(shown));
  });
}

/** The view in front. */
export function frontView(tools = pageTools): string | undefined {
  const panel = tools.front();
  return panel === undefined ? undefined : pageTabs.surfaceOf(panel);
}

/** What a view's component drawn by the page's React tells of the document it shows: its tools,
 * its outline and, once it can, how to go to a place of it, as a client half's DOM component does
 * with `context.tools`, `context.outline` and `context.places`.
 * Give values that change only when what they say does (`useMemo`). */
export function useDocument(
  surfaceId: string,
  {
    tools = NONE,
    outline,
    goTo,
  }: { tools?: readonly EditorTool[]; outline?: DocumentOutline; goTo?: GoToPlace },
): void {
  const by = useRef({}).current;
  const panel = usePanelId(surfaceId);
  useEffect(() => pageTools.publish(panel, by, tools), [panel, by, tools]);
  useEffect(() => pageOutlines.publish(panel, by, outline), [panel, by, outline]);
  useEffect(
    () => pagePlaces.publish({ panelId: panel, surfaceId }, by, goTo),
    [panel, surfaceId, by, goTo],
  );
  useEffect(
    () => () => {
      pageTools.retire(by);
      pageOutlines.retire(by);
      pagePlaces.retire(by);
    },
    [by],
  );
}

/** The tools of a panel at the side (a repository's), for the toolbox and the menu bar while the
 * panel is the view in front: after it come those of the document worked in again, which stays
 * the one the Outline and the like follow. Give a value that changes only when it says something
 * new (`useMemo`). */
export function usePanelTools(surfaceId: string, tools: readonly EditorTool[] | undefined): void {
  const by = useRef({}).current;
  const panel = usePanelId(surfaceId);
  useEffect(() => pageTools.publishPanel(panel, by, tools), [panel, by, tools]);
  useEffect(() => () => pageTools.retire(by), [by]);
}

/** Controls of a view's own (a page number, a zoom) in the page's toolbox, while its document is the
 * one worked in: drawn there, in its component's tree. Its component calls `useDocument`. */
export function ToolControls({ surfaceId, children }: { surfaceId: string; children: ReactNode }) {
  const panel = usePanelId(surfaceId);
  const slot = useSyncExternalStore(pageTools.subscribe, () =>
    pageTools.current()?.panelId === panel ? pageTools.slot() : null,
  );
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
  const panel = at?.closest("[data-toolbox]") ? current?.panelId : (panelAt(at) ?? tools.front());
  const document = !!panel && (isEditor(pageTabs.surfaceOf(panel)) || tools.has(panel));
  const mine = document && panel === current?.panelId && !typing(e.target);
  return {
    document,
    tool: mine
      ? current?.value.find((i) => i.key && i.enabled !== false && matches(i.key, e))
      : undefined,
  };
}
