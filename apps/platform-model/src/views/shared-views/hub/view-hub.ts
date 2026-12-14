// COPIED from statewalker-shared packages/shared-views/src/hub/view-hub.ts at 9dc9573 (NOTES.md §13).
import { continuousProblem, draftProblem, submitProblem } from "../objects/schema.ts";
import { type Field, type JsonObject, ViewObject } from "../objects/view-object.ts";
import type { ViewTypes } from "../objects/view-type.ts";

/** A change of the hub, numbered by its one sequence. */
export type ViewHubEvent =
  | { seq: number; kind: "published"; id: string }
  | {
      seq: number;
      kind: "field";
      id: string;
      field: string;
      value: unknown;
      by: string;
      /** The writer's session, when the write named one. */
      session?: string;
    }
  | { seq: number; kind: "removed"; id: string };

/** Why a write was refused (the profile's refusal codes):
 * - `gone`: no such object (or one its writer may not see), or no such action;
 * - `not-writable`: no such field (or one its writer may not write);
 * - `invalid`: the value does not fit the field's schema;
 * - `stale`: changed by someone else since the version its writer saw (versioned fields and
 *   actions);
 * - `disabled`: the action is not enabled;
 * - `unhandled`: no handler runs the action. */
export type Refusal = "stale" | "invalid" | "not-writable" | "gone" | "disabled" | "unhandled";

/** A write's or a run's answer: the change's number, or why it was refused. */
export type Outcome =
  | { accepted: true; seq: number; duplicate?: boolean }
  | { accepted: false; refusal: Refusal; detail?: string };

/** A write of one field's whole value. */
export interface FieldWrite {
  /** The object's id. */
  id: string;
  field: string;
  value: unknown;
  /** Who writes: a client id. */
  by: string;
  /** The writer's session and its increasing number for this write in it (the wire's call id
   * `<session>-<n>`): a write re-sent with a number at or below the last applied one is answered
   * `duplicate` and not applied again. */
  session?: string;
  writeId?: number;
  /** The object version the writer saw: a write to a versioned field is refused `stale` when
   * someone else changed the object after it. Without one (the app's own writes), not checked. */
  base?: number;
  /** The write this one derives from (an app's reaction to a subscriber's write): the stale check
   * counts it as that writer's own change, so it never makes that writer's next write or submit
   * stale. */
  cause?: { by: string; session?: string };
  /** A subscriber's write: to a versioned field it needs a `base`, or it is refused `stale` (once
   * access and the field are checked). */
  requireBase?: boolean;
}

/** A run of an object's action. */
export interface ActionRun {
  /** The object's id. */
  id: string;
  action: string;
  /** Who runs it: a client id. */
  by: string;
  /** The runner's session: its own changes since `base` do not make the run stale. */
  session?: string;
  /** The object version the runner saw: the run is refused `stale` when someone else changed the
   * object after it. Without one (the app's own runs), not checked. */
  base?: number;
  /** What the action event carried besides its base. */
  input?: JsonObject;
  /** A subscriber's run: a submit needs a `base`, or it is refused `stale` (once access, the
   * action, its enabling and its handler are checked). */
  requireBase?: boolean;
}

/** What an action's handler gets. */
export interface ActionContext {
  hub: ViewHub;
  object: ViewObject;
  input: JsonObject;
  by: string;
}

/** Runs an action; returns nothing when done, or why it refuses. */
export type ActionHandler = (
  context: ActionContext,
) => ActionRefusal | undefined | Promise<ActionRefusal | undefined>;

/** A handler's refusal. */
export interface ActionRefusal {
  refusal: "invalid" | "stale";
  detail?: string;
}

/** The change log keeps at most this many entries ... */
const CHANGE_LOG_MAX_ENTRIES = 1000;
/** ... and none older than this (15 minutes, by `Date.now`), whichever is reached first. */
const CHANGE_LOG_MAX_AGE_MS = 15 * 60 * 1000;

/** The format of `ViewHub.serialize`'s snapshot. */
const HUB_SNAPSHOT_FORMAT = "statewalker.shared-views.hub";
/** The snapshot format version this hub writes and reads. */
const HUB_SNAPSHOT_VERSION = 1;

