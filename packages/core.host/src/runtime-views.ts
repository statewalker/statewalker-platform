// The app runtime's view hub: the fragments' view types (`ViewType`, @statewalker/core.sdk/views)
// run on @statewalker/webrun-views' declarative views, the runtime's `CommandScope` as their
// context (statewalker/statewalker-root#806; docs/platform-notes.md §11, §13). What the module leaves to its
// host is here:
//
//   - an action gets its scope as `scope`, its caller the connection that ran it: the live
//     connections' tokens are kept here by client id, never sent to any client;
//   - component ids become UAX #31 identifiers (web_core refuses a surface over one dotted id),
//     for components a fragment writes by hand as well as for the builders' own;
//   - connections: who is served (`serve`, `connections`, `members`), as which user, and who
//     only reads;
//   - audiences: a view opened for one member (`params.user`, `audienceOf`) reaches only that
//     member's connections and the runtime's own (in process); the others neither see it nor
//     write or act on it (statewalker-platform#324);
//   - connection views (webrun-views' `of` and `client`: one connection's state of a shared view,
//     the explorer's window of rows) go when the last connection holding their client id ends
//     (statewalker/statewalker-root#909);
//   - typed changes (ADR fragment-declaration-api, point 12; statewalker/statewalker-root#1007): the
//     open objects whose type declares a change (`ViewType.on`) reload once per turn, however
//     many changes came, and once more for those that came during that reload (`changed`; the
//     runtime cell hears them on its workspace);
//   - a surface's tab: its type's name, `title` (as its `load` translated it into `data.title`),
//     `icon` and `place` go in each of its objects' data model at `/surface`, so a page names the
//     tab and places it with no client half (ADR point 5; statewalker/statewalker-root#1059);
//   - slots (`ViewType.slots`): a view a call opens in another view's slot is a copy of its own,
//     named in its `/surface` (`in`), seen by whoever sees the view it is in and removed with it;
//     what is in what, and how views are kept from being shown inside themselves, is view-slots.ts;
//   - unsaved typing whose view does not load when the hub comes back (its storage is locked, or
//     away) is kept, in the snapshot too, until the view opens again: when its resource, or what
//     holds it, changes, or when somebody opens it (statewalker/statewalker-platform#1152);
//   - what a member's pages keep of the views they draw (`keepState`): a view object of theirs per
//     view, out of the list and the snapshot, stored apart (view-states.ts);
//   - `socketPort`, a WebSocket as the hub's `Port`.

import {
  type AdmittedPlace,
  type CallPlace,
  type Command,
  type CommandScope,
  fillParams,
  resultType,
  Texts,
  withCaller,
  within,
} from "@statewalker/core.sdk";
import type { Component } from "@statewalker/core.sdk/a2ui";
import {
  type Filled,
  isSlotTarget,
  isViewStateId,
  reloadsOn,
  type SlotTarget,
  type View,
  type ViewPlace,
  type ViewRef,
  type ViewSlot,
  type ViewState,
  type ViewTarget,
  type ViewType,
  viewStateId,
} from "@statewalker/core.sdk/views";
import { serve } from "@statewalker/webrun-views";
import {
  type DeclarativeSnapshot,
  type DeclarativeType,
  DeclarativeViews,
} from "@statewalker/webrun-views/declarative";
import { RUNTIME_MESSAGES, RUNTIME_TEXTS } from "./command-checks.js";
import type { Port } from "./page-protocol.js";
import {
  type Closed,
  callKey,
  type Filling,
  FULL,
  fillingId,
  hashOf,
  isFillingId,
  isResultId,
  MAX_DEPTH,
  MAX_FILLINGS,
  MAX_RESULT,
  MAX_RESULTS_KEPT,
  resultId,
  Slots,
  viewKey,
  Within,
} from "./view-slots.js";
import { memoryKv, ViewStateStore } from "./view-states.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's values are whatever JSON its type keeps
type Json = Record<string, any>;

/** web_core accepts only UAX #31 identifiers as component ids; the fragments name theirs with
 * dots (`b.open`). Each id, and each reference to one (`child`, `children`, a template's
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

/** What a page knows of a surface with no client half (`/surface` in its data model): its view
 * type, the type's title, translated, and icon for its tab, and where it would like to open. */
export interface SurfaceTab {
  type: string;
  title?: string;
  icon?: string;
  place?: readonly ViewPlace[];
  /** The slot it is shown in: no tab of its own. */
  in?: {
    view: string;
    slot: string;
    /** Its place among those in the slot. */
    order: number;
    /** The slot is for one: only the last is drawn (each member sees the last of theirs). */
    one?: true;
  };
  /** What fragments show in its slots (`filling()`). */
  filled?: readonly Filled[];
  /** The command that opened it, when a place of the application names it (`Application.places`). */
  by?: string;
}

/** A call whose result is shown: its command, with its title, and its arguments. */
interface ShownCall {
  command: string;
  args: unknown;
  title?: string;
  /** Its answer is kept from before: it is not run again. */
  kept?: boolean;
}

/** What the hub knows of a view beside its type: the slot it is in, or the place on the page its
 * call asked for. */
interface Placed {
  filling?: Filling;
  place?: ViewPlace;
  by?: string;
}

/** The snapshot of the hub, with where its views are. */
export type RuntimeSnapshot = (DeclarativeSnapshot[number] & Placed)[];

/** The view that stands in a slot for what is not shown there: why, and what opens it by itself
 * (the page's `ClosedView`). */
const CLOSED_TYPE = "runtime/closed";
const closedView: ViewType = {
  type: CLOSED_TYPE,
  data: ["why", "reason", "open", "command", "args", "fill"],
  async load({ data, params }, { workspace }) {
    const texts = await workspace.get(Texts)?.translator(RUNTIME_TEXTS);
    const { command, title = command, message = "" } = params;
    const said = { command, title, message };
    const t = (key: keyof typeof RUNTIME_MESSAGES) =>
      texts ? texts(key, RUNTIME_MESSAGES[key], said) : fillParams(RUNTIME_MESSAGES[key], said);
    const reason = params.reason as Closed;
    data.why = reason;
    data.reason = t(`slot.${reason}`);
    if (reason === "asks" || reason === "failed") {
      // shown in the same place
      data.open = t(reason === "asks" ? "slot.show" : "slot.again");
      data.fill = params.fill;
      return;
    }
    // an answer kept from before is not had again by running its call
    const opens = !params.kept && !["empty", "unknown", "refused", "running"].includes(reason);
    data.open = opens ? t("slot.open") : "";
    data.command = command;
    data.args = params.args;
  },
  components: () => [{ id: "root", component: "ClosedView" }],
};

/** What a command answered, when its fragment contributes no view of it (`resultView`): a plain
 * table, or its properties (the page's `ResultView`). */
