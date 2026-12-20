// The Hello view follows the greetings through the typed change `GreetingsChanged`, never the
// server: the adapter (src/adapters.ts) announces what it changed, and relays what the server
// half counted by itself (a greeting later's Workflow). The view declares it (`on`) and the hub
// holds the one subscription, so a greeting from anywhere shows, a sleep needs no resubscribing,
// and nothing names the view.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import jobs from "@statewalker/system.jobs";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { test } from "vitest";
import { Greet, GreetLater, ShowHello } from "../src/api.js";
import hello from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function opened() {
  const app = await testApplication([l10n, workbench, jobs, hello], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.count === "Greetings so far: 0");
  return { app, run, tab, surfaceId };
}

test("a greeting by a command (an agent's, the JSON API's) shows in the open view", async () => {
  const { run, tab, surfaceId } = await opened();
  await run(Greet, { name: "Ada" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

test("a greeting the server half counts by itself (a Workflow) shows in the open view", async () => {
  const { run, tab, surfaceId } = await opened();
  await run(GreetLater, { name: "Lin", seconds: 1 });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1", 20_000);
}, 60_000);

test("after a sleep the reopened view follows the greetings with no resubscribing", async () => {
  const { app, run, surfaceId } = await opened();
  await run(Greet, { name: "Ada" });
  app.sleep();
  const tab = new Subscriber("tab-2", await app.connect());
  await tab.until(() => tab.model(surfaceId)?.count === "Greetings so far: 1");
  await run(Greet, { name: "Bob" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 2");
}, 60_000);
