// The host's one Workflow class (statewalker/statewalker-root#983, fragment-supervisor.ts
// `fragmentWorkflowClass`), host-free: which code an instance loads, and how it ends without it.
// It runs on workerd and CellB in devkit.app-shell.node's tests/run-time-workflows.test.ts.

import type { StoredArchive } from "@statewalker/core.app-runtime";
import {
  scopedWorkflow,
  type Workflow,
  type WorkflowCode,
  type WorkflowCreateOptions,
} from "@statewalker/core.kernel";
import { expect, test } from "vitest";
import { codeIdOf, fragmentWorkflowClass } from "../src/fragment-supervisor.js";

const ID = "org.example.x";
const half = { file: "server.0123456789abcdef.js", hash: "0123456789abcdef", imports: [] };
const archive: StoredArchive = {
  manifest: {
    id: ID,
    version: "1.0.0",
    package: "@example/x",
    halves: { runtime: half, server: half },
  },
  files: { [half.file]: "" },
};

/** The event of an instance the fragment creates, as the engine hands it to the class. */
async function eventOf(options: { job?: boolean; code?: WorkflowCode }) {
  let made: WorkflowCreateOptions = {};
  const binding = {
    create: async (o: WorkflowCreateOptions) => {
      made = o;
      return { id: o.id };
    },
  } as unknown as Workflow;
  await scopedWorkflow(binding, "alice/rt", ID, "flow", options).create({ id: "i", params: 7 });
  return { payload: made.params, instanceId: made.id as string, timestamp: new Date(0) };
}

/** Runs the class for `event` on a host whose store holds `stored`. */
async function run(event: unknown, stored: StoredArchive | undefined) {
  const asked: unknown[] = [];
  const calls: unknown[] = [];
  const env = {
    STORE: {
      getByName: () => ({
        call: async (_: string, args: unknown[]) => {
          asked.push(args);
          return stored;
        },
      }),
    },
    LOADER: {
      get: (id: string) => ({
        getEntrypoint: (name: string) => ({
          run: async (forwarded: object) => ({ id, name, ...forwarded }),
        }),
      }),
    },
  };
  const fragments = {
    getByName: (name: string) => ({
      call: async (...a: unknown[]) => {
        calls.push([name, ...a]);
        return { cancelled: false };
      },
    }),
  };
  const Flow = fragmentWorkflowClass({ modules: {}, imports: {} }, () => fragments as never);
  const flow = new Flow({ exports: {} } as never, env as never) as {
    run(event: unknown, step: unknown): Promise<unknown>;
  };
  const result = await flow.run(event, {}).catch((e: Error) => e.message);
  return { result, asked, calls };
}

const code = { owner: "alice", archive: "feedfeedfeedfeed" };

test("an instance runs the archive it was created with, in the worker of its fragment's facets", async () => {
  const { result, asked } = await run(await eventOf({ code }), archive);
  expect(asked).toEqual([["alice", ID, code.archive]]);
  expect(result).toEqual({
    id: codeIdOf(ID, archive.manifest),
    name: "WorkflowRunner",
    workflow: "flow",
    appRuntime: "alice/rt",
    event: { payload: 7, instanceId: "i", timestamp: new Date(0) },
  });
});

test("its archive gone from the store, the instance ends in error, and a job's record says so", async () => {
  const error = `No archive ${ID}@${code.archive} in the store`;
  const plain = await run(await eventOf({ code }), undefined);
  expect(plain).toMatchObject({ result: error, calls: [] });
  const job = await run(await eventOf({ code, job: true }), undefined);
  expect(job.result).toBe(error);
  expect(job.calls).toEqual([
    [`alice/rt/${ID}`, "jobReport", ["alice/rt", ID, "i", { status: "errored", error }]],
  ]);
});

test("an instance with no code of its own, or an envelope that lies about whose it is, is refused", async () => {
  const none = await run(await eventOf({}), archive);
  expect(none.result).toMatch(/not a loaded fragment's Workflow/);
  // the id's scope names the runtime, the fragment and the Workflow: none can be swapped
  const event = await eventOf({ code });
  const sealed = event.payload as Record<string, Record<string, unknown>>;
  for (const lie of [{ appRuntime: "bob/rt" }, { fragment: "org.example.y" }, { workflow: "g" }]) {
    const forged = {
      ...sealed,
      "statewalker.workflow": { ...sealed["statewalker.workflow"], ...lie },
    };
    const { result, asked } = await run({ ...event, payload: forged }, archive);
    expect(result).toMatch(/not a loaded fragment's Workflow/);
    expect(asked).toEqual([]);
  }
});
