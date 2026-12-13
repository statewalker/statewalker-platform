// COPIED from statewalker-shared packages/shared-views/src/wire/client-stub.ts at 9dc9573 (NOTES.md §13).
// The client stub: a subscriber's side of the A2UI profile. It keeps each surface's components,
// data model and profile itself (no A2UI library), and says `hello` first on each connection.
//
// Writes: a value written here is shown at once and sent as `callAgentFunction` `setData`; it
// stays pending, laid over the server's value, until its `agentFunctionResponse` arrives. The
// server answers on the same ordered connection, so every update that arrives before the answer
// is older than the write (a stale echo for this client) and stays hidden under the layer; after
// it, the server's value shows (this write's, or a later writer's). A refused write drops its
// layer and is recorded in `refusals`, for this client only.
//
// Continuous fields (by the surface's profile): one write per path is in flight. A newer write
// waits behind it and is sent when its answer arrives; a write that replaces the waiting one
// resolves the replaced one at once as `coalesced` (it is never sent).
//
// Actions: `run` sends an A2UI action with an actionId `<session>-<n>` in its metadata and shows
// the run as `running` at `/meta/actions/<event>` (a local layer) until its outcome arrives as the
// `agentFunctionResponse` to that id, which comes even when the run removed its own surface.

import { Notifier } from "@statewalker/shared-baseclass";
import { deletePath, escapeKey, getPath, pathParts, setPath } from "../a2ui/paths.ts";
import {
  A2UI_VERSION,
  type A2uiComponent,
  type ActionStatus,
  actionStatusPath,
  type ClientFrame,
  PROFILE_KEY,
  SET_DATA,
  type ServerFrame,
  type SurfaceProfile,
  VIEWS_CATALOG_ID,
  type WriteAck,
} from "../a2ui/profile.ts";
import type { Refusal } from "../hub/view-hub.ts";
import type { FieldPolicy, JsonObject } from "../objects/view-object.ts";
import { onFrames, type Port } from "./port.ts";

/** A surface as the client stub holds it. */
export interface ClientSurface {
  readonly id: string;
  readonly catalogId: string;
  /** The components, in the order they first arrived. */
  readonly components: readonly A2uiComponent[];
  /** The data model as shown here: the server's, this client's pending writes over it. */
  readonly dataModel: JsonObject;
  /** The profile from `createSurface.metadata.extensions.sw_views`. */
  readonly profile?: SurfaceProfile;
}

/** `refusal`: one of this client's writes was refused (see `refusals`); `action`: one of its runs
 * settled (see `lastRun`). */
export type ClientChange = "created" | "components" | "data" | "refusal" | "deleted" | "action";

export interface ClientStubOptions {
  /** The catalogs this subscriber renders (default: `[VIEWS_CATALOG_ID]`). */
  supportedCatalogIds?: string[];
  /** Names this stub's writes in their call ids `<session>-<n>` (default: a random name). */
  session?: string;
}

/** A write's answer: applied as the hub's change `seq`, or refused. `coalesced`: a continuous
 * write replaced by a newer one of this client before it was sent (never sent; `seq` is 0). */
export type WriteOutcome =
  | ({ accepted: true; coalesced?: true } & WriteAck)
  | { accepted: false; refusal: Refusal; detail: string };

/** A run's outcome: accepted as the hub's change `seq` (its last once the handler was done),
 * refused, or `interrupted`: the client reconnected before its outcome arrived, so the action may
 * or may not have run (client-side only, never on the wire; a run is not re-sent, since runs are
 * not idempotent). */
export type RunOutcome = WriteOutcome | { accepted: false; interrupted: true; detail: string };

/** An A2UI event to run on a surface, as a button or a menu item sends it. */
export interface ActionEvent {
  /** The event's name (the button's `action.event.name`). */
  name: string;
  /** The event's context, its bindings resolved; the profile's buttons put the object version
   * they were pressed on in it as `base`. */
  context?: JsonObject;
  /** The component that sent it (default: the event's name). */
  sourceComponentId?: string;
}

/** One of this client's writes the server refused. */
export interface WriteRefusal {
  surfaceId: string;
  path: string;
  value: unknown;
  refusal: Refusal;
  detail: string;
}

/** How many refusals `refusals` keeps (the latest). */
const KEEP_REFUSALS = 20;

interface Surface {
  catalogId: string;
  components: Map<string, A2uiComponent>;
  /** As the server last sent it. */
  dataModel: JsonObject;
  /** As shown: computed when read, dropped on every change. */
  shown?: JsonObject;
  profile?: SurfaceProfile;
}

interface Pending {
  surfaceId: string;
  path: string;
  value: unknown;
  /** The object version the writer saw (sent as `setData`'s `base`). */
  base?: number;
  /** Its call id, given when it is sent (a continuous write waiting behind another has none). */
  callId?: string;
  resolve(outcome: WriteOutcome): void;
}

