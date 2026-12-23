// What the two supervisors share (statewalker/statewalker-root#981, #982; ADR
// generic-fragment-do-and-run-time-loaded-code points 2 and 3): one facet per supervising object,
// on one code id at a time. `FacetSlot` starts the facet on a code id, aborts it and starts it
// again when the code id changes (its SQLite stays: the facet keeps its name), deletes it with its
// storage, and tells what the object loaded since it woke, for the debug inspection: the rule is
// one dynamic worker per object (point 4).
//
// The fragment supervisor (fragment-supervisor.ts) and the runtime supervisor
// (runtime-supervisor.ts) each keep their own code ids, code and facet env.

/** A Worker Loader modules map: each module's source, by its name. */
export type ModulesMap = Record<string, string | { js: string }>;

/** The workerd compatibility date of the supervisors' dynamic workers. */
export const COMPATIBILITY_DATE = "2026-11-01";

/** A Durable Object's facets, as workerd and CellB give them (`ctx.facets`). */
export interface Facets<F = unknown> {
  get(name: string, start: () => Promise<{ class: unknown; id?: unknown }>): F;
  abort(name: string, reason: unknown): void;
  delete?(name: string): void | Promise<void>;
}

/** What a supervising object loaded since it woke: the code its facet runs, how often the facet
 * started, and the dynamic workers it asked the loader for (one, by the rule). */
export interface SlotStats {
  code: string | null;
  starts: number;
  workers: string[];
}

/** One facet `name` of a supervising object, on one code id at a time. */
export class FacetSlot<F = unknown> {
  #facets: Facets<F>;
  #name: string;
  #running: string | undefined;
  #starts = 0;
  #workers = new Set<string>();

  constructor(facets: Facets<F>, name: string) {
    this.#facets = facets;
    this.#name = name;
  }

  /** The code id the facet runs now, if it started since the object woke. */
  get running(): string | undefined {
    return this.#running;
  }

  /** The facet on `codeId`: started by `start` (which loads that code id's one dynamic worker);
   * on another code id than it runs, aborted first and started again, its storage kept. */
  get(codeId: string, start: () => Promise<{ class: unknown; id?: unknown }>): F {
    if (this.#running !== undefined && this.#running !== codeId) {
      this.#facets.abort(this.#name, new Error(`${this.#name}: the code is now ${codeId}`));
      this.#workers.delete(this.#running);
    }
    this.#running = codeId;
    return this.#facets.get(this.#name, async () => {
      this.#starts++;
      this.#workers.add(codeId);
      return start();
    });
  }

  /** Deletes the facet and its storage, whichever code it ran. */
  async delete(): Promise<void> {
    if (this.#running !== undefined) {
      this.#facets.abort(this.#name, new Error(`${this.#name}: deleted`));
      this.#workers.delete(this.#running);
    }
    this.#running = undefined;
    await this.#facets.delete?.(this.#name);
  }

  stats(): SlotStats {
    return { code: this.#running ?? null, starts: this.#starts, workers: [...this.#workers] };
  }
}
