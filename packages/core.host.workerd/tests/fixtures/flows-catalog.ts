// The catalog of the Workflows test application (tests/fragment-workflows.test.ts): two fragments
// with a Workflow each (core.app-runtime/testing `flowsFragment`).

import { flowsFragment } from "@statewalker/core.app-runtime/testing";
import { type Application, newCatalog } from "@statewalker/core.kernel";

export const FLOWS = "org.example.flows";
export const OTHER = "org.example.other-flows";
export const flowsApp: Application = {
  id: "org.example.app.flows",
  version: "1.0.0",
  fragments: [FLOWS, OTHER],
};
export const catalog = newCatalog([flowsApp], [flowsFragment(FLOWS), flowsFragment(OTHER)]);
