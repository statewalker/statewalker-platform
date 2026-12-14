// PROTOTYPE: the app runtime's view hub, on statewalker-shared's shared-views (copied into
// ./shared-views, NOTES.md §13). Fragments keep describing their UI as a `ViewType` (load,
// components, actions, watches) over plain JSON; this module runs those types on the real
// `ViewHub`, `serve` and A2UI profile:
//
//   - a published object is a `RuntimeView` (a shared-views `ViewObject` with its `params`), with
//     one shared-views field per key the type names: `fields` (written by subscribers, drafts)
//     and `data` (written by the app only: the access policy refuses subscribers);
//   - `load` and the actions work on a plain copy, `{ id, type, params, data, fields }`; what they
//     changed is written back through `hub.write` (by "app"), so every connection gets
//     `updateDataModel` at that field's path and nothing else. A shared-views object sends its
//     `data` once, at open: anything that changes later has to be a field;
//   - each action of a type is bound with `hub.handle`; "close" removes the object;
//   - the snapshot (refs and subscriber fields) reopens the objects after a sleep: a type reloads
//     its data from its params, so an editor reads its resource again, its draft on top.

import type { Component } from "../a2ui/messages.ts";
import { type CommandScope, withCaller } from "../model/fragment.ts";
import {
  type A2uiForm,
  type defineViewType,
  serve,
  ViewHub,
  ViewObject,
} from "./shared-views/index.ts";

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

/** How long typing pauses before an `autosave` action runs. */
export const AUTOSAVE_MS = 500;

/** A subscriber's writes to one object, and how many of them the last autosave covered. */
type Edits = { n: number; saved: number; timer?: ReturnType<typeof setTimeout> };

/** web_core accepts only UAX #31 identifiers as component ids; the fragments name theirs with
 * dots (`head.title`). Each id, and each reference to one (`child`, `children`, a template's
 * `componentId`), gets `_` for `.`. */
function identifiers(components: Component[]): Component[] {
  const id = (v: unknown) => (typeof v === "string" ? v.replaceAll(".", "_") : v);
  return components.map((c) => {
    const out: Component = { ...c, id: id(c.id) as string };
    if ("child" in c) out.child = id(c.child);
    if (Array.isArray(c.children)) out.children = c.children.map(id);
    else if (c.children && typeof c.children === "object") {
      const t = c.children as { componentId: string };
      out.children = { ...t, componentId: id(t.componentId) };
    }
    return out;
  });
}

/** A shared-views object that remembers how it was opened. */
export class RuntimeView extends ViewObject {
  params: Json = {};

  declareField(name: string, value: unknown, policy: "draft" | "continuous") {
    this.addField(name, {}, value ?? null, policy);
  }

  declareAction(name: string) {
    this.addAction(name, name);
  }
}

type Snapshot = (ViewRef & { fields: Json })[];

const APP = "app";
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

export class RuntimeViews {
  readonly hub: ViewHub;
  #types: (type: string) => ViewType | undefined;
  #scope: CommandScope;
  #forms = new WeakMap<ViewType, A2uiForm<RuntimeView>>();
  #handled = new Set<string>();
  #chains = new Map<string, Promise<unknown>>();
  #edits = new Map<string, Edits>();
  /** The subscriber connections served now. */
  connections = 0;
  /** The connections that only read (a user given "read" on the runtime), by client id. */
  #readOnly = new Set<string>();
  /** The live connections' tokens by client id (connection -> its token), kept here for their
   * actions and never sent to any client: view objects are shared, so an action acts for the
   * connection that ran it. Several connections may hold one id (a page reconnecting before its
   * old socket is seen closed); each is removed by itself when it stops. */
  #tokens = new Map<string, Map<object, string | undefined>>();

  /** The caller of an action by `client`: the token its live connections hold, if they all hold
   * the same one. Different tokens under one id give no caller (refused where one is needed)
   * rather than one connection's token lent to another. */
  #callerOf(client: string): string | undefined {
    const tokens = new Set(this.#tokens.get(client)?.values());
    return tokens.size === 1 ? [...tokens][0] : undefined;
  }

