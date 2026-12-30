// The Worker that runs a project's definition is used once: it is ended when it has answered and
// when it does not answer in time, and its CPU time is limited where the host does that
// (statewalker/statewalker-platform#837).

import type { ServerContext, WorkerCode } from "@statewalker/core.sdk";
import { afterEach, expect, test, vi } from "vitest";
import { runDefinition } from "../src/definition.js";

/** A loader whose Workers answer `answer`, and what became of them. */
function workers(answer: () => Promise<Response>) {
  const codes: WorkerCode[] = [];
  const dispose = vi.fn();
  const loader = {
    get(_id: string, code: () => WorkerCode) {
      codes.push(code());
      return { getEntrypoint: () => ({ fetch: answer }), dispose };
    },
  } as unknown as NonNullable<ServerContext["loader"]>;
  return { loader, codes, dispose };
}

afterEach(() => {
  vi.useRealTimers();
});

test("a definition's Worker is ended once it answered, also for two builds of the same code", async () => {
  const facts = { id: "org.example.a", commands: [], requires: [] };
  const { loader, codes, dispose } = workers(async () => Response.json({ facts }));
  const both = [runDefinition(loader, "a"), runDefinition(loader, "a")];
  expect(await Promise.all(both)).toEqual([facts, facts]);
  expect(codes).toHaveLength(1);
  expect(codes[0]?.limits).toEqual({ cpuMs: 10_000 });
  expect(dispose).toHaveBeenCalledTimes(1);
  await runDefinition(loader, "a");
  expect(dispose).toHaveBeenCalledTimes(2);
});

test("a definition that never ends fails the build, and its Worker is ended", async () => {
  vi.useFakeTimers();
  const { loader, codes, dispose } = workers(() => new Promise(() => {}));
  const failed = expect(runDefinition(loader, "b")).rejects.toThrow("did not end in 10 s");
  await vi.waitFor(() => expect(codes).toHaveLength(1));
  await vi.advanceTimersByTimeAsync(10_000);
  await failed;
  expect(dispose).toHaveBeenCalledTimes(1);
});
