// COPIED from statewalker-shared packages/shared-views/src/objects/view-type.ts at 9dc9573 (NOTES.md §13).
import type { A2uiForm } from "../a2ui/form.ts";
import type { ViewObject } from "./view-object.ts";

/** A kind of view object: how to create one, and the A2UI form it renders as. */
export interface ViewType<T extends ViewObject = ViewObject> {
  /** The objects' `type`. */
  readonly type: string;
  /** A fresh object with the given id. */
  create(id: string): T;
  /** Read by the server stub only, never by the hub. */
  readonly a2ui: A2uiForm<T>;
}

/** View types by name. */
// biome-ignore lint/suspicious/noExplicitAny: a registry of view types of any object class
export type ViewTypes = Readonly<Record<string, ViewType<any>>>;

export function defineViewType<T extends ViewObject>(definition: ViewType<T>): ViewType<T> {
  return definition;
}
