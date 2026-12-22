// The view object types a fragment describes its UI with (`ViewType`: load, components, actions)
// and the runtime stores (`ViewRef`): @statewalker/webrun-views' declarative view types with the
// runtime's `CommandScope` as their context (statewalker/statewalker-root#806). The runtime's view
// hub (@statewalker/core.app-runtime) runs them and re-exports these.
//
// One difference from `DeclarativeType<CommandScope>`: an action gets its scope as `scope` (the
// fragments' name for it), not `context`; the hub maps one to the other.

import type {
  DeclarativeActionContext,
  DeclarativeType,
  ViewCopy,
} from "@statewalker/webrun-views/declarative";
import type { CommandScope } from "./fragment.js";

export type { ViewRef } from "@statewalker/webrun-views/declarative";
/** A connection view: one connection's state of a shared view (the explorer's window of rows),
 * seen only by it, opened with `ViewRef.of` and `ViewRef.client` under the id
 * `connectionViewId(of, client)` (statewalker/statewalker-root#909). */
export { connectionViewId, connectionViewOf } from "@statewalker/webrun-views/declarative";

/** The plain copy a type's `load` and actions work on: `{ id, type, params, data, fields }`. */
export type View = ViewCopy;

export type ActionContext = Omit<DeclarativeActionContext<CommandScope>, "context"> & {
  /** The runtime's scope, its caller the connection that ran the action. */
  scope: CommandScope;
};

/** A declarative view type over the runtime's scope: `fields` (subscribers write them), `data`
 * (only the app writes them), `load`, `components`, `actions`, `watches`, `autosave`. */
export type ViewType = Omit<DeclarativeType<CommandScope>, "actions"> & {
  actions?: Readonly<Record<string, (context: ActionContext) => Promise<void>>>;
  /** Its tab's title in English, translated as `views.<the type's local name>` into the view's
   * `data.title` (ADR fragment-declaration-api, point 5). The hub sends it, as loaded, with the
   * type's `icon` in each surface's `/surface`, so a page names the tab with no client half. */
  title?: string;
  /** Its tab's icon: one the page draws by name, or "asset:<file>". */
  icon?: string;
  /** The typed changes that reload its open objects (`viewType({ on })`): the hub hears them on
   * the workspace (`Workspace.publish`) and reloads each object a change reaches (`reloadsOn`)
   * once per turn. */
  on?: readonly ViewChange[];
};

/** Which of a view type's open objects a typed change reloads (`ViewType.on`), from the change's
 * payload and an object's `params`: true reloads it (statewalker-platform#554). */
export type ChangeFilter<P = unknown> = (
  payload: P,
  params: Readonly<Record<string, unknown>>,
) => boolean;

/** A typed change a view type reloads on: its id, every open object; or its id and a filter, the
 * objects the filter picks (a run's debugger, only for a change of its run). */
export type ViewChange =
  | string
  // biome-ignore lint/suspicious/noExplicitAny: each change's filter takes that change's payload
  | { readonly change: string; readonly when: ChangeFilter<any> };

/** Whether `on` (`ViewType.on`) reloads an open object for `change`, announced with `payload`.
 * `params` is the object's, or the function that reads them: called only for a filter. */
export function reloadsOn(
  on: readonly ViewChange[] | undefined,
  change: string,
  payload: unknown,
  params: Readonly<Record<string, unknown>> | (() => Readonly<Record<string, unknown>>),
): boolean {
  if (!on) return false;
  let read: Readonly<Record<string, unknown>> | undefined;
  for (const entry of on) {
    if (typeof entry === "string") {
      if (entry === change) return true;
      continue;
    }
    if (entry.change !== change) continue;
    read ??= typeof params === "function" ? params() : params;
    if (entry.when(payload, read)) return true;
  }
  return false;
}
