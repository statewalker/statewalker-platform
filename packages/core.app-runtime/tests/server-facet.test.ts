// A server half loaded at run time (statewalker/statewalker-root#981): the supervisor's
// FragmentCell keeps the platform's part (the envelope and the access checks made with it, the key
// registry, the purge) and the facet's ServerFacetCell runs the fragment's code over storage of its
// own. Host-free: the facet is called in process here, as core.host.workerd calls it over RPC.

import { readFileSync } from "node:fs";
import {
  defineServer,
  newCatalog,
  openWorkflowEvent,
  type ServerContext,
  type Workflow,
  type WorkflowCreateOptions,
  type WorkflowRun,
  workflow,
  workflowOf,
} from "@statewalker/core.kernel";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { describe, expect, it } from "vitest";
import { type Env, FragmentCell, type LoadedServers, ServerFacetCell } from "../src/index.js";

const RT = "alice/rt";
const ID = "org.example.loaded";

const flow = workflow(async ({ payload }: WorkflowRun<number, never>) => payload);
const undeclared = workflow(async () => 0);

const methods = {
  flow: async (ctx: ServerContext, id: string) => {
    const made = await workflowOf(ctx, flow).create({ id, params: 7 });
    return (await workflowOf(ctx, flow).get(made.id)).status();
  },
  undeclared: async (ctx: ServerContext) => workflowOf(ctx, undeclared).create(),
  runs: (ctx: ServerContext) => [ctx.workflows !== undefined, ctx.jobs !== undefined],
  who: async (ctx: ServerContext, uri: string) => ({
    appRuntime: ctx.appRuntime,
    key: ctx.key ?? null,
    envelope: ctx.envelope,
    access: await ctx.access.check([uri]),
  }),
  inc: (ctx: ServerContext) => {
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS n (v INTEGER)");
    ctx.storage.sql.exec("INSERT INTO n (v) VALUES (1)");
    return ctx.storage.sql.exec("SELECT COUNT(*) AS c FROM n").toArray()[0]?.c;
  },
  relay: (ctx: ServerContext, key: string) =>
    (ctx.instances.get(key) as unknown as { inc(): Promise<number> }).inc(),
  keys: (ctx: ServerContext) => ctx.instances.keys(),
};
const server = defineServer(methods, { workflows: { flow } });

/** A host of instances: each a supervisor's cell over its own storage, and a facet beside it. */
function host(workflows?: Workflow) {
  const calls: [string, string, unknown[]][] = [];
  const runtimes = {
    getByName: (name: string) => ({
      call: async (method: string, args: unknown[]) => {
        calls.push([name, method, args]);
        if (method === "accessCheck") return { [(args[1] as string[])[0] ?? ""]: "read" };
        return undefined;
      },
    }),
  } as unknown as Env["RUNTIME"];
  const objects = new Map<string, { cell: FragmentCell; facet: ServerFacetCell }>();
  const fragments = {
    getByName: (name: string) => ({
      call: async (method: string, args: unknown[]) =>
        (object(name).cell as unknown as Record<string, (...a: unknown[]) => unknown>)[method]?.(
          ...args,
        ),
    }),
  } as unknown as Env["FRAGMENT"];
  const object = (name: string) => {
    let o = objects.get(name);
    if (!o) {
      const facet = new ServerFacetCell(newFakeDoStorage(), server);
      const loaded: LoadedServers = {
        of: async (_rt, id) =>
          id === ID
            ? {
                code: { owner: "alice", archive: "0123456789abcdef" },
                has: async (m) => facet.has(m),
                run: (m, a, call, h) => facet.run(m, a, call, h),
              }
            : undefined,
        purge: () => facet.purge(),
        ...(workflows ? { workflows } : {}),
      };
      const cell = new FragmentCell(
        newFakeDoStorage(),
        newCatalog([], []),
        runtimes,
        undefined,
        {},
        fragments,
        loaded,
      );
      o = { cell, facet };
      objects.set(name, o);
    }
    return o;
  };
  return { calls, object };
}

