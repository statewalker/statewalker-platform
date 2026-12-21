// A host's bindings reach a fragment's server half only when the fragment declares them
// (statewalker-platform#413): `bindings: { loader: true }` gives its server methods `ctx.loader`,
// the host's Worker Loader, when the host has one; a fragment that does not declare it never sees
// it, and on a host without one it is undefined.

import {
  type Application,
  adapter,
  adapterToken,
  command,
  commandToken,
  defineFragment,
  defineServer,
  newCatalog,
  type Remote,
  type WorkerLoader,
} from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import { expect, test } from "vitest";
import { localHost } from "../src/index.js";

const Probe = (id: string) =>
  commandToken(`${id}/probe`, {
    title: "Probe",
    input: s.json<Record<string, never>>({ type: "object" }),
    output: s.json<string>({}),
  });

/** Each fragment's gateway to its server part. */
const Server = (id: string) => adapterToken<Remote<typeof server>>(`${id}/server`);
const server = defineServer({
  probe: async (ctx) => {
    if (!ctx.loader) return "none";
    const worker = ctx.loader.get("probe", () => ({ mainModule: "a.js", modules: { "a.js": "" } }));
    return (await worker.getEntrypoint().fetch("http://probe/")).text();
  },
});

const probing = (id: string, declares: boolean) =>
  defineFragment({
    id,
    ...(declares ? { bindings: { loader: true as const } } : {}),
    server,
    contributes: [
      adapter<Remote<typeof server>, typeof server>(Server(id), (f) => f.server),
      command(Probe(id), async (ctx) => ctx.get(Server(id)).probe()),
    ],
  });

const asks = probing("org.example.asks", true);
const silent = probing("org.example.silent", false);
const app: Application = {
  id: "org.example.bindings",
  version: "1.0.0",
  fragments: [asks.id, silent.id],
};

/** A Worker Loader whose loaded Workers answer with the id they were loaded as. */
const loader: WorkerLoader = {
  get: (id) => ({
    getEntrypoint: () => ({ fetch: async () => new Response(`loaded ${id}`) }),
  }),
};

async function probe(h: ReturnType<typeof localHost>, id: string) {
  await h.api("runtime", "alice/b", "create", {
    id: "alice/b",
    owner: "alice",
    application: app.id,
  });
  return h.api("runtime", "alice/b", "run", Probe(id).id, {});
}

test("a fragment that declares the loader binding gets the host's Worker Loader", async () => {
  const h = localHost(newCatalog([app], [asks, silent]), { bindings: { loader } });
  expect(await probe(h, asks.id)).toBe("loaded probe");
});

test("a fragment that does not declare it never sees it", async () => {
  const h = localHost(newCatalog([app], [asks, silent]), { bindings: { loader } });
  expect(await probe(h, silent.id)).toBe("none");
});

test("on a host without a Worker Loader, the declared binding is undefined", async () => {
  const h = localHost(newCatalog([app], [asks, silent]));
  expect(await probe(h, asks.id)).toBe("none");
});
