// The page's side of its engine, over a worker that is told what to answer.

import { afterEach, expect, test, vi } from "vitest";
import { PageEngine } from "../client/engine.js";
import type { Asked, Told } from "../src/engine/page-worker.js";

afterEach(() => vi.unstubAllGlobals());

test("an engine that ended for want of memory opens its files again for the next question", async () => {
  let opened = 0;
  class FakeWorker {
    onmessage: ((event: { data: Told }) => void) | null = null;
    #ended = false;
    postMessage(asked: Asked) {
      if ("stop" in asked) return;
      if ("open" in asked) opened++;
      if ("query" in asked && asked.query.sql === "big") this.#ended = true;
      const problem = { code: "memory", message: "", broken: true };
      const { id } = asked;
      const data = this.#ended
        ? { id, problem }
        : { id, value: "query" in asked && asked.query.sql };
      queueMicrotask(() => this.onmessage?.({ data }));
    }
    terminate() {}
  }
  vi.stubGlobal("Worker", FakeWorker);
  const engine = new PageEngine();
  await engine.open([]);
  await expect(engine.query("big", 1)).rejects.toMatchObject({ code: "memory" });
  expect(await engine.query("small", 1)).toBe("small");
  expect(await engine.query("other", 1)).toBe("other");
  expect(opened).toBe(2);
});