const RESULT_TYPE = "runtime/result";
const plainResult: ViewType = {
  type: RESULT_TYPE,
  icon: "table",
  data: ["title", "result"],
  async load({ data, params }) {
    data.title = params.title;
    data.result = params.result;
  },
  components: () => [{ id: "root", component: "ResultView" }],
};
/** A member's state of a view (`viewStateId`), read by their pages as they draw it. */
const STATE_TYPE = "runtime/view-state";
const stateView = (states: ViewStateStore): ViewType => ({
  type: STATE_TYPE,
  data: ["view", "state", "page"],
  async load({ data, params }) {
    const kept = states.get(String(params.user ?? ""), String(params.view));
    data.view = params.view;
    data.state = kept?.state ?? {};
    data.page = kept?.page ?? "";
  },
  components: () => [],
});
const OWN_TYPES: Record<string, ViewType> = {
  [CLOSED_TYPE]: closedView,
  [RESULT_TYPE]: plainResult,
};

/** Whether an answer is nothing to show. */
const isEmpty = (result: unknown): boolean =>
  result === undefined ||
  result === null ||
  (typeof result === "object" && !Object.keys(result).length);
/** Whether an answer only names the view its command opened. */
const isSurface = (result: unknown): boolean =>
  typeof result === "object" && "surfaceId" in (result as object);

const slotOf = ({ in: view, slot, order, one }: Filling): SurfaceTab["in"] => ({
  view,
  slot,
  order,
  ...(one ? { one } : {}),
});

/** What `user`'s run of a slot's own call goes by while it runs. */
const fillKey = ({ in: host, slot }: SlotTarget, user: string | undefined): string =>
  JSON.stringify([host, slot, user ?? null]);

const GONE = "The page that asked for this is no longer connected";

/** Who asked is unknown: no caller equals it. */
const UNKNOWN = Symbol("unknown");

/** The token each action was asked with, by its input (an object of that action's alone). */
const askers = new WeakMap<object, string | undefined | typeof UNKNOWN>();

/** The slots of a view of `type`: its own, and one for each thing fragments show in them, which is
 * a part of the view apart: it takes no room from what the view's own text shows. */
function slotsOf(type: ViewType | undefined, view: View): Readonly<Record<string, ViewSlot>> {
  const { slots } = type ?? {};
  const own = typeof slots === "function" ? slots(view) : slots;
  const { filled } = (view.data.surface ?? {}) as Partial<SurfaceTab>;
  if (!filled?.length) return own ?? {};
  return {
    ...Object.fromEntries(filled.map(({ name, call }) => [name, { call, part: name }])),
    ...own,
  };
}

/** What fragments show in the slots of `view`, as it is now. One that fails to say so shows
 * nothing: the view is another fragment's. */
async function filledIn(type: ViewType, view: View, scope: CommandScope): Promise<Filled[]> {
  const { slots } = type;
  const names = Object.keys((typeof slots === "function" ? slots(view) : slots) ?? {});
  const all = names.flatMap((slot) => scope.workspace.registry.fillings(slot));
  const filled = await Promise.all(
    all.map(async ({ slot, command, source, args: argsFor, titled }) => {
      try {
        const { id, params } = view;
        const args = await argsFor({ id, type: type.type, params }, scope);
        if (args === undefined) return [];
        // another name for other arguments: what they showed goes, and a page asks for the new
        const name = `${slot} ${source} ${command} ${hashOf(args)}`;
        return [{ slot, name, title: await titled(scope), call: { command, args } }];
      } catch (e) {
        console.error(`"${source}" fills slot "${slot}" of ${view.id}:`, e);
        return [];
      }
    }),
  );
  return filled.flat();
}

/** A fragment's view type as a declarative one: its actions get `scope`, its components valid
 * ids, its objects their tab (`/surface`), with where each is (`placed`). Made once per type
 * (`declared`, a hub's own), so the hub sees one object per type. */
function declarative(
  type: ViewType,
  declared: WeakMap<ViewType, DeclarativeType<CommandScope>>,
  placed: ReadonlyMap<string, Placed>,
  onLoaded: (id: string) => void,
  onFailed: (e: unknown, caller: string | undefined) => void,
  onUnread: (id: string, error: unknown) => void,
): DeclarativeType<CommandScope> {
  let out = declared.get(type);
  if (!out) {
    const actions = type.actions;
    const { title, icon } = type;
    const place = type.place && [type.place].flat();
    out = {
      ...type,
      data: [...new Set([...(type.data ?? []), "surface"])],
      async load(view, scope) {
        try {
          await type.load?.(view, scope);
        } catch (e) {
          onUnread(view.id, e);
          throw e;
        }
        // a type with neither leaves the tab's name to the page, whatever `title` its data holds
        const named = title !== undefined || icon !== undefined;
        const loaded = named && typeof view.data.title === "string" ? view.data.title : title;
        const at = placed.get(view.id);
        const filled = type.slots ? await filledIn(type, view, scope) : [];
        const places = [...(at?.place ? [at.place] : []), ...(place ?? [])];
        view.data.surface = {
          type: type.type,
          ...(loaded !== undefined ? { title: loaded } : {}),
          ...(icon !== undefined ? { icon } : {}),
          ...(places.length ? { place: places } : {}),
          ...(at?.filling ? { in: slotOf(at.filling) } : {}),
          ...(filled.length ? { filled } : {}),
          ...(at?.by ? { by: at.by } : {}),
        } satisfies SurfaceTab;
        onLoaded(view.id);
      },
      components: (view) => identifiers(type.components(view).flat()),
      actions:
        actions &&
        Object.fromEntries(
          Object.entries(actions).map(([name, run]) => [
            name,
            ({ context, ...rest }) => {
              // it waited its turn: the id it came under may be another connection's by now
              if (askers.has(rest.input) && askers.get(rest.input) !== context.caller)
                throw new Error(GONE);
              const done = run({ ...rest, scope: context });
              // the page says it; who ran it finds it again in their list
              Promise.resolve(done).catch((e) => onFailed(e, context.caller));
              return done;
            },
          ]),
        ),
    };
    declared.set(type, out);
  }
  return out;
}

/** Whom a view object is for: the member its `params.user` names (a view opened per principal:
 * fsm-process, chat, wiki), or undefined for a view every connection shares. */
export function audienceOf(object: { params?: unknown }): string | undefined {
  const params = object.params as Json | undefined;
  return typeof params?.user === "string" ? params.user : undefined;
}

/** The live connections' tokens by client id (connection -> its token). Several connections may
 * hold one id (a page reconnecting before its old socket is seen closed); each is removed by
 * itself when it stops. */
type Tokens = Map<string, Map<object, string | undefined>>;

/** The caller of an action by `client`: the token its live connections hold. "app" and an
 * in-process connection have none: the runtime's own work. An action waits its turn behind the
 * view's earlier work, so its page may be gone by then: it is refused, as it has no caller left.
 * Different tokens under one id (a page reconnecting with a refreshed token before its old
 * socket closes, a member logged in twice under one claimed id) refuse the action: it never runs
 * with no caller, as the runtime, nor with one connection's token lent to another
 * (statewalker-platform#325). Looked up when the action is asked and again when its turn comes:
 * another token by then refuses it too (`askers`). */