  constructor(types: (type: string) => ViewType | undefined, scope: CommandScope) {
    this.#types = types;
    this.#scope = scope;
    // The hub's view types, looked up live: they come and go with the runtime's fragments.
    const forms = new Proxy({} as Record<string, ReturnType<typeof defineViewType>>, {
      get: (_, name) => {
        const type = typeof name === "string" ? this.#types(name) : undefined;
        return type && { type: type.type, create: () => new RuntimeView(), a2ui: this.#form(type) };
      },
    });
    this.hub = new ViewHub(forms, {
      access: {
        canWrite: (clientId, object, field) =>
          clientId === APP ||
          (!this.#readOnly.has(clientId) && !!this.#types(object.type)?.fields?.includes(field)),
        canRun: (clientId) => !this.#readOnly.has(clientId),
      },
    });
    this.hub.subscribe((event) => {
      if (event.kind === "field" && event.by !== APP) this.#edited(event.id);
      if (event.kind === "removed") {
        clearTimeout(this.#edits.get(event.id)?.timer);
        this.#edits.delete(event.id);
      }
    });
  }

  #form(type: ViewType): A2uiForm<RuntimeView> {
    let form = this.#forms.get(type);
    if (!form) {
      const keys = [...(type.fields ?? []), ...type.data];
      // The profile keeps the version and action statuses under /meta.
      if (keys.includes("meta")) throw new Error(`View type "${type.type}": "meta" is reserved`);
      form = {
        fields: Object.fromEntries(keys.map((k) => [`/${k}`, k])),
        components: (o) => identifiers(type.components(this.#view(o)).flat()),
      };
      this.#forms.set(type, form);
    }
    return form;
  }

  #view(o: ViewObject): View {
    const type = this.#types(o.type);
    const pick = (keys: readonly string[] = []) =>
      Object.fromEntries(keys.map((k) => [k, structuredClone(o.fields[k]?.value ?? undefined)]));
    return {
      id: o.id,
      type: o.type,
      params: (o as RuntimeView).params ?? {},
      data: pick(type?.data),
      fields: pick(type?.fields),
    };
  }

  /** Runs `work` after the object's earlier loads and actions. */
  #serial<T>(id: string, work: () => Promise<T>): Promise<T> {
    const next = (this.#chains.get(id) ?? Promise.resolve()).then(work, work);
    this.#chains.set(
      id,
      next.catch(() => {}),
    );
    return next;
  }

  /** Writes back what changed in `view` since `before`, as the app. */
  #sync(view: View, before: View, cause?: string) {
    for (const part of ["data", "fields"] as const)
      for (const [field, value] of Object.entries(view[part]))
        if (!same(value, before[part][field]))
          this.hub.write({
            id: view.id,
            field,
            value: value ?? null,
            by: APP,
            ...(cause ? { cause: { by: cause } } : {}),
          });
  }

  #bind(type: ViewType) {
    for (const action of [...Object.keys(type.actions ?? {}), "close"]) {
      const key = `${type.type}/${action}`;
      if (this.#handled.has(key)) continue;
      this.#handled.add(key);
      this.hub.handle(type.type, action, ({ object, input, by }) =>
        this.#serial(object.id, async () => {
          if (action === "close") {
            // What was typed and not yet saved is saved before the object goes.
            const edits = this.#edits.get(object.id);
            const save = this.#types(object.type)?.autosave;
            if (save && edits && edits.n > edits.saved) await this.#act(object, save, {}, APP);
            this.hub.remove(object.id);
          } else await this.#act(object, action, input, by);
          return undefined;
        }),
      );
    }
  }

  /** Runs an action of the object, then reloads it; inside the object's #serial chain. An
   * `autosave` action, however it was started, covers the writes made before it. */
  async #act(object: ViewObject, action: string, input: Json, by: string) {
    const current = this.#types(object.type); // the fragment may have changed since
    const run = current?.actions?.[action];
    if (!current || !run) throw new Error(`no action "${action}" on ${object.type}`);
    const edits = this.#edits.get(object.id);
    const covered = edits?.n ?? 0;
    const view = this.#view(object);
    const before = structuredClone(view);
    await run({ object: view, input, by, scope: withCaller(this.#scope, this.#callerOf(by)) });
    if (edits && action === current.autosave) edits.saved = Math.max(edits.saved, covered);
    await current.load(view, this.#scope); // its data follows what the action changed
    if (this.hub.get(object.id) === object) this.#sync(view, before, by);
  }

  /** A subscriber wrote a field: an `autosave` object runs its action once typing pauses. */
  #edited(id: string) {
    const object = this.hub.get(id);
    const save = object && this.#types(object.type)?.autosave;
    if (!object || !save) return;
    const edits = this.#edits.get(id) ?? { n: 0, saved: 0 };
    this.#edits.set(id, edits);
    edits.n++;
    clearTimeout(edits.timer);
    edits.timer = setTimeout(() => {
      void this.#serial(id, async () => {
        if (this.hub.get(id) !== object || edits.saved >= edits.n) return;
        await this.#act(object, save, {}, APP);
      }).catch((e) => console.warn(`autosave ${id}: ${(e as Error)?.message ?? e}`));
    }, AUTOSAVE_MS);
  }

  /** Publishes the object `ref` names, loading it first; an open object is returned as it is. */
  async open(ref: ViewRef, fields: Json = {}): Promise<string> {
    if (this.hub.get(ref.id)) return ref.id;
    const type = this.#types(ref.type);
    if (!type) throw new Error(`No view type "${ref.type}"`);
    const view: View = {
      id: ref.id,
      type: ref.type,
      params: ref.params ?? {},
      data: {},
      fields: { ...fields },
    };
    await type.load(view, this.#scope);
    Object.assign(view.fields, fields); // restored drafts win over what load set
    if (this.hub.get(ref.id)) return ref.id; // opened meanwhile
    const object = new RuntimeView(ref.id);
    object.type = ref.type;
    object.params = view.params;
    for (const name of type.fields ?? []) object.declareField(name, view.fields[name], "draft");
    for (const name of type.data) object.declareField(name, view.data[name], "continuous");
    for (const action of [...Object.keys(type.actions ?? {}), "close"])
      object.declareAction(action);
    this.#bind(type);
    this.hub.publish(object);
    return ref.id;
  }

  remove(id: string): void {
    this.hub.remove(id);
  }

  /** An open object's current values (a plain copy). */
  get(id: string): View | undefined {
    const object = this.hub.get(id);
    return object && this.#view(object);
  }

  /** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
  update(id: string, fields: Json): void {
    if (!this.hub.get(id)) return;
    for (const [field, value] of Object.entries(fields))
      this.hub.write({ id, field, value: value ?? null, by: APP });
    void this.reload(id);
  }

  list(): string[] {
    return this.hub.list().map((o) => o.id);
  }

  /** Reloads an object's data from its params. */
  reload(id: string): Promise<void> {
    return this.#serial(id, async () => {
      const object = this.hub.get(id);
      const type = object && this.#types(object.type);
      if (!object || !type) return;
      const view = this.#view(object);
      const before = structuredClone(view);
      const edits = this.#edits.get(id);
      const typed = edits && edits.n > edits.saved ? before.fields : undefined;
      try {
        await type.load(view, this.#scope);
        if (typed) view.fields = structuredClone(typed); // not saved yet: what was typed stays
      } catch (e) {
        // A storage gone (a revoked grant, a refused key): the object keeps what it showed.
        console.warn(`reload ${id}: ${(e as Error)?.message ?? e}`);
        return;
      }
      if (this.hub.get(id) === object) this.#sync(view, before);
    });
  }

  /** A resource changed: reload the objects that watch it. */
  async resourceChanged(uri: string): Promise<void> {
    await Promise.all(
      this.hub
        .list()
        .filter((o) => this.#types(o.type)?.watches?.(this.#view(o), uri))
        .map((o) => this.reload(o.id)),
    );
  }

  /** Removes the objects whose type is gone (a fragment removed). */
  prune(): void {
    for (const o of this.hub.list()) if (!this.#types(o.type)) this.hub.remove(o.id);
  }

  /** Refs and subscriber fields: what brings the objects back after a sleep (JSON). */
  snapshot(): Snapshot {
    return this.hub.list().map((o) => ({
      id: o.id,
      type: o.type,
      params: (o as RuntimeView).params,
      fields: this.#view(o).fields,
    }));
  }

  /** Opens every object of a snapshot; one that no longer loads is dropped. */
  async restore(snapshot: Snapshot): Promise<void> {
    for (const { fields, ...ref } of snapshot) await this.open(ref, fields).catch(() => {});
  }

  #forget(client: string, connection: object) {
    const held = this.#tokens.get(client);
    held?.delete(connection);
    if (held && !held.size) this.#tokens.delete(client);
  }

  /** Serves the hub to one subscriber connection (shared-views' server stub). `as`: the
   * authenticated user, whose client ids are "<user>/<claimed id>"; `readOnly`: they only read;
   * `token`: theirs, kept on the server for their actions (`CommandScope.caller`). */
  serve(
    port: Parameters<typeof serve>[1],
    as?: { user: string; readOnly: boolean; token?: string },
  ): () => void {
    this.connections++;
    const connection = {}; // this connection, as the key of its token under each id it claims
    const ids = new Set<string>(); // the client ids it claimed
    const stop = serve(
      this.hub,
      port,
      as && {
        clientId: (claimed) => {
          const id = `${as.user}/${claimed}`;
          if (as.readOnly) this.#readOnly.add(id);
          else this.#readOnly.delete(id);
          for (const other of ids) this.#forget(other, connection); // a new hello moves it
          ids.clear();
          ids.add(id);
          const held = this.#tokens.get(id) ?? new Map<object, string | undefined>();
          held.set(connection, as.token);
          this.#tokens.set(id, held);
          return id;
        },
      },
    );
    let stopped = false;
    return () => {
      if (!stopped) this.connections--;
      if (!stopped) for (const id of ids) this.#forget(id, connection);
      stopped = true;
      stop();
    };
  }
}

/** What a connection talks over (shared-views' `Port`): a MessagePort, a WebSocket wrapped
 * with `socketPort`. */
export type { Port } from "./shared-views/index.ts";

/** A WebSocket as a Port (both ends: the browser's and the Durable Object's accepted one). */
export const socketPort = (ws: {
  send(data: string): void;
  addEventListener(type: "message", l: (e: { data: unknown }) => void): void;
  removeEventListener(type: "message", l: (e: { data: unknown }) => void): void;
}) => ({
  postMessage: (data: string) => ws.send(data),
  addEventListener: (type: "message", l: (e: { data: unknown }) => void) =>
    ws.addEventListener(type, l),
  removeEventListener: (type: "message", l: (e: { data: unknown }) => void) =>
    ws.removeEventListener(type, l),
});
