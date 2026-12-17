// The processes application (statewalker-root#792, #645 Q2, #762 step 6): statewalker-fsm's
// explorer and debugger apps as one application on the platform, over the fragment
// org.statewalker.fsm-process. Its end-to-end tests, ported from the apps' suites, are below
// (each named after the test it ports); they run on every host in scripts/scenario.ts too.

import { ID as FSM } from "@statewalker/fragment.fsm-process/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";
import { processesApp } from "../apps/processes.ts";

test("the processes application is the workbench and the FSM process fragment, translated", () => {
  expect(processesApp.id).toBe("org.statewalker.app.processes");
  expect(processesApp.fragments).toEqual(["system.l10n", "system.workbench", FSM]);
  expect(catalog.applications.get(processesApp.id)).toBe(processesApp);
  for (const id of processesApp.fragments) expect(catalog.fragments.has(id), id).toBe(true);
  expect(catalog.fragments.has(`${FSM}.l10n`)).toBe(true);
});