describe("a loaded server half", () => {
  it("runs with the supervisor's envelope, and its access checks go to the call's runtime", async () => {
    const h = host();
    const main = h.object(`${RT}/${ID}`).cell;
    const answer = await main.invoke(RT, ID, "who", ["urn:x"], {
      appRuntime: RT,
      principal: "bob",
    });
    expect(answer).toEqual({
      appRuntime: RT,
      key: null,
      envelope: { appRuntime: RT, principal: "bob" },
      access: { "urn:x": "read" },
    });
    expect(h.calls).toEqual([
      [RT, "accessCheck", [{ appRuntime: RT, principal: "bob" }, ["urn:x"]]],
    ]);
  });

  it("keeps its data in the facet, and the key registry in the supervisor", async () => {
    const h = host();
    const main = h.object(`${RT}/${ID}`);
    expect(await main.cell.invoke(RT, ID, "inc", [])).toBe(1);
    // the main instance reaches a keyed one through the supervisors: it registers in the main one
    expect(await main.cell.invoke(RT, ID, "relay", ["b"])).toBe(1);
    expect(await main.cell.invoke(RT, ID, "keys", [])).toEqual(["b"]);
    expect(main.cell.kv.get("_instances/b")).toBe(true);
    expect(await h.object(`${RT}/${ID}:b`).cell.invoke(RT, ID, "inc", [], undefined, "b")).toBe(2);
    // the facet's table is not the supervisor's
    expect(Object.keys(main.cell.dump())).not.toContain("n");
  });

  it("is purged with its instance: the facet's storage, every keyed instance's too", async () => {
    const h = host();
    const main = h.object(`${RT}/${ID}`);
    await main.cell.invoke(RT, ID, "inc", []);
    await main.cell.invoke(RT, ID, "relay", ["b"]);
    await main.cell.purge();
    expect(main.cell.instanceKeys()).toEqual([]);
    expect(await main.cell.invoke(RT, ID, "inc", [])).toBe(1);
    expect(await h.object(`${RT}/${ID}:b`).cell.invoke(RT, ID, "inc", [], undefined, "b")).toBe(1);
  });

  it("runs its Workflows on the host's one Workflow, on the archive installed now", async () => {
    const made: WorkflowCreateOptions[] = [];
    const instance = (id: string) => ({ id, status: async () => ({ status: "queued" }) });
    const h = host({
      create: async (o: WorkflowCreateOptions) => {
        made.push(o);
        return instance(o.id as string);
      },
      get: async (id: string) => instance(id),
    } as unknown as Workflow);
    const main = h.object(`${RT}/${ID}`).cell;
    expect(await main.invoke(RT, ID, "flow", ["i"])).toEqual({ status: "queued" });
    const opened = await Promise.all(
      made.map((o) =>
        openWorkflowEvent({
          payload: o.params as object,
          instanceId: o.id as string,
          timestamp: new Date(),
        }),
      ),
    );
    const code = { owner: "alice", archive: "0123456789abcdef" };
    expect(opened).toMatchObject([
      {
        fragment: ID,
        workflow: "flow",
        appRuntime: RT,
        code,
        event: { payload: 7, instanceId: "i" },
      },
    ]);
    await expect(main.invoke(RT, ID, "undeclared", [])).rejects.toThrow(/has not declared/);
    // a keyed instance runs none, and neither does a host without the Workflow
    const keyed = h.object(`${RT}/${ID}:b`).cell;
    expect(await keyed.invoke(RT, ID, "runs", [], undefined, "b")).toEqual([false, false]);
    expect(await host().object(`${RT}/${ID}`).cell.invoke(RT, ID, "runs", [])).toEqual([
      false,
      false,
    ]);
  });

  it("answers no method its server half lacks", async () => {
    const main = host().object(`${RT}/${ID}`).cell;
    await expect(main.invoke(RT, ID, "nothing", [])).rejects.toThrow(
      `"${ID}" has no server method "nothing"`,
    );
  });
});

it("keeps the facet's modules small: none of the runtime's cells, of the jobs' stores", () => {
  const localOf = (file: string) => {
    const text = readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
    return [...new Set([...text.matchAll(/from "\.\/([^"]+)\.js"/g)].map((m) => m[1]))].sort();
  };
  expect(localOf("server-facet.ts")).toEqual(["files-backends", "kv", "purge", "workflow-run"]);
  expect(localOf("workflow-run.ts")).toEqual(["job-run"]);
  expect(localOf("job-run.ts")).toEqual([]);
});
