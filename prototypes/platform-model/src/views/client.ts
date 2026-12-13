// PROTOTYPE: a subscriber without a screen: it keeps each surface's components and data model,
// writes fields and runs actions, and waits for their answers. The scenario and the tests use it
// as "another tab" or "an agent"; the page draws the same frames (web/a2ui-renderer.ts).
//
// Source: statewalker-shared packages/shared-views/src/wire/client-stub.ts (`ClientStub`:
// hello, write, run, pending answers by call id). Simplified: no pending layer over the server's
// values, no coalescing, no reconnect of its own.

import type { Component } from "../a2ui/messages.ts";
import type { Outcome } from "./view-hub.ts";
import { onFrames, type Port, SET_DATA, type ServerFrame } from "./wire.ts";

// biome-ignore lint/suspicious/noExplicitAny: a surface's data model is any JSON
type Json = any;

export function setAt(model: Json, path: string, value: unknown): Json {
  const keys = path.split("/").filter(Boolean);
  if (!keys.length) return structuredClone(value);
  let o = model;
  for (const k of keys.slice(0, -1)) o = o[k] ??= {};
  o[keys[keys.length - 1]] = structuredClone(value);
  return model;
}

export class ViewClient {
  readonly id: string;
  /** Surfaces created and deleted since the last `hello`. */
  created: string[] = [];
  deleted: string[] = [];
  #port: Port;
  #surfaces = new Map<string, { components: Map<string, Component>; data: Json }>();
  #pending = new Map<string, (outcome: Outcome) => void>();
  #next = 0;
  #listeners = new Set<() => void>();

  constructor(id: string, port: Port) {
    this.id = id;
    this.#port = port;
    onFrames(port, (frame) => this.#apply(frame as ServerFrame));
  }

  hello(knownSurfaces: string[] = [...this.#surfaces.keys()]): void {
    this.created = [];
    this.deleted = [];
    this.#port.postMessage(JSON.stringify({ hello: { clientId: this.id, knownSurfaces } }));
  }

  surfaces(): string[] {
    return [...this.#surfaces.keys()];
  }

  model(surfaceId: string): Json {
    return this.#surfaces.get(surfaceId)?.data;
  }

  components(surfaceId: string): Component[] {
    return [...(this.#surfaces.get(surfaceId)?.components.values() ?? [])];
  }

  /** Resolves once `check` holds after some frame (or at once); rejects after `ms`. */
  until(check: () => unknown, ms = 10_000): Promise<void> {
    if (check()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.#listeners.delete(listener);
        reject(new Error(`${this.id}: timed out waiting for ${check}`));
      }, ms);
      const listener = () => {
        if (!check()) return;
        clearTimeout(timer);
        this.#listeners.delete(listener);
        resolve();
      };
      this.#listeners.add(listener);
    });
  }

  write(surfaceId: string, path: string, value: unknown): Promise<Outcome> {
    const functionCallId = `${this.id}-${++this.#next}`;
    return this.#ask(functionCallId, {
      version: "1.0",
      callAgentFunction: {
        surfaceId,
        functionCallId,
        callFunction: { call: SET_DATA, args: { path, value } },
      },
    });
  }

  act(surfaceId: string, name: string, context: Json = {}): Promise<Outcome> {
    const actionId = `${this.id}-${++this.#next}`;
    return this.#ask(actionId, {
      version: "1.0",
      action: {
        name,
        surfaceId,
        sourceComponentId: this.id,
        timestamp: new Date().toISOString(),
        context,
        actionId,
      },
    });
  }

  #ask(id: string, frame: object): Promise<Outcome> {
    return new Promise((resolve) => {
      this.#pending.set(id, resolve);
      this.#port.postMessage(JSON.stringify(frame));
    });
  }

  #apply(m: ServerFrame) {
    if ("agentFunctionResponse" in m) {
      const { functionCallId, error } = m.agentFunctionResponse;
      this.#pending.get(functionCallId)?.(
        error ? { ok: false, error: error.message } : { ok: true },
      );
      this.#pending.delete(functionCallId);
    } else if ("createSurface" in m) {
      this.created.push(m.createSurface.surfaceId);
      this.#surfaces.set(m.createSurface.surfaceId, { components: new Map(), data: {} });
    } else if ("deleteSurface" in m) {
      this.deleted.push(m.deleteSurface.surfaceId);
      this.#surfaces.delete(m.deleteSurface.surfaceId);
    } else if ("updateComponents" in m) {
      // A resumed surface (one this client named in its hello) gets no createSurface.
      const id = m.updateComponents.surfaceId;
      const s = this.#surfaces.get(id) ?? { components: new Map(), data: {} };
      s.components = new Map(m.updateComponents.components.map((c) => [c.id, c]));
      this.#surfaces.set(id, s);
    } else if ("updateDataModel" in m) {
      const s = this.#surfaces.get(m.updateDataModel.surfaceId);
      if (s) s.data = setAt(s.data, m.updateDataModel.path ?? "/", m.updateDataModel.value);
    }
    for (const l of [...this.#listeners]) l();
  }
}
