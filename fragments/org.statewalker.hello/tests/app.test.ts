// The hello fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.l10n's L10n; the runtime's Views), with system.workbench for its greeting
// setting, driven through its commands and
// its view, signed in through the edge: greet answers with the greeting setting and counts, its
// name checked; the count survives a sleep; the Hello view greets the name typed in it; agents and
// MCP reach greet and the count, not the view; a stranger is refused.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { CountGreetings, Greet, HELLO_VIEW, ShowHello } from "../src/api.js";
import hello from "../src/index.js";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function helloRuntime() {
  const app = await testApplication([l10n, workbench, hello], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("greet answers with the greeting setting and counts; the count survives a sleep", async () => {
  const { app, run } = await helloRuntime();
  expect(await run(Greet, { name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
  await run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
  expect(await run(Greet, { name: " Bob " })).toEqual({ message: "Hi, Bob!", count: 2 });
  await expect(run(Greet, { name: "  " })).rejects.toThrow(/1 to 100/);
  await expect(run(Greet, { name: "x".repeat(101) })).rejects.toThrow(/1 to 100/);
  app.sleep();
  expect(await run(CountGreetings)).toEqual({ count: 2, last: "Bob" });
}, 60_000);

test("the Hello view greets the name typed in it, and shows the count", async () => {
  const { app, run } = await helloRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowHello);
  expect(surfaceId).toBe(HELLO_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).count).toBe("Greetings so far: 0");
  await tab.write(surfaceId, "/name", "Grace");
  expect(await tab.act(surfaceId, "greet")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).message === "Hello, Grace!");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

test("agents and MCP reach greet and the count, not the view; a stranger is refused", async () => {
  const { app } = await helloRuntime();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_hello__greet", "org_statewalker_hello__greetings"]),
  );
  expect(tools).not.toContain("org_statewalker_hello__show");
  await expect(app.runAs("mallory", Greet, { name: "Eve" })).rejects.toThrow();
  expect(await app.run(CountGreetings)).toEqual({ count: 0, last: null });
}, 60_000);
