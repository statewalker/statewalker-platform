// Composition: fragments join and leave a running application, and their commands and views come
// and go with them (lib/demos/composition-model.ts, the Why page's demo).
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { expect, test } from "vitest";
import { OPTIONAL, startComposition } from "../lib/demos/composition-model.ts";

test("the template runs hello; tally joins with its commands and view, then leaves", async () => {
  const app = await startComposition();
  expect(OPTIONAL.map((o) => o.id)).toEqual(["org.statewalker.tally", "org.statewalker.todos"]);
  let state = await app.state();
  expect(state.installed).toContain("org.statewalker.hello");
  expect(state.installed).not.toContain("org.statewalker.tally");
  expect(state.commands.map((c) => c.id)).not.toContain("org.statewalker.tally/increment");

  state = await app.install("org.statewalker.tally");
  expect(state.installed).toContain("org.statewalker.tally");
  expect(state.commands.map((c) => c.id)).toContain("org.statewalker.tally/increment");
  const tally = state.views.find((v) => v.fragment === "org.statewalker.tally");
  expect(tally?.surfaceId).toBeTruthy();

  // its view is live on a connection; removing the fragment takes the view away
  const tab = new Subscriber("tab", await app.host.connect(app.runtime));
  await tab.until(() => tab.surfaces().includes(tally?.surfaceId as string));
  state = await app.remove("org.statewalker.tally");
  expect(state.installed).not.toContain("org.statewalker.tally");
  expect(state.commands.map((c) => c.id)).not.toContain("org.statewalker.tally/increment");
  expect(state.views.map((v) => v.fragment)).not.toContain("org.statewalker.tally");
  await tab.until(() => !tab.surfaces().includes(tally?.surfaceId as string));
  await app.host.close();
});

test("a fragment another requires cannot be removed", async () => {
  const app = await startComposition();
  await expect(app.remove("system.l10n")).rejects.toThrow(/required by/);
  await app.host.close();
});