interface Running {
  surfaceId: string;
  event: string;
  actionId: string;
  resolve(outcome: RunOutcome): void;
}

export class ClientStub {
  private readonly surfaces = new Map<string, Surface>();
  private readonly changes = new Notifier<{ surfaceId: string; change: ClientChange }>();
  private readonly frames = new Notifier<{ direction: "in" | "out"; frame: unknown }>();
  private readonly supportedCatalogIds: string[];
  /** This client's writes still waiting for their answer, in the order they were sent. */
  private pending: Pending[] = [];
  /** This client's runs still waiting for their outcome. */
  private running: Running[] = [];
  /** Per surface and event: the outcome of the last run from here. */
  private readonly lastRuns = new Map<string, Promise<RunOutcome>>();
  /** Numbers this stub's writes and runs (one sequence: their ids never collide). */
  private nextWrite = 1;
  /** The writes the server refused (the latest last, at most 20). */
  readonly refusals: WriteRefusal[] = [];
  /** Names this stub's writes: call ids are `<session>-<n>`. */
  readonly session: string;
  private port?: Port;
  private offFrames?: () => void;

  readonly clientId: string;

  // PROTOTYPE change: a field instead of a parameter property (Node strips types, not syntax).
  constructor(clientId: string, options: ClientStubOptions = {}) {
    this.clientId = clientId;
    this.supportedCatalogIds = options.supportedCatalogIds ?? [VIEWS_CATALOG_ID];
    this.session = options.session ?? Math.random().toString(36).slice(2, 10);
  }

  /** Connects over `port` (leaving any earlier one) and says `hello` with the surfaces it has,
   * which it keeps: the server resumes them (or deletes the ones that are gone or hidden). Then
   * re-sends its writes still waiting for their answer, with their original call ids, so a write
   * the server already applied is answered `duplicate`, not applied again. */
  connect(port: Port): this {
    this.close();
    this.port = port;
    this.offFrames = onFrames(port, (frame) => this.receive(frame as ServerFrame));
    this.send({
      hello: {
        clientId: this.clientId,
        knownSurfaces: this.surfaceIds(),
        supportedCatalogIds: [...this.supportedCatalogIds],
      },
    });
    for (const p of [...this.pending]) if (p.callId !== undefined) this.sendCall(p);
    this.interruptRuns();
    return this;
  }

  /** Stops listening to the port; the surfaces stay as they are. */
  close(): void {
    this.offFrames?.();
    this.offFrames = undefined;
    this.port = undefined;
  }

  surfaceIds(): string[] {
    return [...this.surfaces.keys()];
  }

  surface(surfaceId: string): ClientSurface | undefined {
    const s = this.surfaces.get(surfaceId);
    if (!s) return undefined;
    return {
      id: surfaceId,
      catalogId: s.catalogId,
      components: [...s.components.values()],
      dataModel: this.shown(surfaceId, s),
      ...(s.profile ? { profile: s.profile } : {}),
    };
  }

  /** A surface's data model as shown here: the server's, with this client's pending writes over
   * it (empty for an unknown surface). */
  model(surfaceId: string): JsonObject {
    const s = this.surfaces.get(surfaceId);
    return s ? this.shown(surfaceId, s) : {};
  }

  /** A surface's data model as the server last sent it (empty for an unknown surface). */
  serverModel(surfaceId: string): JsonObject {
    return this.surfaces.get(surfaceId)?.dataModel ?? {};
  }

  /** Whether a write is waiting for its answer (on a surface; at, above or below a path). */
  hasPending(surfaceId?: string, path?: string): boolean {
    return this.pending.some(
      (p) =>
        (surfaceId === undefined || p.surfaceId === surfaceId) &&
        (path === undefined || overlaps(p.path, path)),
    );
  }

  /** The field policy of a path on a surface (undefined: not writable). */
  policy(surfaceId: string, path: string): FieldPolicy | undefined {
    const policies = this.surfaces.get(surfaceId)?.profile?.policies ?? {};
    const normal = `/${pathParts(path).map(escapeKey).join("/")}`;
    return Object.hasOwn(policies, normal) ? policies[normal] : undefined;
  }

  /** The object version the server last sent for a surface, read at its profile's
   * `versionPath`. */
  version(surfaceId: string): number | undefined {
    const s = this.surfaces.get(surfaceId);
    const version = s?.profile ? getPath(s.dataModel, s.profile.versionPath) : undefined;
    return typeof version === "number" ? version : undefined;
  }

