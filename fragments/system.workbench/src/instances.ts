// Instances: a view contributed with `"multiple": true` opens once per instance (one editor tab
// per file). An open view is known by its identity: the view's id for a view opened once, or
// `<view-id>#<encoded instance>` for an instance.

/** The character between a view's id and an instance in an instance's identity. */
export const INSTANCE_SEPARATOR = "#";

/** The identity of the instance `instance` of the view `viewId`: `${viewId}#${encodeURIComponent(instance)}`. */
export function instanceId(viewId: string, instance: string): string {
  return `${viewId}${INSTANCE_SEPARATOR}${encodeURIComponent(instance)}`;
}

/** The view and instance an identity names (no instance for a view opened once). */
export function parseInstanceId(id: string): { view: string; instance?: string } {
  const at = id.indexOf(INSTANCE_SEPARATOR);
  if (at < 0) return { view: id };
  const encoded = id.slice(at + 1);
  let instance: string;
  try {
    instance = decodeURIComponent(encoded);
  } catch {
    instance = encoded;
  }
  return { view: id.slice(0, at), instance };
}

/** The view an identity is of. */
export const viewOfId = (id: string): string => parseInstanceId(id).view;

/** What a saved layout keeps of an instance: its input (JSON) and its title. */
export interface InstanceState {
  readonly input?: unknown;
  readonly title?: string;
}

/** A context key's value, as a panel sets it (`setContext`) and `when` reads it. */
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

/** An open view as `list-views` and `openViews()` list it. */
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

/** How `open` opens a view: as an instance, with an input and a title. */
export interface OpenOptions {
  /** The instance to open; the view must be `multiple`. */
  readonly instance?: string;
  readonly input?: unknown;
  readonly title?: string;
  /**
   * Open it in the centre zone, in a group split to the right of the others (Theia's "Open
   * Preview to the Side"); a view already open moves there.
   */
  readonly side?: boolean;
}

/** How `update` changes an open view: re-key its instance, change its input or title. */
export interface UpdateOptions {
  readonly instance?: string;
  readonly input?: unknown;
  readonly title?: string;
}
