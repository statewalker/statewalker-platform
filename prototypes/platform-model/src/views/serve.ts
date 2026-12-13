// PROTOTYPE: the server stub. Serves a hub's objects to ONE connection as A2UI surfaces, one per
// object. Another tab, or an agent, is another connection over the same hub.
//
//   hello            → every object opened (a surface the client already knows is resumed:
//                      updateComponents · updateDataModel "/", never createSurface again), and
//                      a known surface whose object is gone deleted
//   hub "published"  → createSurface · updateComponents · updateDataModel "/"
//   hub "changed"    → updateComponents · updateDataModel "/"   (an action or a reload)
//   hub "field"      → updateDataModel at the field's path
//   hub "removed"    → deleteSurface
//   setData          → hub.write → agentFunctionResponse (to this connection only)
//   action           → hub.run   → agentFunctionResponse to its actionId (this connection only)
//
// Source: statewalker-shared packages/shared-views/src/wire/serve.ts. Simplified: no access
// policy, no read-only marks, no per-connection action status at /meta/actions, no catalog
// negotiation.

import { CATALOG } from "../a2ui/messages.ts";
import type { HubEvent, Outcome, ViewHub, ViewObject } from "./view-hub.ts";
import { type ClientFrame, onFrames, type Port, SET_DATA, type ServerFrame } from "./wire.ts";

const version = "1.0" as const;

/** The data model of an object's surface. */
export const dataModel = (object: ViewObject) => ({ ...object.data, ...object.fields });

export function serve(hub: ViewHub, port: Port): () => void {
  const shown = new Set<string>();
  let clientId = "";
  let offHub: (() => void) | undefined;

  const send = (frame: ServerFrame) => {
    try {
      port.postMessage(JSON.stringify(frame));
    } catch {
      stop(); // the connection is gone
    }
  };

  const draw = (object: ViewObject) => {
    const surfaceId = object.id;
    const components = hub.typeOf(object)?.components(object).flat() ?? [];
    send({ version, updateComponents: { surfaceId, components } });
    send({ version, updateDataModel: { surfaceId, path: "/", value: dataModel(object) } });
  };

  const open = (object: ViewObject, resume = false) => {
    shown.add(object.id);
    if (!resume) send({ version, createSurface: { surfaceId: object.id, catalogId: CATALOG } });
    draw(object);
  };

  const onEvent = (event: HubEvent) => {
    const object = hub.get(event.id);
    if (event.kind === "removed") {
      if (shown.delete(event.id)) send({ version, deleteSurface: { surfaceId: event.id } });
    } else if (!object) {
      return;
    } else if (event.kind === "published" || !shown.has(event.id)) {
      open(object);
    } else if (event.kind === "changed") {
      draw(object);
    } else if (event.kind === "field") {
      send({
        version,
        updateDataModel: { surfaceId: event.id, path: `/${event.field}`, value: event.value },
      });
    }
  };

  const respond = (functionCallId: string, outcome: Outcome) =>
    send({
      version,
      agentFunctionResponse: outcome.ok
        ? { functionCallId, value: true }
        : { functionCallId, error: { message: outcome.error } },
    });

  const offFrames = onFrames(port, async (raw) => {
    const frame = raw as ClientFrame;
    if ("hello" in frame) {
      clientId = frame.hello.clientId;
      offHub?.();
      const known = new Set(frame.hello.knownSurfaces ?? []);
      shown.clear();
      for (const object of hub.list()) open(object, known.has(object.id));
      for (const id of known)
        if (!shown.has(id)) send({ version, deleteSurface: { surfaceId: id } });
      offHub = hub.subscribe(onEvent);
    } else if ("callAgentFunction" in frame) {
      const { surfaceId, functionCallId, callFunction } = frame.callAgentFunction;
      const { path = "", value } = callFunction?.args ?? {};
      const field = path.replace(/^\//, "");
      respond(
        functionCallId,
        callFunction?.call !== SET_DATA || !field || field.includes("/")
          ? { ok: false, error: `invalid: ${callFunction?.call} ${path}` }
          : hub.write({ id: surfaceId, field, value, by: clientId }),
      );
    } else if ("action" in frame) {
      const { surfaceId, name, context, actionId } = frame.action;
      const outcome = await hub.run({ id: surfaceId, action: name, input: context, by: clientId });
      if (actionId) respond(actionId, outcome);
    }
  });

  function stop() {
    offHub?.();
    offFrames();
  }
  return stop;
}
