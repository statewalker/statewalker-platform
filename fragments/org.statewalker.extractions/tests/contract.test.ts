// The fragment's contract as a package: its id is its api's ID, its server part is paired with it, and it
// contributes its commands, the menu entry and the view of a definition, its problems and its help. Other code calls ./extract.

import { fragmentPackage } from "@statewalker/core.host.node/testing";
import { contractProblems, declaredContributions } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import fragment from "../src/index.js";

test("the fragment is org.statewalker.extractions, with its commands and its server part", async () => {
  expect(fragment.id).toBe(api.ID);
  expect(
    [
      api.Run,
      api.Ask,
      api.Try,
      api.Status,
      api.Suggest,
      api.Allow,
      api.AskAllow,
      api.Forbid,
      api.Grid,
      api.ChangeColumn,
      api.Locate,
      api.Export,
    ].map((c) => c.id),
  ).toEqual(
    [
      "run",
      "ask",
      "try",
      "status",
      "suggest",
      "allow",
      "ask-allow",
      "forbid",
      "grid",
      "change-column",
      "locate",
      "export",
    ].map((name) => `${api.ID}/${name}`),
  );
  expect(JSON.stringify(declaredContributions(fragment))).toContain(api.Run.id);
  const paired = await fragmentPackage(new URL("..", import.meta.url));
  expect(paired.server).toBeDefined();
  // running jobs store these names
  expect(paired.bindings?.workflows?.map((w) => w.name)).toEqual(["fill"]);
  expect(Object.keys(paired.steps ?? {}).sort()).toEqual([
    "begin",
    "finish",
    "read",
    "send",
    "write",
  ]);
  expect(contractProblems(api)).toEqual([]);
  expect(paired.version).toBe("0.0.0");
});
