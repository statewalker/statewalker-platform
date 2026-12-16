// The exports the client half shows, kept in step with its server half's DO
// (statewalker/statewalker-platform#160): a read of the list that was sent before a save answered
// never drops that save, whichever answers last.

/** One export, as the server half keeps it. */
export interface Export {
  readonly id: number;
  readonly count: number;
  readonly text: string;
  readonly at: number;
}

/** The server half's answer to a path (`exports`), or its error. */
export type ServerCall = (path: string, init?: RequestInit) => Promise<unknown>;

export interface ExportsStore {
  /** The exports, oldest first. */
  exports(): readonly Export[];
  /** The last read's error, cleared by the next read that answers. */
  failure(): string | undefined;
  subscribe(listener: () => void): () => void;
  /** Tells the subscribers something else they show changed (the Exports view's run). */
  notify(): void;
  /** Read the exports again from the server half. */
  refresh(): Promise<void>;
  /** Export `notes`: the server half keeps it, and it is listed at once. */
  save(notes: readonly { text: string }[], callId?: string): Promise<Export>;
}

export function createExportsStore(call: ServerCall): ExportsStore {
  let exports: readonly Export[] = [];
  let failure: string | undefined;
  const listeners = new Set<() => void>();
  const changed = () => {
    for (const listener of [...listeners]) listener();
  };
  // The saves each read in flight has not seen (it may have been answered before they were kept).
  const reads = new Set<Export[]>();
  /** `list` with `saved` in it, by id, oldest first. */
  const merged = (list: readonly Export[], saved: readonly Export[]) => {
    const byId = new Map(list.map((e) => [e.id, e]));
    for (const e of saved) byId.set(e.id, e);
    return [...byId.values()].sort((a, b) => a.id - b.id);
  };
  return {
    exports: () => exports,
    failure: () => failure,
    notify: changed,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    async refresh() {
      const unseen: Export[] = [];
      reads.add(unseen);
      try {
        const read = ((await call("exports")) as { exports: Export[] }).exports;
        exports = merged(read, unseen);
        failure = undefined;
      } catch (error) {
        failure = error instanceof Error ? error.message : String(error);
      } finally {
        reads.delete(unseen);
      }
      changed();
    },
    async save(notes, callId) {
      const saved = (await call("exports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          notes: notes.map(({ text }) => ({ text })),
          ...(callId ? { call: callId } : {}),
        }),
      })) as Export;
      for (const unseen of reads) unseen.push(saved);
      exports = merged(exports, [saved]);
      changed();
      return saved;
    },
  };
}
