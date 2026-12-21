// A server half loaded at run time (statewalker/statewalker-root#981): the supervisor's
// FragmentCell keeps the platform's part (the envelope and the access checks made with it, the key
// registry, the purge) and the facet's ServerFacetCell runs the fragment's code over storage of its
// own. Host-free: the facet is called in process here, as core.host.workerd calls it over RPC.

import { readFileSync } from "node:fs";
import { newCatalog, type ServerContext } from "@statewalker/core.kernel";
import { newFakeDoStorage } from "@statewalker/db-sqlite-do/fake";
import { describe, expect, it } from "vitest";
import { type Env, FragmentCell, type LoadedServers, ServerFacetCell } from "../src/index.js";

const RT = "alice/rt";
const ID = "org.example.loaded";

const server = {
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

/** A host of instances: each a supervisor's cell over its own storage, and a facet beside it. */
function host() {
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
                has: async (m) => facet.has(m),
                run: (m, a, call, h) => facet.run(m, a, call, h),
              }
            : undefined,
        purge: () => facet.purge(),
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

  it("answers no method its server half lacks", async () => {
    const main = host().object(`${RT}/${ID}`).cell;
    await expect(main.invoke(RT, ID, "nothing", [])).rejects.toThrow(
      `"${ID}" has no server method "nothing"`,
    );
  });
});

it("keeps the facet's modules small: none of the runtime's cells", () => {
  const text = readFileSync(new URL("../src/server-facet.ts", import.meta.url), "utf8");
  const local = [...text.matchAll(/from "(\.[^"]+)"/g)].map((m) => m[1]).sort();
  expect(local).toEqual(["./files-backends.js", "./kv.js", "./purge.js"]);
});
