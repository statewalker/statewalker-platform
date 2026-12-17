// PROTOTYPE: a subscriber without a screen, for the scenario and the tests: webrun-views'
// `ClientStub` (the same stub the page's renderer reads), with outcomes flattened to
// `{ ok }` / `{ ok: false, error }` and a way to wait for a state.

import type { Component } from "@statewalker/core.kernel/a2ui";
import { ClientStub, type Port, type RunOutcome } from "@statewalker/webrun-views";

// biome-ignore lint/suspicious/noExplicitAny: a surface's data model is any JSON
type Json = any;

export type Result = { ok: true } | { ok: false; error: string };

const flat = (o: RunOutcome): Result =>
  o.accepted ? { ok: true } : { ok: false, error: o.detail || ("refusal" in o ? o.refusal : "") };

export class Subscriber {
  readonly stub: ClientStub;
  /** Surfaces created since the last `connect`. */
  created: string[] = [];

  constructor(id: string, port: Port) {
    this.stub = new ClientStub(id);
    this.stub.onFrame((direction, frame) => {
      const f = frame as { createSurface?: { surfaceId: string } };
      if (direction === "in" && f.createSurface) this.created.push(f.createSurface.surfaceId);
    });
    this.stub.connect(port);
  }

  /** Connects again (a new port after a restart): `hello` names the surfaces it keeps. */
  reconnect(port: Port): void {
    this.created = [];
    this.stub.connect(port);
  }

  surfaces(): string[] {
    return this.stub.surfaceIds();
  }

  model(surfaceId: string): Json {
    return this.stub.surface(surfaceId) ? this.stub.model(surfaceId) : undefined;
  }

  components(surfaceId: string): Component[] {
    return [...(this.stub.surface(surfaceId)?.components ?? [])] as Component[];
  }

  async write(surfaceId: string, path: string, value: unknown): Promise<Result> {
    return flat(await this.stub.write(surfaceId, path, value));
  }

  async act(surfaceId: string, name: string, context: Json = {}): Promise<Result> {
    return flat(await this.stub.run(surfaceId, { name, context }));
  }

  /** Resolves once `check` holds after some change (or at once); rejects after `ms`. */
  until(check: () => unknown, ms = 10_000): Promise<void> {
    if (check()) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        off();
        reject(new Error(`${this.stub.clientId}: timed out waiting for ${check}`));
      }, ms);
      const off = this.stub.onChange(() => {
        if (!check()) return;
        clearTimeout(timer);
        off();
        resolve();
      });
    });
  }
}