function callerOf(
  tokens: Tokens,
  live: ReadonlyMap<string, Set<object>>,
  client: string,
): string | undefined {
  if (client !== "app" && !live.get(client)?.size) throw new Error(GONE);
  const held = new Set(tokens.get(client)?.values());
  if (held.size > 1)
    throw new Error("This page's connection is ambiguous (more than one sign-in): reload the page");
  return [...held][0];
}

/** The id a client's page claimed: its client id without the user the hub put before it. The
 * runtime's own acts ("app") come from no page. */
const pageOf = (client: string, user: string | undefined): string | undefined =>
  client === "app" ? undefined : user === undefined ? client : client.slice(user.length + 1);

export class RuntimeViews extends DeclarativeViews<CommandScope> {
  /** The subscriber connections served now. */
  connections = 0;
  /** Called when a connection is served or stops (`members()` may have changed). */
  onServed?: () => void;
  /** The member each live connection was served as, and whether it only reads (none: an
   * in-process connection). */
  readonly #served = new Map<
    object,
    { user: string; readOnly: boolean; token?: string } | undefined
  >();
  /** The connections that only read (a user given "read" on the runtime), by client id. */
  readonly #readOnly: Set<string>;
  readonly #tokens: Tokens;
  /** The user of each client id an authenticated connection claimed. An id missing here is the
   * runtime's own (an in-process connection, or "app"). */
  readonly #users: Map<string, string>;
  /** The live connections under each client id, authenticated or not: its connection views go
   * with the last one. */
  readonly #clients: Map<string, Set<object>>;
  /** The fragments' view types, looked up live. */
  readonly #types: (type: string) => ViewType | undefined;
  /** How many actions run or wait their turn, and who waits for the last of them. */
  #acting = 0;
  readonly #idle: (() => void)[] = [];
  /** The objects typed changes reload when this turn ends: one reload however many changes. */
  #pending: Set<string> | undefined;
  /** The objects a change's reload runs on now, and those a change came to meanwhile. */
  readonly #reloading = new Set<string>();
  readonly #again = new Set<string>();
  /** Where the views are that a call placed, by id: those in slots are in `#slots` too. */
  readonly #placed: Map<string, Placed>;
  readonly #slots = new Slots();
  readonly #states: ViewStateStore;

