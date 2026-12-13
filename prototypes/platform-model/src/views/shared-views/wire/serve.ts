// COPIED from statewalker-shared packages/shared-views/src/wire/serve.ts at 9dc9573 (NOTES.md §13).
// The server stub: serves a hub's objects to one connection as A2UI surfaces, one per object,
// through each object's view type's form (or the generic form).
//
//   hello            → every published object the client sees (`hub.canSee`) opened; a surface
//                      its `knownSurfaces` names is resumed instead (updateComponents ·
//                      updateDataModel "/", never createSurface again), or deleted when its
//                      object is gone or hidden
//   hub "published"  → createSurface (with the profile) · updateComponents · updateDataModel "/"
//   hub "field"      → updateDataModel at the field's path, then at /meta/version; or, when the
//                      change hides the object from this client, deleteSurface (and when it
//                      shows it, the surface opened)
//   hub "removed"    → deleteSurface
//   callAgentFunction setData → hub.write → agentFunctionResponse (to this connection only)
//   action → hub.run → updateDataModel /meta/actions/<event> (while the surface is shown) and
//            agentFunctionResponse to its actionId, both to this connection only
//
// Access, per connection (its `hello.clientId`): a hidden object is never sent; the fields the
// client may not write (`hub.canWrite`) are left out of its profile's policies and their
// components are marked read-only. Both are decided when the surface opens.

import {
  type A2uiForm,
  actionFor,
  fieldAt,
  genericFormFor,
  markReadOnly,
  pathOf,
  surfaceDataModel,
  surfaceMetadata,
} from "../a2ui/form.ts";
import { setPath } from "../a2ui/paths.ts";
import {
  A2UI_VERSION,
  type ActionFrame,
  type ActionProfile,
  type ActionStatus,
  actionStatusPath,
  type CallAgentFunction,
  type ClientFrame,
  PROFILE_KEY,
  parseCallId,
  SET_DATA,
  type ServerFrame,
  VERSION_PATH,
  VIEWS_CATALOG_ID,
} from "../a2ui/profile.ts";
import type { Outcome, ViewHub, ViewHubEvent } from "../hub/view-hub.ts";
import type { JsonObject, ViewObject } from "../objects/view-object.ts";
import { onFrames, type Port } from "./port.ts";

export interface ServeOptions {
  /** The catalog the surfaces name (default: `VIEWS_CATALOG_ID`). */
  catalogId?: string;
  /** Every frame in and out of this connection (for logs). */
  onFrame?(direction: "in" | "out", frame: unknown): void;
  /** Who the connection is, from the id its `hello` claims: the server's own answer (an
   * authenticated user's), so a client cannot take another's id. Default: the claimed id. */
  clientId?(claimed: string): string;
}

