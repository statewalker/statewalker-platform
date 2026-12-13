// PROTOTYPE: the view hub. The app runtime publishes view objects here; every subscriber
// connection (serve.ts) shows each object as one A2UI surface. Subscribers never see the objects,
// only their surfaces; they act on them by writing a field or running an action.
//
// A view object is plain data the hub can store: { id, type, params, data, fields, version }.
// Its view type (contributed by a fragment, looked up by `type`) says how to load its data from
// its params, how it draws (A2UI components over its data model), which fields subscribers may
// write, and what its actions do. The data model of a surface is `{ ...data, ...fields }`, so a
// field `name` is at `/name`.
//
// Source: statewalker-shared packages/shared-views/src/{objects/view-object.ts,
// objects/view-type.ts, hub/view-hub.ts} (ViewObject, defineViewType, ViewHub publish/remove/
// write/run/serialize). Decided in root ADR ui-objects-and-shared-views. Simplified (NOTES.md §11):
// - objects are data, not BaseClass instances; a type reloads them from params (`load`), so a
//   snapshot holds only { id, type, params, fields } and an editor comes back after a sleep by
//   reading its resource again;
// - every field is a draft (the last writer wins); no versioned or continuous policies, no
//   schemas, no stale check, no change log, no access policy;
// - actions run one at a time per object (a promise chain); `close` is every object's action.

import type { Component } from "../a2ui/messages.ts";
import type { CommandScope } from "../model/fragment.ts";

// biome-ignore lint/suspicious/noExplicitAny: a view object's data is whatever JSON its type keeps
type Json = Record<string, any>;

/** How to open a view object: what the runtime stores to bring it back. */
export interface ViewRef {
  id: string;
  type: string;
  params?: Json;
}

export interface ViewObject {
  readonly id: string;
  readonly type: string;
  readonly params: Json;
  /** Read-only for subscribers. */
  data: Json;
  /** Written by subscribers (whole values, at `/<name>`), and by the app. */
  fields: Json;
  /** Bumped on every change. */
  version: number;
}

export interface ActionContext {
  object: ViewObject;
  /** The action's context (A2UI `action.context`), its bindings resolved by the client. */
  input: Json;
  /** The connection's client id, or "app". */
  by: string;
  scope: CommandScope;
}

export interface ViewType {
  type: string;
  /** Fills `object.data` (and field defaults) from `object.params`; run on open, on restore,
   * after each of its actions, and when a resource it watches changes. */
  load(object: ViewObject, scope: CommandScope): Promise<void>;
  components(object: ViewObject): (Component | Component[])[];
  /** The fields subscribers may write. */
  fields?: readonly string[];
  actions?: Readonly<Record<string, (context: ActionContext) => Promise<void>>>;
  /** Whether a change of this resource reloads the object (default: never). */
  watches?(object: ViewObject, uri: string): boolean;
}

export type HubEvent =
  | { kind: "published" | "changed" | "removed"; id: string }
  | { kind: "field"; id: string; field: string; value: unknown };

export type Outcome = { ok: true } | { ok: false; error: string };

export interface ViewHubOptions {
  /** The view type of a `type`, from the runtime's registry (it changes with the fragments). */
  type(type: string): ViewType | undefined;
  scope: CommandScope;
}

export class ViewHub {
  #objects = new Map<string, ViewObject>();
  #listeners = new Set<(event: HubEvent) => void>();
  #runs = new Map<string, Promise<unknown>>();
  #options: ViewHubOptions;

  constructor(options: ViewHubOptions) {
    this.#options = options;
  }

  typeOf(object: ViewObject): ViewType | undefined {
    return this.#options.type(object.type);
  }

  get(id: string): ViewObject | undefined {
    return this.#objects.get(id);
  }

