// The fragment's contract as a package: its id is its api's ID; it contributes one builder of
// that id, which the build fragment runs, and the nature of a Worker project.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { declaredContributions } from "@statewalker/core.kernel";
import { Builder } from "@statewalker/fragment.build/api";
import { Nature } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID, State } from "../src/api.js";
import runtimeHalf from "../src/index.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the fragment is org.statewalker.build-bundle, its api's ID", () => {
  expect(ID).toBe("org.statewalker.build-bundle");
  expect(fragment.id).toBe(ID);
});

test("it contributes its builder and its nature, keeping its state in its instance", () => {
  const ids = (declaredContributions(runtimeHalf) ?? []).map((c) => (c as { id?: string }).id);
  // its own adapter first: its instance, as the runtime (ADR fragment-declaration-api)
  expect(ids).toEqual([State.id, Builder.id, Nature.id]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["rpc"]);
});

// the amended declaration API (statewalker/statewalker-root#1022): what it builds and what it
// detects are data on their providers, read with no link, nothing created and nothing run
test("its builder's and its nature's facts are data, read with nothing created", () => {
  const facts = Object.fromEntries(
    (declaredContributions(runtimeHalf) ?? []).map((c) => [
      (c as { id?: string }).id,
      (c as { facts?: unknown }).facts,
    ]),
  );
  expect(facts[Builder.id]).toEqual({ id: ID, title: "Server bundle", version: "1" });
  expect(facts[Nature.id]).toEqual({
    id: ID,
    title: "Server bundle",
    fragments: ["org.statewalker.build", ID],
  });
});

test("the runtime half stands alone; the package pairs it with its server part and version", () => {
  expect(runtimeHalf.server).toBeUndefined();
  expect(runtimeHalf.version).toBeUndefined();
  expect(fragment.version).toBe("0.0.0");
});
