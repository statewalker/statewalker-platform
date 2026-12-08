// What a view's React component gets from system.workbench: its `panel` prop, and the open views
// as the workbench's `list-views` command answers them. Types only, so a fragment imports them
// from this shared module (statewalker-root#624) instead of declaring copies, and its bundle
// gains no import for them. They are system.workbench's `ViewPanel`, `OpenView` and
// `ContextValue`, kept equal by a type check in apps/files (tests/shared-client-api.test.ts).

/** A context key's value, as a panel sets it (`setContext`) and `when` expressions read it. */
export type ContextValue = string | number | boolean | undefined;

/**
 * What a view's React component gets as its one prop, `panel`: its identity, its input, and the
 * ways it tells the workbench about itself (its tab's title and dirty mark, its context keys, a
 * veto on closing).
 */
export interface ViewPanel {
  /** The view's or instance's identity (it changes when `update-view` re-keys the instance). */
  readonly id: string;
  /** The view, `<fragment-id>/<view-id>`. */
  readonly viewId: string;
  readonly instance?: string;
  /** The input given to `open` or `update-view`; the view is rendered again when it changes. */
  readonly input?: unknown;
  /** Title its tab. */
  setTitle(title: string): void;
  /** Mark it changed: its tab shows a dot instead of the close button while dirty. */
  setDirty(dirty: boolean): void;
  /**
   * Set context keys (`undefined` removes one): menus, keybindings and the status bar read the
   * active panel's keys (a view's context and title menus, the targeted panel's).
   */
  setContext(keys: Readonly<Record<string, ContextValue>>): void;
  /** Asked before the panel is closed by the user or `close-view`; `false` keeps it open. */
  onWillClose(handler: () => boolean | Promise<boolean>): () => void;
  /** Whether it is the active view. */
  isActive(): boolean;
  /** Called when it becomes active (`true`) or stops being active (`false`). */
  onDidChangeActive(listener: (active: boolean) => void): () => void;
}

/** The props of a view's component. */
export interface ViewProps {
  readonly panel: ViewPanel;
}

/** An open view as `system.workbench/list-views` lists it. */
export interface OpenView {
  /** Its identity. */
  readonly id: string;
  /** The view, `<fragment-id>/<view-id>`. */
  readonly view: string;
  readonly instance?: string;
  readonly input?: unknown;
  readonly title: string;
  readonly zone: "center" | "left" | "right" | "bottom";
  readonly dirty: boolean;
}

/** What `system.workbench/list-views` answers: the open views and the active one's identity. */
export interface ListViewsResult {
  readonly active?: string;
  readonly views: readonly OpenView[];
}
