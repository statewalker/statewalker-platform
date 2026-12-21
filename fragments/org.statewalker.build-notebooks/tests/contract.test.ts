// The fragment's contract as a package: its id is its api's ID; it contributes one builder of
// that id, which the build fragment runs, and the nature of a web page.

import { Builder } from "@statewalker/fragment.build/api";
import { Nature } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { ID, State } from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.build-notebooks, its api's ID", () => {
  expect(ID).toBe("org.statewalker.build-notebooks");
  expect(fragment.id).toBe(ID);
});

test("it contributes its builder and its nature, keeping its state in its instance", () => {
  const contributed = fragment.contributes?.({} as never) ?? [];
  const ids = contributed.map((c) => (c as { id?: string }).id);
  // its own adapter first: its instance, as the runtime (ADR fragment-declaration-api)
  expect(ids).toEqual([State.id, Builder.id, Nature.id]);
  expect(Object.keys(fragment.server ?? {})).toEqual(["rpc"]);
});