  /** `states`: where the members' states of their views are kept (default: in memory). */
  constructor(
    types: (type: string) => ViewType | undefined,
    scope: CommandScope,
    states = new ViewStateStore(memoryKv()),
  ) {
    const own: Record<string, ViewType> = { ...OWN_TYPES, [STATE_TYPE]: stateView(states) };
    const readOnly = new Set<string>();
    const tokens: Tokens = new Map();
    const users = new Map<string, string>();
    const clients = new Map<string, Set<object>>();
    const placed = new Map<string, Placed>();
    const declared = new WeakMap<ViewType, DeclarativeType<CommandScope>>();
    super({
      // Looked up live: the types come and go with the runtime's fragments.
      types: (name) => {
        const type = Object.hasOwn(own, name) ? own[name] : types(name);
        if (!type) return undefined;
        const failed = (e: unknown, caller: string | undefined) => this.failed(e, caller);
        const unread = (id: string, error: unknown) => {
          if (this.#unsaved.has(id)) this.#failures.set(id, error);
        };
        return declarative(type, declared, placed, (id) => this.#loaded(id), failed, unread);
      },
      context: scope,
      // View objects are shared, so an action acts for the connection that ran it.
      actionContext: (by) =>
        withCaller(scope, callerOf(tokens, clients, by), undefined, pageOf(by, users.get(by))),
      readOnly: (clientId) => readOnly.has(clientId),
    });
    this.#readOnly = readOnly;
    this.#tokens = tokens;
    this.#users = users;
    this.#clients = clients;
    this.#types = types;
    this.#placed = placed;
    this.#states = states;
    // what is in a view's slots goes with it
    this.hub.subscribe((event) => {
      if (event.kind !== "removed") return;
      this.#forgetPlace(event.id);
      for (const id of this.#slots.in(event.id)) this.hub.remove(id);
    });
    // a text several people write in place: a write over someone else's change is refused, and the
    // page merges the two (`draftText`)
    const publish = this.hub.publish.bind(this.hub);
    this.hub.publish = (object) => {
      for (const name of types(object.type)?.texts ?? []) {
        const field = object.fields[name] as { policy: string } | undefined;
        if (field) field.policy = "versioned";
      }
      return publish(object);
    };
    const run = this.hub.run.bind(this.hub);
    this.hub.run = async (r) => {
      const input = { ...r.input };
      try {
        askers.set(input, callerOf(tokens, clients, r.by));
      } catch {
        // refused at its turn; the hub's own `close` needs no caller and goes on
        askers.set(input, UNKNOWN);
      }
      this.#acting++;
      try {
        return await run({ ...r, input });
      } finally {
        if (--this.#acting === 0) for (const done of this.#idle.splice(0)) done();
      }
    };
    // A member's view reaches only that member (and the runtime's own connections): it is never
    // sent to another member, and their writes and actions on it are refused as for a view that
    // does not exist (webrun-views' `canSee`; DeclarativeViews takes no option for it).
    // A connection view stays its connection's alone (webrun-views' own `canSee`).
    const theirs = this.hub.access.canSee;
    this.hub.access.canSee = (clientId, object) => {
      if (theirs && !theirs(clientId, object)) return false;
      // a view in a slot is seen by whoever sees the view it is in
      const filling = this.#slots.get(object.id);
      if (filling) {
        const host = this.hub.get(filling.in);
        if (!host || !this.hub.access.canSee?.(clientId, host)) return false;
      }
      const audience = audienceOf(object as { params?: unknown });
      if (audience === undefined) return true;
      const user = this.#users.get(clientId);
      return user === undefined || user === audience;
    };
    // A member who only reads runs no action but those its type lets readers run, on a view of
    // their own; never on a view others share.
    const runs = this.hub.access.canRun;
    this.hub.access.canRun = (clientId, object, action) => {
      if (!runs || runs(clientId, object, action)) return true;
      const user = this.#users.get(clientId);
      return (
        user !== undefined &&
        user === audienceOf(object as { params?: unknown }) &&
        !!types(object.type)?.readerActions?.includes(action)
      );
    };
  }

  /** Whether a view's action runs, or waits its turn. */
  get acting(): boolean {
    return this.#acting > 0;
  }

  /** Once no action runs: what each of them changed is in the views, stored and sent. */
  async idle(): Promise<void> {
    while (this.#acting) await new Promise<void>((resolve) => this.#idle.push(resolve));
  }

  // ---- what pages keep of the views they draw ----------------------------------------------

  /** `ViewsApi.keepState`, for `user` (none: where nobody signs in). */
  async keepState(
    view: string,
    state: ViewState,
    user: string | undefined,
    page?: string,
  ): Promise<boolean> {
    const gone = this.#states.put(user ?? "", view, state, page);
    if (!gone) return false;
    for (const each of gone) this.hub.remove(viewStateId(user ?? "", each));
    const id = viewStateId(user ?? "", view);
    if (this.hub.get(id)) await this.reload(id);
    // a page that closes tells its last after its connection ended: nobody is there to see it
    else if (this.#here(user)) await this.#openState(view, user);
    return true;
  }

  /** `ViewsApi.openStates`, for `user`. */
  openStates(user: string | undefined): Promise<string[]> {
    const views = this.#states.views(user ?? "");
    return Promise.all(views.map((view) => this.#openState(view, user)));
  }

  /** `ViewsApi.moveStates`. */
  async moveStates(from: string, to: string): Promise<void> {
    for (const name of this.#states.moved(from, to)) {
      const user = name || undefined;
      this.hub.remove(viewStateId(name, from));
      if (this.#here(user)) await this.#openState(to, user);
    }
  }

  #openState(view: string, user: string | undefined): Promise<string> {
    const params = { view, ...(user === undefined ? {} : { user }) };
    return this.open({ id: viewStateId(user ?? "", view), type: STATE_TYPE, params });
  }

  /** Whether a page of `user`'s is connected (none: any). */
  #here(user: string | undefined): boolean {
    if (user === undefined) return this.connections > 0;
    return [...this.#served.values()].some((who) => who?.user === user);
  }

  // ---- slots ------------------------------------------------------------------------------

  #forgetPlace(id: string): void {
    this.#placed.delete(id);
    this.#slots.delete(id);
  }

  #place(id: string, at: Placed): void {
    this.#placed.set(id, at);
    if (at.filling) this.#slots.set(id, at.filling);
  }

  /** The slot `target` names, when its view is open and `user` (none: the runtime) sees it. */
  #slot({ in: host, slot }: SlotTarget, user: string | undefined): ViewSlot | undefined {
    const view = this.get(host);
    if (!view) return undefined;
    for (let at: string | undefined = host; at !== undefined; at = this.#slots.get(at)?.in) {
      const audience = audienceOf(this.hub.get(at) as { params?: unknown });
      if (user !== undefined && audience !== undefined && audience !== user) return undefined;
    }
    return this.#slotsOf(host)(slot);
  }

  /** The slots of the open view `host`, by name. */
  #slotsOf(host: string): (slot: string) => ViewSlot | undefined {
    const view = this.get(host);
    const known = new Map(Object.entries(view ? slotsOf(this.#types(view.type), view) : {}));
    return (slot) => known.get(slot);
  }

  /** `ViewsApi.admit`, for `user` (none: the runtime's own work): the place of a call that asks for
   * `target`, run by a call at `at`. A slot that is not there leaves the call no target. */
  async admit(
    target: ViewTarget,
    { command, args, title, kept }: ShownCall,
    user: string | undefined,
    at: CallPlace = {},
  ): Promise<AdmittedPlace | undefined> {
    const outer = at.within instanceof Within ? at.within : undefined;
    // this run's own: known by it as the one that opened a view (`openAt`)
    target = { ...target };
    const show = (within?: Within) => (result: unknown) =>
      this.#showResult({ command, args, title }, result, { target, within }, user);
    if (!isSlotTarget(target)) return { target, within: outer, show: show(outer) };
    // what is not shown, or no more, fills nothing in its turn
    if (this.#slots.get(target.in)?.closed || this.#left(target.in)) return undefined;
    const slot = this.#slot(target, user);
    // the text changed since its slot was asked for: there is nowhere to show this
    if (!slot && this.#filled.has(fillKey(target, user))) return undefined;
    const above = slot && this.#slots.chain(target.in, (id) => this.#keyOf(id));
    const chain = new Set([...(outer?.chain ?? []), ...(above?.keys ?? [])]);
    const depth = Math.max(outer?.depth ?? 0, above?.depth ?? 0) + 1;
    const within = this.#run({ command, args }, user, chain, depth);
    const { call } = within;
    const closed: Closed | undefined = chain.has(call.key)
      ? "repeated"
      : depth > MAX_DEPTH
        ? "deep"
        : slot && this.#noRoom(target, slot, within)
          ? "full"
          : undefined;
    if (!closed) {
      if (!slot) return { within };
      this.#running.set(within, target);
      const end = () => {
        this.#running.delete(within);
        this.#settle(target, within);
      };
      return { target, within, show: show(within), end };
    }
    if (slot) {
      await this.#close(target, slot, within, closed, { kept });
      this.#settle(target, within);
    }
    return undefined;
  }

  /** The place of a new run of `command`, in what `chain` names. */
  #run(
    { command, args }: Pick<ShownCall, "command" | "args">,
    user: string | undefined,
    chain: ReadonlySet<string> = new Set(),
    depth = 1,
  ): Within {
    const key = callKey(command, args);
    const call = { command, args, key };
    return new Within(call, new Set([...chain, key]), depth, user, this.#slots.next());
  }

  /** `ViewsApi.fill`, for `user`. `known` looks a command up; `run` runs a call at the target, as
   * them. */
  async fill(
    { slot: name, in: host }: SlotTarget,
    user: string | undefined,
    {
      go = false,
      sees = () => true,
      known,
      run,
    }: {
      go?: boolean;
      /** Whether they may see view `id`. */
      sees?: (id: string) => boolean;
      known: (
        command: string,
      ) => Partial<Pick<Command, "title" | "access" | "embed" | "embedIn">> | undefined;
      run: (command: string, args: unknown, target: SlotTarget) => Promise<unknown>;
    },
  ): Promise<boolean> {
    const target = { slot: name, in: host };
    const slot = this.#slot(target, user);
    if (!slot?.call) return false;
    this.#prune(host);
    const { command } = slot.call;
    const { embedIn } = known(command) ?? {};
    const file = embedIn && this.get(host)?.params.uri;
    // named whole: the same call in another file is another one, and so is what its link opens
    const args = file ? { [embedIn]: file, ...(slot.call.args as object) } : slot.call.args;
    /** What they see there; not that it runs, which a runtime that slept leaves behind. */
    const there = () =>
      this.#slots.in(host, name).flatMap((id) => {
        const filling = this.#slots.get(id);
        const theirs = filling?.user === undefined || filling.user === user;
        const view = theirs && sees(id) ? this.hub.get(id) : undefined;
        return view && this.get(id)?.params.reason !== "running" ? [filling] : [];
      });
    // another page of theirs may be asking too, or a second click
    const key = fillKey(target, user);
    if (this.#filled.has(key) || (!go && there().length)) return true;
    const title = known(command)?.title ?? command;
    const say = async (reason: Closed, message?: string) => {
      const now = this.#slot(target, user);
      if (!now) return;
      const within = this.#run({ command, args }, user);
      await this.#close(target, now, within, reason, { title, message, fill: target });
      this.#settle(target, within);
    };
    const { access, embed } = known(command) ?? {};
    const why: Closed | undefined = !access
      ? "unknown"
      : access !== "read" || !embed
        ? "refused"
        : embed === "once-asked" && !go
          ? "asks"
          : undefined;
    this.#filled.add(key);
    try {
      if (why) await say(why);
      else {
        // in the place of a line; a view stays until the new one comes
        if (go && there().every((filling) => filling?.closed)) await say("running");
        await run(command, args, target);
        if (!there().length) await say("empty");
      }
    } catch (e) {
      await say("failed", String((e as Error)?.message ?? e));
    } finally {
      this.#filled.delete(key);
      this.#prune(host);
    }
    return true;
  }
  /** The slots whose own call runs now, by their view, name and member. */
  readonly #filled = new Set<string>();

  /** View `host` loaded, again perhaps: what had nothing to show in its slots may have now. No line
   * says so to its reader where a fragment put it (`filling()`), so its page asks again. */
  #loaded(host: string): void {
    for (const id of this.#slots.in(host)) {
      const { filled } = (this.get(host)?.data.surface ?? {}) as Partial<SurfaceTab>;
      const { slot, closed } = this.#slots.get(id) as Filling;
      if (closed && filled?.some(({ name }) => name === slot))
        if (this.get(id)?.params.reason === "empty") this.hub.remove(id);
    }
  }

  /** Closes what is in the slots `host` no longer has: its text names other calls now. */
  #prune(host: string): void {
    const view = this.get(host);
    if (!view) return;
    const has = slotsOf(this.#types(view.type), view);
    for (const id of this.#slots.in(host))
      if (!Object.hasOwn(has, this.#slots.get(id)?.slot ?? "")) this.hub.remove(id);
  }

  /** `ViewsApi.show`, for `user`: shows what a call run before answered. */
  async show(
    call: ShownCall,
    result: unknown,
    target: ViewTarget,
    user: string | undefined,
    at?: CallPlace,
  ): Promise<string | undefined> {
    const place = await this.admit(target, { ...call, kept: true }, user, at);
    try {
      // with no target, its slot is not there
      return place?.target && (await this.#showResult(call, result, place, user));
    } finally {
      place?.end?.();
    }
  }

  /** The targets of the runs that opened a view: their answer is not drawn too. */
  readonly #openedAt = new WeakSet<ViewTarget>();

  /** Shows what a call at `place` answered, unless it opened a view itself. Returns the view's id. */
  async #showResult(
    call: ShownCall,
    result: unknown,
    place: CallPlace,
    user: string | undefined,
  ): Promise<string | undefined> {
    const { target, within } = place;
    if (!target || this.#openedAt.has(target)) return undefined;
    const large = !isEmpty(result) && JSON.stringify(result).length > MAX_RESULT;
    if (isSlotTarget(target)) {
      const slot = this.#slot(target, user);
      // the view it is in closed while it ran
      if (!slot || !(within instanceof Within)) return undefined;
      if (isEmpty(result)) this.#empty(target, slot, within);
      if (large) return this.#close(target, slot, within, "large", { kept: true });
    }
    if (large || isEmpty(result) || isSurface(result)) return undefined;
    const { command, args } = call;
    const own = resultType(command);
    const theirs = user === undefined ? {} : { user };
    return this.openAt(
      this.#types(own)
        ? { id: resultId(call, result, user), type: own, params: { args, result, ...theirs } }
        : {
            id: resultId(call, result, user),
            type: RESULT_TYPE,
            params: { title: call.title ?? command, result, ...theirs },
          },
      place,
    );
  }

  /** Whether a call can show nothing more in `target`: not where it shows something already. */
  #noRoom(target: SlotTarget, slot: ViewSlot, within: Within): boolean {
    const { user } = within;
    const { key } = within.call;
    const here = this.#slots.in(target.in, target.slot);
    if (here.some((id) => this.#slots.get(id)?.call === key)) return false;
    return this.#full(target, user, this.#before(target, slot, within));
  }

  /** What earlier runs showed in `target` that this one's view takes the place of. Whom that is for
   * is known once it opens: here, for the caller or for all. */
  #before(target: SlotTarget, slot: ViewSlot, within: Within): string[] {
    const { call, user } = within;
    const given = this.#filling(target, slot, within, { call: call.key, view: "", of: "" });
    return [given, { ...given, ...(user === undefined ? {} : { user }) }].flatMap((f) =>
      this.#slots.replaced("", f, user),
    );
  }

  /** The runs going on in slots. */
  readonly #running = new Map<Within, SlotTarget>();
  /** Those a later run came before that has nothing to show: they show nothing either. */
  readonly #overtaken = new WeakSet<Within>();

  /** The run at `within` has nothing to show: what stood in its place for its caller goes. What
   * everyone sees stays: it answered nothing to them. */
  #empty(target: SlotTarget, slot: ViewSlot, within: Within): void {
    const { call, user, run } = within;
    for (const id of this.#before(target, slot, within))
      if (this.#slots.get(id)?.user === user) this.hub.remove(id);
    for (const [other, at] of this.#running)
      if (
        other.run < run &&
        other.user === user &&
        at.in === target.in &&
        at.slot === target.slot &&
        (!slot.many || other.call.key === call.key)
      )
        this.#overtaken.add(other);
  }

  /** Whether `id` was a view in a slot, and went (another took its place). */
  #left(id: string): boolean {
    return isFillingId(id) && !this.hub.get(id);
  }

  #keyOf(id: string): string | undefined {
    const view = this.get(id);
    return view && viewKey(view);
  }

  /** Whether the outermost view of `target` holds all it may, beside those `except`; where it counts
   * its parts apart (`ViewSlot.part`), whether the part `target` is in does. */
  #full(target: SlotTarget, user: string | undefined, except: readonly string[]): boolean {
    const top = this.#slots.outermostSlot(target);
    // a text shown in it may have changed, and its page asked for nothing since
    for (const host of this.#slots.hostsUnder(top.in)) this.#prune(host);
    const slots = this.#slotsOf(top.in);
    const part = (at: SlotTarget) => slots(at.slot)?.part;
    const here = part(top);
    const elsewhere = (id: string, f: Filling) =>
      except.includes(id) || part(this.#slots.outermostSlot(f)) !== here;
    return this.#slots.count(top.in, user, elsewhere) >= MAX_FILLINGS;
  }

  /** What the run at `within` shows in `target`, as the hub keeps it. */
  #filling(
    { slot, in: host }: SlotTarget,
    { many, call }: ViewSlot,
    { run }: Within,
    shown: Pick<Filling, "call" | "view" | "of" | "user">,
  ): Filling {
    return {
      slot,
      in: host,
      run,
      order: run,
      ...(many ? {} : { one: true }),
      ...(call ? { own: true } : {}),
      ...shown,
    };
  }

  /** Puts a link in the slot in the place of what `within`'s call would show; returns its id. */
  async #close(
    target: SlotTarget,
    slot: ViewSlot,
    within: Within,
    reason: Closed,
    more: { kept?: boolean; title?: string; message?: string; fill?: SlotTarget } = {},
  ): Promise<string> {
    const { call, user } = within;
    const key = reason === "full" ? FULL : call.key;
    // a slot's own call may say one thing after another: each is a view of its own, for an open one
    // keeps the params it has
    const says = more.fill ? ` ${reason} ${more.message ?? ""}` : "";
    const id = fillingId(target, `${key} ${user ?? ""}${says}`, CLOSED_TYPE);
    const { command, args } = call;
    return this.#show(
      {
        id,
        type: CLOSED_TYPE,
        params: {
          reason,
          command,
          ...more,
          ...(more.kept || more.fill ? {} : { args }),
          ...(user === undefined ? {} : { user }),
        },
      },
      {
        ...this.#filling(target, slot, within, {
          call: key,
          view: key,
          of: id,
          ...(user === undefined ? {} : { user }),
        }),
        closed: true,
      },
    );
  }

  /** `open` at the place of the call that opens it (`ViewsApi.open`). */
  async openAt(ref: ViewRef, { target, within, by }: CallPlace = {}): Promise<string> {
    if (target) this.#openedAt.add(target);
    if (!target || this.#shared(ref)) return this.#openBy(ref, by);
    if (!isSlotTarget(target)) {
      if (!this.hub.get(ref.id)) this.#placed.set(ref.id, { place: target });
      return this.#openBy(ref, by);
    }
    const user = within instanceof Within ? within.user : undefined;
    const slot = this.#slot(target, user);
    const view = viewKey(ref);
    if (this.#left(target.in)) return fillingId(target, view, ref.id);
    // nor is a view opened by itself that only a text asked for, which no longer does
    if (!slot && this.#filled.has(fillKey(target, user))) return fillingId(target, view, ref.id);
    if (!(within instanceof Within) || !slot) return this.open(ref);
    if (within.chain.has(view)) return this.#close(target, slot, within, "repeated");
    const id = fillingId(target, view, ref.id);
    const audience = audienceOf(ref);
    const filling = this.#filling(target, slot, within, {
      call: within.call.key,
      view,
      of: ref.id,
      ...(audience === undefined ? {} : { user: audience }),
    });
    // one call may open several views, and calls admitted at once more than there is room for
    if (!this.#slots.get(id) && this.#full(target, user, this.#slots.replaced(id, filling, user)))
      return this.#close(target, slot, within, "full");
    return this.#show({ ...ref, id }, filling);
  }

  /** Whether a command opens a view that a place may hold (`Application.places`). */
  inPlace: (command: string) => boolean = () => false;
  /** Hears that an action failed, with its error and whose it was. */
  failed: (e: unknown, caller: string | undefined) => void = () => {};

  /** Opens `ref`, told to be one of the command `by` when a place of the application names that. */
  async #openBy(ref: ViewRef, by: string | undefined): Promise<string> {
    const { id } = ref;
    const before = this.#placed.get(id);
    if (!by || ref.client !== undefined || before?.by === by || !this.inPlace(by))
      return before ? this.#opened(ref) : this.open(ref);
    const again = !!this.hub.get(id);
    this.#placed.set(id, { ...before, by });
    await this.#opened(ref);
    // open already, its page has to hear of it; not awaited: its own action may be what runs this
    if (again) void this.reload(id);
    return id;
  }

  /** `ViewsApi.shown`: an open view is one of `command` when a place of the application names it. */
  shownBy(id: string, command: string): void {
    const before = this.#placed.get(id);
    if (before?.by === command || before?.filling || !this.hub.get(id) || !this.inPlace(command))
      return;
    this.#placed.set(id, { ...before, by: command });
    void this.reload(id);
  }

  /** Opens `ref` as `filling`; returns its id. What earlier runs showed there goes once this one
   * ends (`#settle`). */
  async #show(ref: ViewRef, filling: Filling): Promise<string> {
    const { id } = ref;
    const before = this.#slots.get(id);
    const again = !!this.hub.get(id);
    // a run that was slower than a later one that shows the same leaves it that one's
    const run = Math.max(before?.run ?? 0, filling.run);
    this.#place(id, {
      filling: { ...filling, run, order: filling.one ? run : (before?.order ?? filling.order) },
    });
    await this.#opened(ref);
    // the view it is in may have closed while it loaded
    if (!this.hub.get(filling.in)) this.hub.remove(id);
    // in a slot for one, the last shown comes over the others' (`SurfaceTab.in`); not awaited: an
    // action of this view may be what shows it again
    if (again && filling.one) void this.reload(id);
    return id;
  }

  /** A run ended: what it showed in `target` takes the place of what earlier runs did there, or
   * goes itself where a later run has shown its own meanwhile. */
  #settle(target: SlotTarget, within: Within): void {
    const { run, user } = within;
    const here = this.#slots.in(target.in, target.slot).filter((id) => this.hub.get(id));
    const filling = (id: string) => this.#slots.get(id) as Filling;
    const over = (id: string) => this.#slots.replaced(id, filling(id), user);
    const mine = here.filter((id) => filling(id).run === run);
    const later = here.filter((id) => filling(id).run > run);
    const gone = new Set([
      ...mine.flatMap(over),
      ...later.flatMap(over).filter((id) => mine.includes(id)),
      ...(this.#overtaken.has(within) ? mine.filter((id) => filling(id).user === user) : []),
    ]);
    for (const id of gone) this.hub.remove(id);
  }

  /** `open` of a view placed before: one that does not load leaves no place behind, unless another
   * call is opening it too. */
  async #opened(ref: ViewRef): Promise<string> {
    const { id } = ref;
    this.#opening.set(id, (this.#opening.get(id) ?? 0) + 1);
    try {
      return await this.open(ref);
    } finally {
      const others = (this.#opening.get(id) ?? 1) - 1;
      if (others) this.#opening.set(id, others);
      else {
        this.#opening.delete(id);
        if (!this.hub.get(id)) this.#forgetPlace(id);
      }
    }
  }
  /** How many calls are opening a placed view, by its id. */
  readonly #opening = new Map<string, number>();

  /** Whether a view opens where it always does, whatever the target: a file's editor, whose typing
   * two copies would each keep, and a connection's own state of a view. */
  #shared(ref: ViewRef): boolean {
    return ref.id.startsWith("editor:") || ref.client !== undefined;
  }

  override snapshot(): RuntimeSnapshot {
    let left = MAX_RESULTS_KEPT;
    // the last shown first
    const kept = super
      .snapshot()
      .reverse()
      .filter(({ id, params }) => {
        if (isViewStateId(id)) return false;
        if (!isResultId(id)) return true;
        const size = this.#sizeOf(id, params);
        if (size > left) return false;
        left -= size;
        return true;
      });
    return [
      ...kept.reverse().map((entry) => ({ ...entry, ...this.#placed.get(entry.id) })),
      ...[...this.#waiting.values(), ...this.#unsaved.values()].filter(
        ({ id }) => !this.hub.get(id),
      ),
    ];
  }

  /** How long the params of the views of answers are, as JSON, by their ids, which stand for them:
   * the snapshot is taken on every write. */
  readonly #sizes = new Map<string, number>();
  #sizeOf(id: string, params: unknown): number {
    let size = this.#sizes.get(id);
    if (size === undefined) {
      if (this.#sizes.size > 1000) this.#sizes.clear();
      size = JSON.stringify(params ?? {}).length;
      this.#sizes.set(id, size);
    }
    return size;
  }

  override async restore(snapshot: RuntimeSnapshot): Promise<void> {
    for (const { id, filling, place, by } of snapshot)
      if (filling || place || by)
        this.#place(id, {
          ...(filling ? { filling } : {}),
          ...(place ? { place } : {}),
          ...(by ? { by } : {}),
        });
    this.expect(snapshot);
    // (one that waits no more was opened, moved or deleted meanwhile)
    for (const { id } of snapshot)
      if (this.#unsaved.has(id)) await this.#comeBack(id);
      else await this.#openWaiting(id);
    // those that moved
    for (const id of [...this.#waiting.keys()]) await this.#openWaiting(id);
    // a view that no longer loads takes with it what it held
    for (const { id, filling } of snapshot)
      if (!this.hub.get(id)) this.#forgetPlace(id);
      else if (filling && !this.hub.get(filling.in)) this.hub.remove(id);
  }

  // ---- views that are not open again yet -----------------------------------------------------

  /** The views `restore` has not come to yet, as the snapshot had them, but for those in
   * `#unsaved`. */
  readonly #waiting = new Map<string, RuntimeSnapshot[number]>();
  /** Those whose file was moved or deleted. */
  readonly #departed = new WeakSet<RuntimeSnapshot[number]>();

  /** The views with unsaved typing that did not open since the hub came back, as the snapshot had
   * them, and why each did not load. */
  readonly #unsaved = new Map<string, RuntimeSnapshot[number]>();
  readonly #failures = new Map<string, unknown>();
  readonly #comingBack = new Map<string, Promise<void>>();

  /** The views of `snapshot`, which `restore` opens later: until then `snapshot()` has them too, and
   * one opened before has its unsaved typing already. */
  expect(snapshot: RuntimeSnapshot): void {
    for (const entry of snapshot) {
      if (this.#expected.has(entry)) continue;
      this.#expected.add(entry);
      (entry.unsaved && !entry.filling ? this.#unsaved : this.#waiting).set(entry.id, entry);
    }
  }
  /** The entries `expect` took, each once. */
  readonly #expected = new WeakSet<RuntimeSnapshot[number]>();

  /** Opens the view `id` if it waits; it is dropped when it does not load. */
  async #openWaiting(id: string): Promise<void> {
    const entry = this.#waiting.get(id);
    if (!entry) return;
    await super.restore([entry]);
    if (this.#departed.has(entry)) this.hub.remove(id);
    else this.#waiting.delete(id);
  }

  /** Opens the view `id` with its unsaved typing; it stays kept when it does not load. */
  #comeBack(id: string): Promise<void> {
    let coming = this.#comingBack.get(id);
    if (!coming) {
      coming = this.#bringBack(id).finally(() => this.#comingBack.delete(id));
      this.#comingBack.set(id, coming);
    }
    return coming;
  }

  async #bringBack(id: string): Promise<void> {
    const entry = this.#unsaved.get(id);
    if (!entry) return;
    const { place, by } = entry;
    if ((place || by) && !this.#placed.has(id))
      this.#place(id, { ...(place ? { place } : {}), ...(by ? { by } : {}) });
    this.#failures.delete(id);
    await super.restore([entry]);
    if (!this.hub.get(id)) return this.#forgetPlace(id);
    // its file was moved or deleted while it loaded
    if (this.#unsaved.get(id) !== entry) this.hub.remove(id);
    else this.#unsaved.delete(id);
  }

  /** `ViewsApi.moveUnsaved`. */
  moveUnsaved(from: string, to?: string): void {
    let changed = false;
    for (const views of [this.#unsaved, this.#waiting])
      for (const [id, entry] of [...views]) {
        const uri = entry.params?.uri;
        if (typeof uri !== "string" || !within(uri, from)) continue;
        // of the views with nothing unsaved only the editors follow their file
        if (views === this.#waiting && !id.startsWith("editor:")) continue;
        views.delete(id);
        this.#departed.add(entry);
        changed = true;
        if (to === undefined) continue;
        const at = to + uri.slice(from.length);
        const moved = { ...entry, id: id.replace(uri, at), params: { ...entry.params, uri: at } };
        views.set(moved.id, moved);
      }
    if (changed) for (const listener of [...this.#snapshotListeners]) listener();
  }

  /** Told of `moveUnsaved` too, which changes no open view. */
  override subscribeSnapshot(listener: () => void): () => void {
    this.#snapshotListeners.add(listener);
    const end = super.subscribeSnapshot(listener);
    return () => {
      this.#snapshotListeners.delete(listener);
      end();
    };
  }
  readonly #snapshotListeners = new Set<() => void>();

  /** The typing kept as `id` goes to the view `ref` opens now, as the one it was made in is no more
   * (its fragment was removed); false when that one has other fields. */
  #handOver(ref: ViewRef): boolean {
    const entry = this.#unsaved.get(ref.id);
    const type = this.#types(ref.type);
    const fields = new Set(type?.autosave ? type.fields : []);
    if (!entry || !Object.keys(entry.fields).every((name) => fields.has(name))) return false;
    this.#unsaved.set(ref.id, { ...entry, type: ref.type, params: ref.params ?? {} });
    return true;
  }

  /** Whoever opens a view whose unsaved typing is kept gets it with that typing, or not at all: a
   * view opened without it would take its place. */
  override async open(ref: ViewRef, fields?: Json): Promise<string> {
    const kept = this.#unsaved.get(ref.id);
    if (kept && (this.#types(kept.type) || this.#handOver(ref))) {
      await this.#comeBack(ref.id);
      if (!this.hub.get(ref.id))
        throw this.#failures.get(ref.id) ?? new Error(`View "${ref.id}" does not open`);
      return ref.id;
    }
    const id = await super.open(ref, fields);
    // `restore` has nothing left to do for it, closed again or not
    this.#waiting.delete(id);
    return id;
  }

  override async resourceChanged(uri: string): Promise<void> {
    for (const [id, { params }] of this.#unsaved) {
      const own = params?.uri;
      // nobody waits for it: its storage may ask for a password first
      if (typeof own === "string" && within(own, uri)) void this.#comeBack(id);
    }
    await super.resourceChanged(uri);
  }

  /** View `id` and its copies in slots: those with its params, or all while it is not open itself. */
  #everywhere(id: string): string[] {
    return [id, ...this.#slots.copies(id, this.#keyOf(id))];
  }

  /** The views `id` is in, from the nearest out. */
  hostsOf(id: string): string[] {
    return this.#slots.hosts(id);
  }

  /** `ViewsApi.reload`: the view, and its copies in slots. */
  async reloadAll(id: string): Promise<void> {
    await Promise.all(this.#everywhere(id).map((each) => this.reload(each)));
  }

  /** Writes fields as the app; the reload that follows is not awaited (see ViewsApi.update). */
  update(id: string, fields: Json, { copies = false }: { copies?: boolean } = {}): void {
    for (const each of copies ? this.#everywhere(id) : [id]) this.#update(each, fields);
  }

  #update(id: string, fields: Json): void {
    // a link stands there for the view the call would have opened
    if (!this.hub.get(id) || this.#slots.get(id)?.closed) return;
    for (const [field, value] of Object.entries(fields))
      this.hub.write({ id, field, value: value ?? null, by: "app" });
    void this.reload(id);
  }

  /** The live connections that see a view of `user`'s (`audienceOf`): that member's own, a reader's
   * too (a type says what they may do on a view of theirs, `readerActions`: the dialogs they
   * answer), and the in-process ones. Without `user`: every live connection. */
  connectionsOf(user?: string): number {
    if (user === undefined) return this.connections;
    let n = 0;
    for (const who of this.#served.values()) if (who === undefined || who.user === user) n++;
    return n;
  }

  /** Whether a live connection claimed the id `page`, as `user`. */
  serves(page: string, user?: string): boolean {
    return this.#clients.has(user === undefined ? page : `${user}/${page}`);
  }

  /** The members served now, each with the tokens their live connections hold (a connection
   * with none is left out of `callers`). */
  members(): { user: string; callers: string[] }[] {
    const out = new Map<string, Set<string>>();
    for (const who of this.#served.values()) {
      if (!who) continue;
      const callers = out.get(who.user) ?? new Set<string>();
      if (who.token) callers.add(who.token);
      out.set(who.user, callers);
    }
    return [...out].map(([user, callers]) => ({ user, callers: [...callers] }));
  }

  list(): string[] {
    // what a page keeps of a view is no view to anyone else
    return this.hub.list().flatMap(({ id }) => (isViewStateId(id) ? [] : [id]));
  }

  /** A typed change was announced (`Workspace.publish`): every open object whose type declares
   * it (`ViewType.on`), and whose type's filter of it, if any, picks it by `payload` and its
   * params (`reloadsOn`), reloads once when this turn's synchronous work ends, however many changes
   * came. Changes that arrive while its reload runs (a command's later awaited steps) reload it
   * once more after that reload, not once each. Returns the ids it scheduled. */
  changed(change: string, payload?: unknown): string[] {
    const hit = this.hub
      .list()
      .filter((o) =>
        // a filter of its type picks by the change's payload and the object's params
        reloadsOn(this.#types(o.type)?.on, change, payload, () => this.get(o.id)?.params ?? {}),
      )
      .map((o) => o.id);
    if (!hit.length) return hit;
    if (!this.#pending) {
      const pending = new Set<string>();
      this.#pending = pending;
      // a microtask, not a timer: the reload starts while the object that heard the change is
      // still running, never after its host closed it
      queueMicrotask(() => {
        this.#pending = undefined;
        for (const id of pending) this.#reloadOnce(id);
      });
    }
    for (const id of hit) this.#pending.add(id);
    return hit;
  }

  /** Reloads `id` for a change, or, while a change's reload of it runs, once more after it. */
  #reloadOnce(id: string): void {
    if (this.#reloading.has(id)) {
      this.#again.add(id);
      return;
    }
    if (!this.hub.get(id)) return; // closed meanwhile: nothing to show
    this.#reloading.add(id);
    void this.reload(id)
      .catch(() => {
        // a failing load keeps what the object showed
      })
      .finally(() => {
        this.#reloading.delete(id);
        if (this.#again.delete(id)) this.#reloadOnce(id);
      });
  }

  #forget(client: string, connection: object) {
    const held = this.#tokens.get(client);
    held?.delete(connection);
    if (held && !held.size) {
      this.#tokens.delete(client);
      this.#users.delete(client);
    }
    const live = this.#clients.get(client);
    live?.delete(connection);
    if (live && !live.size) {
      this.#clients.delete(client);
      this.disconnected(client);
    }
  }

  /** `connection` claimed `client`: kept until it ends or says another hello. */
  #claim(client: string, connection: object) {
    const live = this.#clients.get(client) ?? new Set<object>();
    live.add(connection);
    this.#clients.set(client, live);
  }

  /** Serves the hub to one subscriber connection (webrun-views' server stub). `as`: the
   * authenticated user, whose client ids are "<user>/<claimed id>"; `readOnly`: they only read;
   * `token`: theirs, kept on the server for their actions (`CommandScope.caller`). */
  serve(port: Port, as?: { user: string; readOnly: boolean; token?: string }): () => void {
    this.connections++;
    const connection = {}; // this connection, as the key of its token under each id it claims
    this.#served.set(
      connection,
      as && {
        user: as.user,
        readOnly: as.readOnly,
        ...(as.token ? { token: as.token } : {}),
      },
    );
    this.onServed?.();
    const ids = new Set<string>(); // the client id it claimed
    const stop = serve(this.hub, port, {
      clientId: (claimed) => {
        // the runtime's own connection (in process) keeps the id it claims
        const id = as ? `${as.user}/${claimed}` : claimed;
        // a new hello moves it (a hello again under the same id keeps its connection views)
        for (const other of ids) if (other !== id) this.#forget(other, connection);
        ids.clear();
        ids.add(id);
        this.#claim(id, connection);
        if (!as) return id;
        if (as.readOnly) this.#readOnly.add(id);
        else this.#readOnly.delete(id);
        this.#users.set(id, as.user);
        const held = this.#tokens.get(id) ?? new Map<object, string | undefined>();
        held.set(connection, as.token);
        this.#tokens.set(id, held);
        return id;
      },
    });
    let stopped = false;
    return () => {
      if (!stopped) this.connections--;
      if (!stopped) for (const id of ids) this.#forget(id, connection);
      if (this.#served.delete(connection)) this.onServed?.();
      if (!stopped && !this.#here(as?.user))
        for (const { id, params } of this.hub.list() as unknown as View[])
          if (isViewStateId(id) && audienceOf({ params }) === as?.user) this.hub.remove(id);
      stopped = true;
      stop();
    };
  }
}

export { type Port, socketPort } from "./page-protocol.js";
