// The view object types a fragment describes its UI with (`ViewType`: load, components, actions)
// and the runtime stores (`ViewRef`). The runtime's view hub (src/views/runtime-views.ts) runs
// them and re-exports these: the model imports nothing outside itself (statewalker-root#759, S0).

import type { Component } from "./a2ui.ts";
import type { CommandScope } from "./fragment.ts";

// biome-ignore lint/suspicious/noExplicitAny: a view's values are whatever JSON its type keeps
type Json = Record<string, any>;

/** How to open a view object: what the runtime stores to bring it back. */
export interface ViewRef {
  id: string;
  type: string;
  params?: Json;
}

/** The plain copy a type's `load` and actions work on. */
export interface View {
  readonly id: string;
  readonly type: string;
  readonly params: Json;
  /** Shown, written by the app only (`ViewType.data` names the keys). */
  data: Json;
  /** Written by subscribers too (`ViewType.fields` names the keys). */
  fields: Json;
}

export interface ActionContext {
  object: View;
  /** The action's context (A2UI `action.context`), its bindings resolved by the client. */
  input: Json;
  /** The connection's client id. */
  by: string;
  scope: CommandScope;
}

export interface ViewType {
  type: string;
  /** The fields subscribers may write (drafts: the last writer wins), each at `/<name>`. */
  fields?: readonly string[];
  /** The values only the app writes, each at `/<name>`. */
  data: readonly string[];
  /** Fills `data` (and field defaults) from `params`: on open, on restore, after each of its
   * actions, and when a resource it watches changes. */
  load(view: View, scope: CommandScope): Promise<void>;
  /** Read when a connection opens the surface. */
  components(view: View): (Component | Component[])[];
  actions?: Readonly<Record<string, (context: ActionContext) => Promise<void>>>;
  /** Whether a change of this resource reloads the object (default: never). */
  watches?(view: View, uri: string): boolean;
  /** The action a subscriber's writes run by themselves, once typing pauses (an editor's
   * `save`). Until it has run, a reload keeps the fields as they were typed. */
  autosave?: string;
}
