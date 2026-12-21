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
  /** The ids of the typed changes that reload its open objects (`viewType({ on })`): the hub
   * hears them on the workspace (`Workspace.publish`) and reloads each once per turn. */
  on?: readonly string[];
};
