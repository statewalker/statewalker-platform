// The tally on its own test application (statewalker-platform#338): the fragment and what it
// requires (system.l10n's L10n; the runtime's Views), in an app runtime of the in-process host,
// tested through its commands as every caller runs them.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import { expect, test } from "vitest";
import { CountTally, Increment, ResetTally, ShowTally, TALLY_VIEW } from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const tally = await fragmentPackage(new URL("..", import.meta.url));

const tallyApp = () => testApplication([l10n, tally]);

test("increment counts in the fragment's instance; the count survives a sleep; reset", async () => {
  const app = await tallyApp();
  expect(await app.run(CountTally)).toEqual({ count: 0 });
  expect(await app.run(Increment)).toEqual({ count: 1 });
  expect(await app.run(Increment)).toEqual({ count: 2 });
  app.sleep();
  expect(await app.run(CountTally)).toEqual({ count: 2 });
  expect(await app.run(ResetTally)).toEqual({ count: 0 });
  expect(await app.run(CountTally)).toEqual({ count: 0 });
  app.sleep();
});

test("the view shows the count, and its +1 is the increment command", async () => {
  const app = await tallyApp();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowTally);
  expect(surfaceId).toBe(TALLY_VIEW);
  await tab.until(() => tab.model(surfaceId)?.count === 0);
  await tab.act(surfaceId, "increment");
  await tab.until(() => tab.model(surfaceId).count === 1);
  await app.run(Increment);
  await tab.until(() => tab.model(surfaceId).count === 2);
  expect(await app.run(CountTally)).toEqual({ count: 2 });
  app.sleep();
});

test("no tally command is an agent's tool: the tally is a person's", async () => {
  const app = await tallyApp();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools.filter((t) => t.startsWith("org_statewalker_tally__"))).toEqual([]);
  app.sleep();
});
