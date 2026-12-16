// statewalker/statewalker-platform#160: the Exports view showed "1 exports" after two, when its read
// of the list, sent before the second save answered, answered after it.
import { describe, expect, it } from "vitest";
import { createExportsStore, type Export } from "../fragments/notes-export/client/exports.js";

const at = (id: number): Export => ({ id, count: 1, text: `- ${id}`, at: id });

/** A server half whose answers the test releases, one by one, in any order. */
function server() {
  const kept: Export[] = [at(1)];
  const waiting: { path: string; method: string; answer: () => void }[] = [];
  const call = (path: string, init?: RequestInit) =>
    new Promise<unknown>((resolve) => {
      const method = init?.method ?? "GET";
      // What the server half answers is decided when the request reaches it, as the DO would.
      const body =
        method === "POST"
          ? (() => {
              const saved = at(kept.length + 1);
              kept.push(saved);
              return saved;
            })()
          : { exports: [...kept] };
      waiting.push({ path, method, answer: () => resolve(body) });
    });
  const release = (method: string) => {
    const i = waiting.findIndex((w) => w.method === method);
    const [w] = waiting.splice(i, 1);
    w?.answer();
  };
  return { call, release };
}

describe("the exports the view lists", () => {
  it("keeps a save that answered while an older read was in flight", async () => {
    const { call, release } = server();
    const store = createExportsStore(call);
    // The view opens: its read reaches the server half before the save does.
    const reading = store.refresh();
    const saving = store.save([{ text: "milk" }]);
    // The save answers first, then the read, with the list as it was before the save.
    release("POST");
    await saving;
    expect(store.exports().map((e) => e.id)).toEqual([2]);
    release("GET");
    await reading;
    expect(store.exports().map((e) => e.id)).toEqual([1, 2]);
  });

  it("takes what a read answers, the server half's list, for anything it holds", async () => {
    const { call, release } = server();
    const store = createExportsStore(call);
    const saving = store.save([{ text: "milk" }]);
    release("POST");
    await saving;
    const reading = store.refresh();
    release("GET");
    await reading;
    expect(store.exports().map((e) => e.id)).toEqual([1, 2]);
    expect(store.failure()).toBeUndefined();
  });
});
