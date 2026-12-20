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
import type { ChangeWatch } from "./tokens.js";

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
  /** The typed changes (`changeToken(...).when(...)`) that reload this type's open objects. The
   * hub holds the one subscription: a view never subscribes nor cleans up. */
  on?: readonly ChangeWatch[];
};
