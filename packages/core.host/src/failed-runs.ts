// The commands members ran and that failed for a reason their declaration does not foresee: what
// each was told, kept for the Problems view. In memory: a runtime that starts again has none.

import type { FailedCommand } from "@statewalker/core.sdk";

/** How many a member keeps. */
const KEPT = 20;

export class FailedRuns {
  readonly #of = new Map<string, FailedCommand[]>();
  readonly #listeners = new Set<() => void>();

  /** Keeps `failed` for `user`; one said again, or by an outer command, is listed once. */
  add(user: string, failed: FailedCommand) {
    const before = this.list(user).filter(
      ({ id, command }) => id !== failed.id && command !== failed.command,
    );
    this.#of.set(user, [failed, ...before].slice(0, KEPT));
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