/** One change in the hub's change log: an object published, or a field written. */
interface LogEntry {
  seq: number;
  /** When it was applied (`Date.now`). */
  time: number;
  /** The object's id. */
  id: string;
  kind: "published" | "field";
  /** Whose change it is for the stale check (`by`, `by#session`, or the write's cause). */
  owner: string;
  /** The writer session (`by#session`) and its write id, for duplicate re-sends. */
  writer?: string;
  writeId?: number;
}

interface Snapshot {
  format: string;
  formatVersion: number;
  seq: number;
  objects: JsonObject[];
  log: { floor: number; entries: LogEntry[] };
}

/**
 * Who sees and writes what, asked per subscriber (its `hello.clientId`) and per writer (a write's
 * `by`). A missing check allows: without a policy every subscriber sees every object and may
 * write every field. The policy is asked again on each change of an object, so it may depend on
 * the object's state.
 */
export interface AccessPolicy {
  /** Whether `clientId` sees `object`: a hidden object is never sent to it, and its writes to it
   * are refused `gone`, as for an object that does not exist. */
  canSee?(clientId: string, object: ViewObject): boolean;
  /** Whether `clientId` may write `field` of `object` (one it sees): a forbidden write is refused
   * `not-writable`, and the field is rendered read-only in that subscriber's surface. */
  canWrite?(clientId: string, object: ViewObject, field: string): boolean;
  /** Whether `clientId` may run `action` of `object` (one it sees): a forbidden run is refused
   * `not-writable`. */
  canRun?(clientId: string, object: ViewObject, action: string): boolean;
}

export interface ViewHubOptions {
  /** Who sees and writes what (default: everyone everything). */
  access?: AccessPolicy;
}

/**
 * The authority over a set of published view objects: it publishes and removes them, numbers every
 * change with one sequence, and delivers the changes to its subscribers in that order.
 */
export class ViewHub {
  /** The number of the last change. */
  seq = 0;
  private readonly objects = new Map<string, ViewObject>();
  private readonly listeners = new Set<(event: ViewHubEvent) => void>();
  private readonly queue: ViewHubEvent[] = [];
  /** The change log, oldest first: every change after `floor`, bounded by
   * `CHANGE_LOG_MAX_ENTRIES` and `CHANGE_LOG_MAX_AGE_MS`. It serves the stale check and duplicate
   * re-sends, and is kept in the snapshot. */
  private log: LogEntry[] = [];
  /** Changes up to this seq are evicted from the log (unknown to the stale check). */
  private floor = 0;
  /** Per writer session (`by#session`): its last applied write still in the log. */
  private readonly writers = new Map<string, LogEntry>();
  private readonly handlers = new Map<string, ActionHandler>();
  /** Per object: the end of its runs so far (they run one at a time). */
  private readonly runs = new Map<string, Promise<void>>();
  private draining = false;

  /** Who sees and writes what (empty: everyone everything). */
  readonly access: AccessPolicy;

  /** The view types of the objects this hub serves, by name. */
  readonly types: ViewTypes;

  /** `types`: the view types of the objects this hub serves, by name. */
  // PROTOTYPE change: a field instead of a parameter property (Node strips types, not syntax).
  constructor(types: ViewTypes = {}, options: ViewHubOptions = {}) {
    this.types = types;
    this.access = options.access ?? {};
  }

  get(id: string): ViewObject | undefined {
    return this.objects.get(id);
  }

  /** The published objects, in the order they were published. */
  list(): ViewObject[] {
    return [...this.objects.values()];
  }

  /** Whether `clientId` sees `object` (the access policy's `canSee`; true without one). */
  canSee(clientId: string, object: ViewObject): boolean {
    return this.access.canSee?.(clientId, object) ?? true;
  }

  /** Whether `clientId` may write `field` of `object` (the access policy's `canWrite`; true
   * without one). It does not ask `canSee`. */
  canWrite(clientId: string, object: ViewObject, field: string): boolean {
    return this.access.canWrite?.(clientId, object, field) ?? true;
  }