  /** Writes the whole value at `path` (a field's path): shown here at once, sent to the server as
   * `setData`; resolves with the server's answer. A write to a versioned path carries the version
   * shown here as its `base`. */
  write(surfaceId: string, path: string, value: unknown): Promise<WriteOutcome> {
    const base = this.policy(surfaceId, path) === "versioned" ? this.version(surfaceId) : undefined;
    return new Promise((resolve) => {
      const p: Pending = {
        surfaceId,
        path,
        value: structuredClone(value),
        ...(base !== undefined ? { base } : {}),
        resolve,
      };
      if (this.isContinuous(surfaceId, path)) {
        const same = this.pending.filter((x) => x.surfaceId === surfaceId && x.path === path);
        const waiting = same.find((x) => x.callId === undefined);
        if (waiting) {
          // The newest value replaces the one waiting behind the write in flight.
          this.pending = this.pending.filter((x) => x !== waiting);
          waiting.resolve({ accepted: true, seq: 0, coalesced: true });
        }
        this.pending.push(p);
        if (same.length === 0) this.sendWrite(p);
      } else {
        this.pending.push(p);
        this.sendWrite(p);
      }
      this.dataChanged(surfaceId);
    });
  }

  /** Runs an A2UI event on a surface: sends it as an `action` with an actionId, shows it
   * `running` at `/meta/actions/<event>` here, and resolves with its outcome. */
  run(surfaceId: string, event: ActionEvent): Promise<RunOutcome> {
    const actionId = `${this.session}-${this.nextWrite++}`;
    let resolve!: (outcome: RunOutcome) => void;
    const outcome = new Promise<RunOutcome>((r) => {
      resolve = r;
    });
    this.running.push({ surfaceId, event: event.name, actionId, resolve });
    this.lastRuns.set(runKey(surfaceId, event.name), outcome);
    this.send({
      version: A2UI_VERSION,
      action: {
        name: event.name,
        surfaceId,
        sourceComponentId: event.sourceComponentId ?? event.name,
        timestamp: new Date().toISOString(),
        context: structuredClone(event.context ?? {}),
        metadata: { extensions: { [PROFILE_KEY]: { actionId } } },
      },
    });
    this.dataChanged(surfaceId);
    return outcome;
  }

  /** The outcome of the last run of an event on a surface from here (undefined: none). */
  lastRun(surfaceId: string, event: string): Promise<RunOutcome> | undefined {
    return this.lastRuns.get(runKey(surfaceId, event));
  }

  /** Called after each change of a surface; returns the unsubscriber. */
  onChange(listener: (surfaceId: string, change: ClientChange) => void): () => void {
    return this.changes.add(({ surfaceId, change }) => listener(surfaceId, change));
  }

  /** Called with every frame in and out (for logs and inspectors); returns the unsubscriber. */
  onFrame(listener: (direction: "in" | "out", frame: unknown) => void): () => void {
    return this.frames.add(({ direction, frame }) => listener(direction, frame));
  }

  /** Settles every run still waiting for its outcome as `interrupted` (its outcome was lost with
   * the connection) and drops its `running` layer. */
  private interruptRuns(): void {
    const runs = this.running;
    this.running = [];
    const detail = "connection lost before its outcome arrived: the action may or may not have run";
    for (const run of runs) {
      run.resolve({ accepted: false, interrupted: true, detail });
      this.dataChanged(run.surfaceId);
      this.changed(run.surfaceId, "action");
    }
  }

  /** Whether the surface's profile makes `path` a continuous field's path. */
  private isContinuous(surfaceId: string, path: string): boolean {
    const policies = this.surfaces.get(surfaceId)?.profile?.policies ?? {};
    const norm = `/${pathParts(path).join("/")}`;
    return Object.hasOwn(policies, norm) && policies[norm] === "continuous";
  }

  private sendWrite(p: Pending): void {
    p.callId = `${this.session}-${this.nextWrite++}`;
    this.sendCall(p);
  }

  /** Sends a numbered write as `setData` under its call id. */
  private sendCall(p: Pending): void {
    if (p.callId === undefined) return;
    this.send({
      version: A2UI_VERSION,
      callAgentFunction: {
        surfaceId: p.surfaceId,
        functionCallId: p.callId,
        callFunction: {
          "@call": SET_DATA,
          args: { path: p.path, value: p.value, ...(p.base !== undefined ? { base: p.base } : {}) },
        },
      },
    });
  }

  /** Settles a pending write with its answer, dropping its layer. */
  private settle(p: Pending, outcome: WriteOutcome): void {
    this.pending = this.pending.filter((x) => x !== p);
    const s = this.surfaces.get(p.surfaceId);
    if (s) s.shown = undefined;
    if (!outcome.accepted) {
      const { surfaceId, path, value } = p;
      this.refusals.push({
        surfaceId,
        path,
        value,
        refusal: outcome.refusal,
        detail: outcome.detail,
      });
      if (this.refusals.length > KEEP_REFUSALS) this.refusals.shift();
    }
    p.resolve(outcome);
    if (!outcome.accepted) this.changed(p.surfaceId, "refusal");
  }

