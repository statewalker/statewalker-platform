// The fragment's contract as a package: its id is its api's ID; it contributes one builder of
// that id, which the build fragment runs, and the nature of an Astro site; its server half keeps
// the builder's state and builds in a Worker its host's Worker Loader loads, which it declares.

import { fileURLToPath } from "node:url";
import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { declaredContributions } from "@statewalker/core.sdk";
import { Builder } from "@statewalker/fragment.build/api";
import { Nature } from "@statewalker/system.files/api";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { AstroServer, ID } from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));
const contributed = declaredContributions(runtimeHalf) ?? [];

test("the fragment is org.statewalker.build-astro, its api's ID", () => {
  expect(ID).toBe("org.statewalker.build-astro");
  expect(fragment.id).toBe(ID);
});

test("it contributes its builder and its nature, keeping its state in its instance", () => {
  const ids = contributed.map((c) => (c as { id?: string }).id);
  // its own adapter first: its instance, as the runtime (ADR fragment-declaration-api)
  expect(ids).toEqual([AstroServer.id, Builder.id, Nature.id]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["rpc", "place", "build"]);
});

test("it declares the host's Worker Loader, for its server half (ctx.loader)", () => {
  expect(fragment.bindings).toEqual({ loader: true });
});

// the amended declaration API (statewalker/statewalker-root#1022): its Nature and Builder facts
// are data on `provide`, read with no link, nothing created and nothing run
test("its builder's and its nature's facts are data, read with nothing created", () => {
  const facts = Object.fromEntries(
    contributed.map((c) => [(c as { id?: string }).id, (c as { facts?: unknown }).facts]),
  );
  expect(facts[Builder.id]).toEqual({ id: ID, title: "Astro site", version: "1" });
  expect(facts[Nature.id]).toEqual({
    id: ID,
    title: "Astro site",
    fragments: ["org.statewalker.build", ID],
  });
  expect(JSON.parse(JSON.stringify(facts))).toEqual(facts);
});

test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(fragment.version).toBe("0.0.0");
});

test("the runtime half carries no compiler", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../src/index.ts", import.meta.url)),
    external: (id) => /^@statewalker\/core\.|^@statewalker\/fragment\.[^/]+\/api$|^node:/.test(id),
    logLevel: "silent",
  });
  const { output } = await bundle.generate({ format: "esm" });
  await bundle.close();
  const modules = output.flatMap((o) =>
    o.type === "chunk"
      ? Object.entries(o.modules).flatMap(([id, m]) => (m.renderedLength ? [id] : []))
      : [],
  );
  expect(modules.length).toBeGreaterThan(3);
  expect(
    modules.filter((id) => /vendor|webrun-bundler|esbuild-wasm|sucrase|acorn|emnapi/.test(id)),
  ).toEqual([]);
});
