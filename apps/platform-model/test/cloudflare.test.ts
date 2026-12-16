// The Cloudflare deployment (statewalker/statewalker-root#742): the app runtime's Worker with
// service bindings to one Worker per fragment server half, its wrangler configurations generated
// from the catalog (@statewalker/core.host.workerd). `node scripts/run.ts cloudflare` runs the scenario
// over them under `wrangler dev`; here, the generator and the runtime's side of the bindings.

import {
  cloudflareConfig,
  type FragmentService,
  fragmentBinding,
  fragmentsOverServices,
  runtimeOf,
  workerNameOf,
} from "@statewalker/core.host.workerd";
import { newCatalog } from "@statewalker/core.kernel";
import { describe, expect, it } from "vitest";
import { catalog } from "../apps/catalog.ts";

const serverHalves = [...catalog.fragments.values()]
  .filter((f) => f.server)
  .map((f) => f.id)
  .sort();

describe("cloudflareConfig: the Workers and their bindings, from the catalog", () => {
  const config = cloudflareConfig(catalog, { prefix: "pm", compatibilityDate: "2026-11-01" });

  it("one Worker per fragment with a server half, and none for the others", () => {
    expect(serverHalves.length).toBeGreaterThan(0);
    expect(config.fragments.map((f) => f.id).sort()).toEqual(serverHalves);
    for (const f of config.fragments) {
      expect(f.config.name).toBe(workerNameOf("pm", f.id));
      expect(f.config.durable_objects.bindings).toEqual([
        { name: "INSTANCE", class_name: "FragmentDO" },
      ]);
      expect(f.config.migrations).toEqual([{ tag: "v1", new_sqlite_classes: ["FragmentDO"] }]);
      // reached only through the app runtime's service binding: no public URL
      expect(f.config.workers_dev).toBe(false);
    }
  });

  it("the app runtime's Worker: the runtime and profile classes, a service binding per fragment Worker", () => {
    const { runtime } = config;
    expect(runtime.name).toBe("pm");
    expect(runtime.durable_objects.bindings).toEqual([
      { name: "RUNTIME", class_name: "AppRuntimeDO" },
      { name: "PROFILE", class_name: "ProfileDO" },
    ]);
    expect(runtime.migrations).toEqual([
      { tag: "v1", new_sqlite_classes: ["AppRuntimeDO", "ProfileDO"] },
    ]);
    expect(runtime.services).toEqual(
      config.fragments.map((f) => ({
        binding: fragmentBinding(f.id),
        service: f.config.name,
        entrypoint: "FragmentEntrypoint",
      })),
    );
    // no FRAGMENT namespace: the instances live in their fragments' Workers
    expect(JSON.stringify(runtime)).not.toContain('"FRAGMENT"');
  });

  it("names Workers and bindings as Cloudflare accepts them", () => {
    expect(workerNameOf("pm", "org.statewalker.fsm-process")).toBe(
      "pm-org-statewalker-fsm-process",
    );
    expect(fragmentBinding("org.statewalker.fsm-process")).toBe(
      "FRAGMENT__ORG_STATEWALKER_FSM_PROCESS",
    );
    for (const f of config.fragments) expect(f.config.name).toMatch(/^[a-z0-9][a-z0-9-]{0,62}$/);
  });

  it("refuses a catalog whose fragment ids map to one binding", () => {
    const server = { ping: () => "pong" };
    const twins = newCatalog(
      [],
      [
        { id: "org.statewalker.a-b", version: "1.0.0", server },
        { id: "org.statewalker.a.b", version: "1.0.0", server },
      ],
    );
    expect(() =>
      cloudflareConfig(twins, { prefix: "pm", compatibilityDate: "2026-11-01" }),
    ).toThrow(
      /org\.statewalker\.a-b.*org\.statewalker\.a\.b|org\.statewalker\.a\.b.*org\.statewalker\.a-b/,
    );
  });

  it("refuses a prefix Cloudflare would not take as a Worker name", () => {
    expect(() =>
      cloudflareConfig(catalog, { prefix: "Platform_Model", compatibilityDate: "2026-11-01" }),
    ).toThrow(/Worker name/);
  });
});

describe("fragmentsOverServices: the runtime's FRAGMENT namespace over service bindings", () => {
  const calls: unknown[][] = [];
  const service = (tag: string): FragmentService => ({
    call: async (name, method, args) => {
      calls.push([tag, name, method, args]);
      return tag;
    },
  });
  const env = {
    [fragmentBinding("system.files")]: service("files"),
    [fragmentBinding("org.statewalker.markdown")]: service("markdown"),
  };

  it("calls the instance through its fragment's binding, by the instance's name", async () => {
    const ns = fragmentsOverServices(env);
    expect(
      await ns
        .getByName("alice/notes/system.files")
        .call("invoke", ["alice/notes", "system.files", "read", ["a.md"]]),
    ).toBe("files");
    expect(await ns.getByName("bob/notes/org.statewalker.markdown").call("stats", [])).toBe(
      "markdown",
    );
    expect(calls).toEqual([
      [
        "files",
        "alice/notes/system.files",
        "invoke",
        ["alice/notes", "system.files", "read", ["a.md"]],
      ],
      ["markdown", "bob/notes/org.statewalker.markdown", "stats", []],
    ]);
  });

  it("fails a fragment the deployment has no Worker for", async () => {
    const ns = fragmentsOverServices(env);
    await expect(
      ns.getByName("alice/notes/org.statewalker.image").call("stats", []),
    ).rejects.toThrow(/No Worker for fragment "org\.statewalker\.image"/);
  });

  it("answers no fetch: instances have no route", async () => {
    const res = await fragmentsOverServices(env)
      .getByName("alice/notes/system.files")
      .fetch(new Request("http://local/"));
    expect(res.status).toBe(404);
  });
});

describe("runtimeOf: a fragment Worker reaches only instances of its own fragment", () => {
  it("takes the app runtime from an instance name of this fragment", () => {
    expect(runtimeOf("alice/notes/system.files", "system.files")).toBe("alice/notes");
  });

  it("refuses another fragment's instance, or a name with no app runtime", () => {
    expect(runtimeOf("alice/notes/org.statewalker.markdown", "system.files")).toBeUndefined();
    expect(runtimeOf("alice/notes/xsystem.files", "system.files")).toBeUndefined();
    expect(runtimeOf("/system.files", "system.files")).toBeUndefined();
    expect(runtimeOf("alice//system.files", "system.files")).toBeUndefined();
    expect(runtimeOf("system.files", "system.files")).toBeUndefined();
  });
});
