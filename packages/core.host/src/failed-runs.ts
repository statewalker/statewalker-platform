// The commands members ran and that failed for a reason their declaration does not foresee: what the
// toast said, kept for the Problems view. In memory: a runtime that starts again has none.

import type { CommandFailure, FailedCommand, FailedCommandsApi } from "@statewalker/core.sdk";

/** How many a member keeps. */
const KEPT = 20;
const TOLD = new Set(["internal", "storage-refused"]);

export class FailedRuns {
  readonly #of = new Map<string, FailedCommand[]>();
  readonly #listeners = new Set<Parameters<FailedCommandsApi["subscribe"]>[0]>();

  /** Keeps `failure` of a command that `user` ran; one said again is listed once, as the newest. */
  add(user: string, { code, command, message }: CommandFailure, title = command) {
    if (!TOLD.has(code)) return;
    const before = this.list(user).filter((f) => f.command !== command);
    const its = { id: crypto.randomUUID(), command, title, message, at: Date.now() };
    this.#of.set(user, [its, ...before].slice(0, KEPT));
    this.#tell();
  }

  list(user: string): FailedCommand[] {
    return this.#of.get(user) ?? [];
  }

  clear(user: string, id?: string) {
    const left = id === undefined ? [] : this.list(user).filter((f) => f.id !== id);
    if (left.length) this.#of.set(user, left);
    else this.#of.delete(user);
    this.#tell();
  }

  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => void this.#listeners.delete(listener);
  }

  #tell() {
    for (const listener of this.#listeners) listener();
  }
}