  list(): ViewObject[] {
    return [...this.#objects.values()];
  }

  subscribe(listener: (event: HubEvent) => void): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(event: HubEvent) {
    for (const l of this.#listeners) l(event);
  }

  /** Publishes the object `ref` names, loading it first; an open object is returned as it is. */
  async open(ref: ViewRef, fields: Json = {}): Promise<ViewObject> {
    const open = this.#objects.get(ref.id);
    if (open) return open;
    const type = this.#options.type(ref.type);
    if (!type) throw new Error(`No view type "${ref.type}"`);
    const object: ViewObject = {
      id: ref.id,
      type: ref.type,
      params: ref.params ?? {},
      data: {},
      fields: { ...fields },
      version: 1,
    };
    await type.load(object, this.#options.scope);
    Object.assign(object.fields, fields); // restored drafts win over what load set
    if (this.#objects.has(ref.id)) return this.#objects.get(ref.id) as ViewObject; // opened meanwhile
    this.#objects.set(ref.id, object);
    this.#emit({ kind: "published", id: ref.id });
    return object;
  }

  remove(id: string): void {
    if (this.#objects.delete(id)) this.#emit({ kind: "removed", id });
  }

  /** Reloads an object's data from its params (its fields stay unless `load` sets them). */
  async reload(id: string): Promise<void> {
    const object = this.#objects.get(id);
    const type = object && this.typeOf(object);
    if (!object || !type) return;
    await type.load(object, this.#options.scope);
    object.version++;
    if (this.#objects.get(id) === object) this.#emit({ kind: "changed", id });
  }

  /** A resource changed: reload the objects that watch it. */
  async resourceChanged(uri: string): Promise<void> {
    await Promise.all(
      this.list()
        .filter((o) => this.typeOf(o)?.watches?.(o, uri))
        .map((o) => this.#serial(o.id, () => this.reload(o.id))),
    );
  }

  /** Removes the objects whose type is gone (a fragment removed). */
  prune(): void {
    for (const object of this.list()) if (!this.typeOf(object)) this.remove(object.id);
  }

  /** A subscriber's (or the app's) write of one field's whole value. */
  write({ id, field, value }: { id: string; field: string; value: unknown; by: string }): Outcome {
    const object = this.#objects.get(id);
    if (!object) return { ok: false, error: `gone: ${id}` };
    if (!this.typeOf(object)?.fields?.includes(field))
      return { ok: false, error: `not writable: ${field}` };
    object.fields[field] = value;
    object.version++;
    this.#emit({ kind: "field", id, field, value });
    return { ok: true };
  }

  /** Runs an action of an object; every subscriber then gets the object's new data. */
  run({ id, action, input = {}, by }: { id: string; action: string; input?: Json; by: string }) {
    return this.#serial(id, async (): Promise<Outcome> => {
      const object = this.#objects.get(id);
      if (!object) return { ok: false, error: `gone: ${id}` };
      if (action === "close") {
        this.remove(id);
        return { ok: true };
      }
      const handler = this.typeOf(object)?.actions?.[action];
      if (!handler) return { ok: false, error: `no action "${action}" on ${object.type}` };
      try {
        await handler({ object, input, by, scope: this.#options.scope });
        // Its data follows what the action changed (fields, files): load it again.
        await this.typeOf(object)?.load(object, this.#options.scope);
      } catch (e) {
        return { ok: false, error: String((e as Error)?.message ?? e) };
      }
      object.version++;
      if (this.#objects.get(id) === object) this.#emit({ kind: "changed", id });
      return { ok: true };
    });
  }

  #serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.#runs.get(id) ?? Promise.resolve()).then(work, work);
    this.#runs.set(
      id,
      next.catch(() => {}),
    );
    return next;
  }

  /** What brings the objects back after a sleep: refs and field values (JSON). */
  snapshot(): (ViewRef & { fields: Json })[] {
    return this.list().map(({ id, type, params, fields }) => ({ id, type, params, fields }));
  }

  /** Opens every object of a snapshot; one that no longer loads (its resource gone, its type
   * removed) is dropped. */
  async restore(snapshot: (ViewRef & { fields: Json })[]): Promise<void> {
    for (const { fields, ...ref } of snapshot) await this.open(ref, fields).catch(() => {});
  }
}
