// The template on the platform (statewalker/statewalker-root#763): its application runs the hello
// fragment in an app runtime of the in-process host, as on every other host. Greet answers and
// counts, the count survives the runtime's sleep, the Hello view greets the name typed in it, and
// agents reach greet over MCP.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { CountGreetings, Greet, HELLO_VIEW, ShowHello } from "@statewalker/fragment.hello/api";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { templateApp } from "../application.ts";
import { catalog } from "../catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/template";

async function templateRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", { id: RT, owner: "test", application: templateApp.id });
  return { h, run };
}

test("greet answers with the greeting setting and counts; the count survives a sleep", async () => {
  const { h, run } = await templateRuntime();
  expect(await run(Greet, { name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
  await run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
  expect(await run(Greet, { name: " Bob " })).toEqual({ message: "Hi, Bob!", count: 2 });
  await expect(run(Greet, { name: "  " })).rejects.toThrow(/1 to 100/);
  await expect(run(Greet, { name: "x".repeat(101) })).rejects.toThrow(/1 to 100/);
  h.sleep();
  expect(await run(CountGreetings)).toEqual({ count: 2, last: "Bob" });
});

test("the Hello view greets the name typed in it, and shows the count", async () => {
  const { h, run } = await templateRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowHello);
  expect(surfaceId).toBe(HELLO_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).count).toBe("Greetings so far: 0");
  await tab.write(surfaceId, "/name", "Grace");
  expect(await tab.act(surfaceId, "greet")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).message === "Hello, Grace!");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
  h.sleep();
});

test("agents reach greet and the count over MCP; the view's command is not exposed", async () => {
  const { h } = await templateRuntime();
  const tools = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_hello__greet", "org_statewalker_hello__greetings"]),
  );
  expect(tools).not.toContain("org_statewalker_hello__show");
});
