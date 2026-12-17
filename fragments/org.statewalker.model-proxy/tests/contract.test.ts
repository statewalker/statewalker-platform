// The fragment's contract as a package: its id is its api's ID, its commands are under that id,
// and no agent gets them (the key is the user's).

import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.model-proxy; its commands are under it, none for agents", () => {
  expect(fragment.id).toBe(api.ID);
  for (const c of [api.SetProviderKey, api.ClearProviderKey]) {
    expect(c.id.startsWith(`${api.ID}/`)).toBe(true);
    expect(c.expose).toBeUndefined();
  }
  expect(api.VAULT_KEY).toBe(`${api.ID}/api-key`);
});