  /** The surface's model as shown: the server's, each pending write laid over it in order, and
   * each run waiting for its outcome shown `running`. */
  private shown(surfaceId: string, s: Surface): JsonObject {
    if (s.shown) return s.shown;
    let model = s.dataModel;
    const layers = this.pending.filter((p) => p.surfaceId === surfaceId);
    const runs = this.running.filter((r) => r.surfaceId === surfaceId);
    if (layers.length || runs.length) {
      model = structuredClone(model);
      for (const { path, value } of layers) model = applyUpdate(model, path, value);
      for (const { event, actionId } of runs) {
        const running: ActionStatus = { status: "running", error: "", actionId };
        model = applyUpdate(model, actionStatusPath(event), running);
      }
    }
    s.shown = model;
    return model;
  }

  private dataChanged(surfaceId: string): void {
    const s = this.surfaces.get(surfaceId);
    if (!s) return;
    s.shown = undefined;
    this.changed(surfaceId, "data");
  }

  private send(frame: ClientFrame): void {
    this.frames.notify({ direction: "out", frame });
    this.port?.postMessage(JSON.stringify(frame));
  }

  private receive(frame: ServerFrame): void {
    if (!frame || typeof frame !== "object") return;
    this.frames.notify({ direction: "in", frame });
    if ("createSurface" in frame) {
      const { surfaceId, catalogId, metadata } = frame.createSurface;
      const profile = metadata?.extensions?.[PROFILE_KEY] as SurfaceProfile | undefined;
      this.surfaces.set(surfaceId, {
        catalogId,
        components: new Map(),
        dataModel: {},
        ...(profile ? { profile } : {}),
      });
      this.changed(surfaceId, "created");
    } else if ("updateComponents" in frame) {
      const { surfaceId, components } = frame.updateComponents;
      const s = this.surfaces.get(surfaceId);
      if (!s) return;
      for (const component of components) s.components.set(component.id, component);
      this.changed(surfaceId, "components");
    } else if ("updateDataModel" in frame) {
      const { surfaceId, path = "/", value } = frame.updateDataModel;
      const s = this.surfaces.get(surfaceId);
      if (!s) return;
      s.dataModel = applyUpdate(s.dataModel, path, value);
      this.dataChanged(surfaceId);
    } else if ("deleteSurface" in frame) {
      const { surfaceId } = frame.deleteSurface;
      // Writes still waiting on a deleted surface are refused here: the server, which removed
      // the object before it received them, answers `gone`.
      for (const p of this.pending.filter((x) => x.surfaceId === surfaceId)) {
        this.settle(p, { accepted: false, refusal: "gone", detail: "surface deleted" });
      }
      if (this.surfaces.delete(surfaceId)) this.changed(surfaceId, "deleted");
    } else if ("agentFunctionResponse" in frame) {
      const response = frame.agentFunctionResponse;
      const run = this.running.find((x) => x.actionId === response.functionCallId);
      if (run) {
        this.running = this.running.filter((x) => x !== run);
        run.resolve(
          "error" in response
            ? { accepted: false, refusal: response.error.code, detail: response.error.message }
            : { accepted: true, ...response.value },
        );
        this.dataChanged(run.surfaceId);
        this.changed(run.surfaceId, "action");
        return;
      }
      const p = this.pending.find((x) => x.callId === response.functionCallId);
      if (!p) return;
      this.settle(
        p,
        "error" in response
          ? { accepted: false, refusal: response.error.code, detail: response.error.message }
          : { accepted: true, ...response.value },
      );
      // A continuous write waiting behind this one goes out now.
      const waiting = this.pending.find(
        (x) => x.surfaceId === p.surfaceId && x.path === p.path && x.callId === undefined,
      );
      if (waiting) this.sendWrite(waiting);
      this.dataChanged(p.surfaceId);
    }
  }

  private changed(surfaceId: string, change: ClientChange): void {
    this.changes.notify({ surfaceId, change });
  }
}

/** `model` with `value` at `path`, as A2UI 1.0 updates it: the root path replaces the whole
 * model, a null (or absent) value deletes the key at the path. */
function applyUpdate(model: JsonObject, path: string, value: unknown): JsonObject {
  const isRoot = path.split("/").every((p) => !p);
  if (isRoot) return setPath(model, "/", value);
  if (value === null || value === undefined) deletePath(model, path);
  else setPath(model, path, value);
  return model;
}

const runKey = (surfaceId: string, event: string) => JSON.stringify([surfaceId, event]);

/** `a` is at, above or below `b`. */
function overlaps(a: string, b: string): boolean {
  const x = `/${pathParts(a).join("/")}`;
  const y = `/${pathParts(b).join("/")}`;
  return x === "/" || y === "/" || x === y || x.startsWith(`${y}/`) || y.startsWith(`${x}/`);
}
