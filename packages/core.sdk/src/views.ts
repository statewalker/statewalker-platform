// The view object types a fragment describes its UI with (`ViewType`: load, components, actions)
// and the runtime stores (`ViewRef`): @statewalker/webrun-views' declarative view types with the
// runtime's `CommandScope` as their context (statewalker/statewalker-root#806). The runtime's view
// hub (@statewalker/core.host) runs them and re-exports these.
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
  /** The actions a member who only reads (a viewer) may run too, on a view of their own
   * (`params.user` names them): name only those that read, by commands run as the caller, whose
   * own access is checked as ever. Every other action is refused to them. */
  readerActions?: readonly string[];
  /** The `fields` that several people may write in place at once (an editor's document): a write
   * made over a text that someone else changed since is refused `stale`, never put over theirs, and
   * the page writes again with their change in it (`draftText`). */
  texts?: readonly string[];
  /** Its tab's title in English, translated as `views.<the type's local name>` into the view's
   * `data.title` (ADR fragment-declaration-api, point 5). The hub sends it, as loaded, with the
   * type's `icon` in each surface's `/surface`, so a page names the tab with no client half. */
  title?: string;
  /** Its tab's icon: one the page draws by name, or "asset:<file>". */
  icon?: string;
  /** Where its views would like to open, in order: the first wish that can be met is used. An
   * application's layout goes before it, a client half's `zone` after it, then the centre. A phone
   * shows one view at a time and ignores it. */
  place?: ViewPlace | readonly ViewPlace[];
  /** The slots of its views: the named places others can fill (`runtime.run(Command, args, {
   * target: { slot, in: <the view's id> } })`), each drawn where the view puts a `Slot` component of
   * that name (`slot()`). A function gives those that depend on what the view shows. */
  slots?: Readonly<Record<string, ViewSlot>> | ((view: View) => Readonly<Record<string, ViewSlot>>);
  /** The typed changes that reload its open objects (`viewType({ on })`): the hub hears them on
   * the workspace (`Workspace.publish`) and reloads each object a change reaches (`reloadsOn`)
   * once per turn. */
  on?: readonly ViewChange[];
};

/** A place a view would like to open at. Sides are logical: `start` is the left, or the right
 * under right-to-left. Sizes are in pixels. */
export type ViewPlace = {
  width?: number;
  height?: number;
} & (
  | {
      /** `main`, the centre; `side`, the column at its start; `aside`, the column at its end;
       * `below`, under the centre, where results go (problems, tests, jobs). */
      zone: "main" | "side" | "aside" | "below";
    }
  | {
      /** A floating window, in a corner of the dock (default: `top-end`). */
      zone: "floating";
      corner?: "top-start" | "top-end" | "bottom-start" | "bottom-end";
    }
  | {
      /** The type of an open view to open next to (the last in front, of several). The wish can't
       * be met when none is open, nor a side of one that floats. */
      beside: string;
      /** Its side, or `tab`: a tab of the same group. */
      side: "start" | "end" | "above" | "below" | "tab";
    }
);

/** A named place in a view that other views can be shown in. */
export interface ViewSlot {
  /** Holds what several calls show, in order. Without it, a call's view takes the place of the
   * one before. */
  many?: boolean;
  /** The call whose view it shows, named by the view's own content (a `view` block of a text). It
   * runs once a page draws the slot, as that page's member (`ViewsApi.fill`), and again each time
   * the shown view's data has a new `outdated` (what it was read from changed since). */
  call?: { readonly command: string; readonly args: unknown };
  /** The part of its view it is in, where the view goes on growing (a message of a chat): each part
   * has its own limit of views shown in it, not the view one for all. */
  part?: string;
}

/** What a fragment shows in a slot of other fragments' views (`filling()`), as the registry keeps
 * it. */
export interface SlotFilling {
  /** The slot, by its name in the view types that have it (`ViewType.slots`). */
  slot: string;
  /** The command whose view is shown; it says itself that it may run there (`embed`). */
  command: string;
  /** What is written over it, in English; translated as `fillings.<slot>.<command>`. */
  title: string;
  /** Lower first; then in contribution order. */
  order?: number;
  /** The command's arguments for one view, whose params they come from; undefined: nothing is
   * shown in that one. Asked each time the view loads, which every change of a setting has it do;
   * as the runtime, for all who see the view. */
  args: (view: Pick<View, "id" | "type" | "params">, scope: CommandScope) => Promise<unknown>;
  /** The title in the interface language. */
  titled: (scope: CommandScope) => Promise<string>;
}

/** What fragments show in the slots of a view, in its data model (`/surface/filled`): each in a slot
 * of its own, `name`, drawn in slot `slot`. */
export interface Filled {
  slot: string;
  name: string;
  title: string;
  call: { readonly command: string; readonly args: unknown };
}

/** A slot of an open view: `in` is the view's id. */
export interface SlotTarget {
  slot: string;
  in: string;
}

/** Where a call asks for its result to be shown: a slot of an open view, or a place on the page.
 * A hint: a slot that is not there leaves the view to open where it would without it, and a
 * person's own arrangement of the page goes before a place. */
export type ViewTarget = SlotTarget | ViewPlace;

export const isSlotTarget = (target: ViewTarget | undefined): target is SlotTarget =>
  !!target && "slot" in target;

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

/** What a page keeps of a view it draws, beside the view object's own values: where it is scrolled,
 * an editor's cursor and folds, a zoom. By part (`InstanceContext.state`, the page's `useViewState`),
 * each any JSON. */
export type ViewState = Readonly<Record<string, unknown>>;

const VIEW_STATE = "view-state:";

/** The id of the view object that holds `user`'s state of the view `view` ("" where nobody signs
 * in): `{ view, state, page }`, sent to that member's pages alone. It ends with the view's id, so an
 * address in it is still seen where the runtime hides what a member may not read. */
export const viewStateId = (user: string, view: string): string =>
  `${VIEW_STATE}${encodeURIComponent(user)}:${view}`;

/** Whether `id` is of such an object: read by the page, never a panel. */
export const isViewStateId = (id: string): boolean => id.startsWith(VIEW_STATE);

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