/** Serves `hub` over `port`, from the client's `hello` on; returns the function that stops. */
export function serve(hub: ViewHub, port: Port, options: ServeOptions = {}): () => void {
  const version = A2UI_VERSION;
  /** The surfaces this connection shows. */
  const shown = new Set<string>();
  /** Per surface: this connection's last run outcome of each event (its own, never sent to
   * another connection). */
  const runs = new Map<string, Record<string, ActionStatus>>();
  /** Who is connected, from its `hello`. */
  let clientId = "";
  let offHub: (() => void) | undefined;

  const send = (frame: ServerFrame) => {
    options.onFrame?.("out", frame);
    port.postMessage(JSON.stringify(frame));
  };

  const formOf = (object: ViewObject): A2uiForm =>
    hub.types[object.type]?.a2ui ?? genericFormFor(object);

  /** Sends the surface of `object`; `resume`: the client already has it (it said so in its
   * `hello`), so only its components and its whole data model are sent. */
  const open = (object: ViewObject, resume = false) => {
    const form = formOf(object);
    const surfaceId = object.id;
    shown.add(surfaceId);
    const writable = (field: string) => hub.canWrite(clientId, object, field);
    const readOnly = new Set(
      Object.entries(form.fields)
        .filter(([, field]) => !writable(field))
        .map(([path]) => path),
    );
    if (!resume) {
      send({
        version,
        createSurface: {
          surfaceId,
          catalogId: options.catalogId ?? VIEWS_CATALOG_ID,
          metadata: surfaceMetadata(form, object, writable),
        },
      });
    }
    const components = markReadOnly(form.components(object), readOnly);
    send({ version, updateComponents: { surfaceId, components } });
    let model = surfaceDataModel(form, object);
    for (const [event, status] of Object.entries(runs.get(surfaceId) ?? {})) {
      model = setPath(model, actionStatusPath(event), status);
    }
    send({ version, updateDataModel: { surfaceId, path: "/", value: model } });
  };

  const close = (surfaceId: string) => {
    runs.delete(surfaceId);
    if (shown.delete(surfaceId)) send({ version, deleteSurface: { surfaceId } });
  };

  const onEvent = (event: ViewHubEvent) => {
    if (event.kind === "published") {
      const object = hub.get(event.id);
      if (object && hub.canSee(clientId, object)) open(object);
    } else if (event.kind === "field") {
      const object = hub.get(event.id);
      if (!object) return;
      // The change may hide the object from this client, or show it.
      const visible = hub.canSee(clientId, object);
      if (!visible) return close(event.id);
      if (!shown.has(event.id)) return open(object);
      const surfaceId = event.id;
      const path = pathOf(formOf(object), event.field);
      if (path) send({ version, updateDataModel: { surfaceId, path, value: event.value } });
      // The write's own number: by delivery time, a derived write may have moved the version on.
      send({ version, updateDataModel: { surfaceId, path: VERSION_PATH, value: event.seq } });
    } else if (event.kind === "removed") {
      close(event.id);
    }
  };

  const respond = (functionCallId: string, outcome: Outcome) =>
    send({
      version,
      agentFunctionResponse: outcome.accepted
        ? {
            functionCallId,
            value: { seq: outcome.seq, ...(outcome.duplicate ? { duplicate: true } : {}) },
          }
        : {
            functionCallId,
            error: { code: outcome.refusal, message: outcome.detail ?? outcome.refusal },
          },
    });

  /** A `setData` call: the hub checks and orders it; the answer goes to this connection only,
   * after the updates the write caused. */
  const call = ({ callAgentFunction: c }: CallAgentFunction) => {
    const id = c.functionCallId;
    const fn = (c.callFunction ?? {}) as { "@call"?: string; call?: string; args?: unknown };
    const name = fn["@call"] ?? fn.call;
    const args = (fn.args ?? {}) as Partial<Record<string, unknown>>;
    const object = hub.get(c.surfaceId);
    if (name !== SET_DATA || typeof args.path !== "string" || !("value" in args)) {
      const detail = name === SET_DATA ? "setData needs a path and a value" : `no function ${name}`;
      return respond(id, { accepted: false, refusal: "invalid", detail });
    }
    if (!object || !shown.has(c.surfaceId) || !hub.canSee(clientId, object))
      return respond(id, { accepted: false, refusal: "gone" });
    const field = fieldAt(formOf(object), args.path);
    if (!field) {
      return respond(id, { accepted: false, refusal: "not-writable", detail: args.path });
    }
    const callId = parseCallId(id);
    const before = hub.seq;
    let outcome: Outcome;
    try {
      outcome = hub.write({
        id: c.surfaceId,
        field,
        value: args.value,
        by: clientId,
        ...(callId ? { session: callId.session, writeId: callId.n } : {}),
        ...(typeof args.base === "number" ? { base: args.base } : {}),
        requireBase: true,
      });
    } catch (error) {
      // A hub listener threw after the write was applied (as its number `before + 1`): the
      // writer is still answered.
      if (hub.seq > before) respond(id, { accepted: true, seq: before + 1 });
      throw error;
    }
    respond(id, outcome);
  };

  /** An action: the hub runs the action its event maps to. The outcome goes to this connection
   * only: at `/meta/actions/<event>` while the surface is still shown, and as the
   * `agentFunctionResponse` to its actionId (when it has one), so a run whose handler removed
   * its own surface still reports. A run without a `base` is not checked for staleness, except a
   * submit's, which the hub refuses `stale` (`requireBase`, after its other checks). */
  const act = async ({ action: a }: ActionFrame) => {
    const extensions = (a.metadata?.extensions ?? {}) as JsonObject;
    const actionId = (extensions[PROFILE_KEY] as Partial<ActionProfile> | undefined)?.actionId;
    const { base, ...input } = (a.context ?? {}) as JsonObject;
    const object = hub.get(a.surfaceId);
    const name =
      object && shown.has(a.surfaceId) ? actionFor(formOf(object), object, a.name) : undefined;
    let outcome: Outcome;
    if (!name) outcome = { accepted: false, refusal: "gone", detail: `no action ${a.name}` };
    else {
      const runId = typeof actionId === "string" ? parseCallId(actionId) : undefined;
      try {
        outcome = await hub.run({
          id: a.surfaceId,
          action: name,
          by: clientId,
          ...(typeof base === "number" ? { base } : {}),
          input,
          requireBase: true,
          ...(runId ? { session: runId.session } : {}),
        });
      } catch (error) {
        const detail = error instanceof Error ? error.message : String(error);
        outcome = {
          accepted: false,
          refusal: "unhandled",
          detail: `the handler failed: ${detail}`,
        };
      }
    }
    const status: ActionStatus = {
      status: outcome.accepted ? "done" : "failed",
      error: outcome.accepted
        ? ""
        : `${outcome.refusal}${outcome.detail ? `: ${outcome.detail}` : ""}`,
      actionId: typeof actionId === "string" ? actionId : "",
    };
    if (shown.has(a.surfaceId)) {
      runs.set(a.surfaceId, { ...runs.get(a.surfaceId), [a.name]: status });
      const path = actionStatusPath(a.name);
      send({ version, updateDataModel: { surfaceId: a.surfaceId, path, value: status } });
    }
    if (typeof actionId === "string" && actionId) respond(actionId, outcome);
  };

  const offFrames = onFrames(port, (raw) => {
    options.onFrame?.("in", raw);
    const frame = raw as ClientFrame;
    if (!frame || typeof frame !== "object") return;
    if ("callAgentFunction" in frame) return call(frame);
    if ("action" in frame) return void act(frame);
    if ("hello" in frame) {
      clientId = options.clientId?.(frame.hello.clientId) ?? frame.hello.clientId;
      offHub?.();
      // The client's surfaces are what it says it has, not what this connection sent before.
      const known = new Set(
        Array.isArray(frame.hello.knownSurfaces)
          ? frame.hello.knownSurfaces.filter((id) => typeof id === "string")
          : [],
      );
      shown.clear();
      runs.clear();
      for (const object of hub.list()) {
        if (hub.canSee(clientId, object)) open(object, known.has(object.id));
      }
      for (const surfaceId of known) {
        if (!shown.has(surfaceId)) send({ version, deleteSurface: { surfaceId } });
      }
      offHub = hub.subscribe(onEvent);
    }
  });

  return () => {
    offHub?.();
    offFrames();
  };
}