  /** Receives every change from now on, in sequence order; returns the unsubscriber. */
  subscribe(listener: (event: ViewHubEvent) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Publishes `object` under its id (which must be new here); its version becomes this change's
   * number. */
  publish<T extends ViewObject>(object: T): T {
    if (this.objects.has(object.id)) throw new Error(`already published: ${object.id}`);
    const seq = ++this.seq;
    object.version = seq;
    this.objects.set(object.id, object);
    this.append({ seq, time: Date.now(), id: object.id, kind: "published", owner: "" });
    this.emit({ seq, kind: "published", id: object.id });
    return object;
  }

  /** Removes the object with this id; false if none is published. */
  remove(id: string): boolean {
    if (!this.objects.delete(id)) return false;
    this.emit({ seq: ++this.seq, kind: "removed", id });
    return true;
  }

  /** Checks a write and applies it, ordered after every earlier change (its writer `by` must see
   * the object and may write the field, by the access policy): the field takes the value, the
   * object the write's number as its version. Drafts and continuous fields: the last writer wins
   * (a continuous value whole, never merged). Then the
   * field and the object are notified (`onUpdate`), after the hub's own listeners. */
  write(w: FieldWrite): Outcome {
    const object = this.objects.get(w.id);
    // A hidden object is answered as a missing one, before anything about it is looked at.
    if (!object || !this.canSee(w.by, object)) return { accepted: false, refusal: "gone" };
    const field = Object.hasOwn(object.fields, w.field) ? object.fields[w.field] : undefined;
    if (!field) return { accepted: false, refusal: "not-writable", detail: `no field ${w.field}` };
    if (!this.canWrite(w.by, object, w.field)) {
      return { accepted: false, refusal: "not-writable", detail: w.field };
    }
    const writer = w.session !== undefined ? `${w.by}#${w.session}` : undefined;
    this.evict();
    const last = writer !== undefined ? this.writers.get(writer) : undefined;
    if (last?.writeId !== undefined && w.writeId !== undefined && w.writeId <= last.writeId) {
      return { accepted: true, seq: last.seq, duplicate: true };
    }
    if (field.policy === "versioned" && w.base === undefined && w.requireBase) {
      return { accepted: false, refusal: "stale", detail: "no base version" };
    }
    if (field.policy === "versioned" && w.base !== undefined) {
      const by = this.changedByOthers(object, w.base, writer ?? w.by);
      if (by !== undefined) {
        return { accepted: false, refusal: "stale", detail: `changed by ${by} since ${w.base}` };
      }
    }
    const problem = this.check(field, w.value);
    if (problem) return { accepted: false, refusal: "invalid", detail: `${w.field} ${problem}` };
    const seq = ++this.seq;
    field.value = structuredClone(w.value);
    object.version = seq;
    const cause =
      w.cause && (w.cause.session !== undefined ? `${w.cause.by}#${w.cause.session}` : w.cause.by);
    this.append({
      seq,
      time: Date.now(),
      id: object.id,
      kind: "field",
      owner: cause ?? writer ?? w.by,
      ...(writer !== undefined && w.writeId !== undefined ? { writer, writeId: w.writeId } : {}),
    });
    try {
      const { id, field: name, by, session } = w;
      const value = field.value;
      this.emit({
        seq,
        kind: "field",
        id,
        field: name,
        value,
        by,
        ...(session !== undefined ? { session } : {}),
      });
    } finally {
      // After the event, so a write derived in an `onUpdate` listener is ordered after this one.
      field.notify();
      object.notify();
    }
    return { accepted: true, seq };
  }

  /** Binds the handler of an action for every object of a type; returns the unbinder. */
  handle(type: string, action: string, handler: ActionHandler): () => void {
    const key = `${type}/${action}`;
    this.handlers.set(key, handler);
    return () => {
      if (this.handlers.get(key) === handler) this.handlers.delete(key);
    };
  }

  /** Runs an action, checked like a versioned write: refused `gone` (no such object or action),
   * `disabled`, `stale` (changed by someone else since `base`), `unhandled` (no handler), or
   * `invalid` (a submit whose fields do not fit their full schemas, or the handler's refusal).
   * A runner that may not see the object is answered `gone`, as for a missing one.
   * Accepted, its `seq` is the hub's last change once the handler is done, so a handler that
   * removes its own object still reports. */
  run(r: ActionRun): Promise<Outcome> {
    // One run of an object at a time: a run's stale check sees the effects of the runs before it,
    // even when their handlers are async (the first against a version wins).
    const next = (this.runs.get(r.id) ?? Promise.resolve()).then(() => this.runNow(r));
    const settled = next.then(
      () => undefined,
      () => undefined,
    );
    this.runs.set(r.id, settled);
    void settled.then(() => {
      if (this.runs.get(r.id) === settled) this.runs.delete(r.id);
    });
    return next;
  }

  private async runNow(r: ActionRun): Promise<Outcome> {
    const object = this.objects.get(r.id);
    if (!object || !this.canSee(r.by, object)) return { accepted: false, refusal: "gone" };
    const action = Object.hasOwn(object.actions, r.action) ? object.actions[r.action] : undefined;
    if (!action) return { accepted: false, refusal: "gone", detail: `no action ${r.action}` };
    if (!action.enabled) return { accepted: false, refusal: "disabled", detail: r.action };
    if (!(this.access.canRun?.(r.by, object, r.action) ?? true))
      return { accepted: false, refusal: "not-writable", detail: r.action };
    if (r.base !== undefined) {
      const writer = r.session !== undefined ? `${r.by}#${r.session}` : r.by;
      const by = this.changedByOthers(object, r.base, writer);
      if (by !== undefined) {
        return { accepted: false, refusal: "stale", detail: `changed by ${by} since ${r.base}` };
      }
    }
    const handler = this.handlers.get(`${object.type}/${r.action}`);
    if (!handler) return { accepted: false, refusal: "unhandled", detail: r.action };
    if (action.submit && r.base === undefined && r.requireBase) {
      return { accepted: false, refusal: "stale", detail: "no base version" };
    }
    if (action.submit) {
      const problems = Object.values(object.fields).flatMap((f) => {
        const problem = submitProblem(f.schema, f.value, f.required);
        return problem ? [`${f.name} ${problem}`] : [];
      });
      if (problems.length)
        return { accepted: false, refusal: "invalid", detail: problems.join("; ") };
    }
    const refused = await handler({ hub: this, object, input: r.input ?? {}, by: r.by });
    if (refused) return { accepted: false, ...refused };
    return { accepted: true, seq: this.seq };
  }

  /** Who else (a client id, `?` when unknown) changed `object` after the version `base`, its
   * writer's own changes aside ("stale": changed by someone else since the writer looked). */
  private changedByOthers(object: ViewObject, base: number, writer: string): string | undefined {
    if (object.version <= base) return undefined;
    this.evict();
    // Changes the log no longer holds: refused, conservatively.
    if (base < this.floor) return "?";
    for (const entry of this.log) {
      if (entry.seq <= base || entry.id !== object.id) continue;
      // A base older than the object's publication.
      if (entry.kind === "published") return "?";
      if (entry.owner !== writer) return entry.owner.split("#")[0];
    }
    return undefined;
  }

  /** Adds a change to the log, then evicts what is beyond its bounds. */
  private append(entry: LogEntry): void {
    this.log.push(entry);
    if (entry.writer !== undefined) this.writers.set(entry.writer, entry);
    this.evict();
  }

  /** Drops the entries beyond `CHANGE_LOG_MAX_ENTRIES` or older than `CHANGE_LOG_MAX_AGE_MS`: an
   * evicted write no longer deduplicates, and a base before it is refused `stale`. */
  private evict(): void {
    const oldest = Date.now() - CHANGE_LOG_MAX_AGE_MS;
    let n = 0;
    while (
      n < this.log.length &&
      (this.log.length - n > CHANGE_LOG_MAX_ENTRIES || (this.log[n]?.time ?? 0) < oldest)
    ) {
      n++;
    }
    if (n === 0) return;
    for (const entry of this.log.splice(0, n)) {
      this.floor = entry.seq;
      if (entry.writer !== undefined && this.writers.get(entry.writer) === entry) {
        this.writers.delete(entry.writer);
      }
    }
  }

  /** The whole hub as one JSON string: its sequence, every object (its fields' values, drafts
   * included, its actions, data and version) and its change log, under a format version. Action
   * handlers and the access policy are code: the app binds them again after a restore. */
  serialize(): string {
    this.evict();
    const snapshot: Snapshot = {
      format: HUB_SNAPSHOT_FORMAT,
      formatVersion: HUB_SNAPSHOT_VERSION,
      seq: this.seq,
      objects: this.list().map((o) => o.toJSON()),
      log: { floor: this.floor, entries: this.log },
    };
    return JSON.stringify(snapshot);
  }

  /** A hub rebuilt from `serialize`'s text: each object created by its view type's `create` (a
   * plain `ViewObject` for a type not in `types`, served with the generic form) and assigned its
   * snapshot (`fromJSON`), with the sequence and the change log as they were. A snapshot of
   * another format or format version throws, and nothing is built. */
  static restore(text: string, types: ViewTypes = {}, options: ViewHubOptions = {}): ViewHub {
    const snapshot = parseSnapshot(text);
    const hub = new ViewHub(types, options);
    for (const json of snapshot.objects) {
      const id = json.id as string;
      const object = types[json.type as string]?.create(id) ?? new ViewObject(id);
      object.fromJSON(json);
      object.id = id;
      if (hub.objects.has(id)) throw new Error(`hub snapshot: object ${id} appears twice`);
      hub.objects.set(id, object);
    }
    hub.seq = snapshot.seq;
    hub.floor = snapshot.log.floor;
    for (const entry of snapshot.log.entries) hub.append({ ...entry });
    return hub;
  }

  /** What is wrong with `value` for `field`, by its policy: a continuous value is checked whole
   * against the schema; the others take a draft's check for now. */
  private check(field: Field, value: unknown): string | undefined {
    if (field.policy === "continuous") return continuousProblem(field.schema, value);
    return draftProblem(field.schema, value);
  }

  /** Delivers events in sequence order, also when a listener changes the hub while handling one.
   * A throwing listener stops no other: once the queue is empty, its error is rethrown (an
   * `AggregateError` when several threw). */
  private emit(event: ViewHubEvent): void {
    this.queue.push(event);
    if (this.draining) return;
    this.draining = true;
    const errors: unknown[] = [];
    try {
      for (let next = this.queue.shift(); next; next = this.queue.shift()) {
        for (const listener of [...this.listeners]) {
          try {
            listener(next);
          } catch (error) {
            errors.push(error);
          }
        }
      }
    } finally {
      this.draining = false;
    }
    if (errors.length === 1) throw errors[0];
    if (errors.length > 1) throw new AggregateError(errors, `${errors.length} listeners threw`);
  }
}

/** The snapshot in `text`, its format and shape checked; throws a clear error otherwise. */
function parseSnapshot(text: string): Snapshot {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(`hub snapshot: not JSON (${(error as Error).message})`);
  }
  const s = (parsed ?? {}) as Partial<Snapshot>;
  if (s.format !== HUB_SNAPSHOT_FORMAT) {
    throw new Error(`hub snapshot: unknown format ${JSON.stringify(s.format)}`);
  }
  if (s.formatVersion !== HUB_SNAPSHOT_VERSION) {
    throw new Error(
      `hub snapshot: unknown format version ${JSON.stringify(s.formatVersion)} (this hub reads version ${HUB_SNAPSHOT_VERSION})`,
    );
  }
  const ok =
    typeof s.seq === "number" &&
    Array.isArray(s.objects) &&
    s.objects.every((o) => o && typeof o === "object" && typeof o.id === "string") &&
    typeof s.log?.floor === "number" &&
    Array.isArray(s.log.entries);
  if (!ok) throw new Error("hub snapshot: malformed (seq, objects or log missing)");
  return s as Snapshot;
}
