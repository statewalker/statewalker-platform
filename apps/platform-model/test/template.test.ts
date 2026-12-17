// The template application on the platform (statewalker-root#846, T1): the old apps/template's
// smallest app, a brand and one fragment, hello. Greet counts each greeting in the fragment's own
// instance (it survives a sleep), refuses an empty or too long name, and greets the world without
// one; the Hello view greets the name typed in it and shows the count, in the interface language.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { Greet, Greetings, HELLO_VIEW, ShowHello } from "@statewalker/fragment.hello/api";
import { SetLanguage } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/template";

async function templateRuntime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object = {}) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.template",
  });
  return { h, run };
}

test("greetings are counted in the fragment's instance, kept across a sleep", async () => {
  const { h, run } = await templateRuntime();
  expect(await run(Greetings)).toEqual({ count: 0, last: null });
  expect(await run(Greet, { name: " Alice " })).toEqual({ message: "Hello, Alice!", count: 1 });
  expect(await run(Greet, {})).toEqual({ message: "Hello, world!", count: 2 });
  await expect(run(Greet, { name: "  " })).rejects.toThrow(/name/);
  await expect(run(Greet, { name: "x".repeat(101) })).rejects.toThrow(/100/);
  h.sleep();
  expect(await run(Greetings)).toMatchObject({ count: 2, last: { name: "world" } });
});

test("the Hello view greets the name typed in it and shows the count, in French too", async () => {
  const { h, run } = await templateRuntime();
  const tab = new Subscriber("tab", h.connect(RT));
  const { surfaceId } = await run(ShowHello);
  expect(surfaceId).toBe(HELLO_VIEW);
  await tab.until(() => tab.model(surfaceId)?.count !== undefined);
  expect(tab.model(surfaceId).countText).toBe("Greetings counted: 0");
  // the page may type in the name: nothing marks its field read-only (a label bound to data the
  // app alone writes would; webrun-views marks a component by any path it binds)
  const name = tab.components(surfaceId).find((c) => c.id === "name") as Json;
  expect(name?.component).toBe("TextField");
  expect(name?.metadata?.extensions?.sw_views?.readOnly ?? false).toBe(false);
  expect(await tab.write(surfaceId, "/name", "Bob")).toEqual({ ok: true });
  expect(await tab.act(surfaceId, "greet")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).count === 1);
  expect(tab.model(surfaceId).message).toBe("Hello, Bob!");
  // an agent's greeting shows too
  await run(Greet, { name: "Carol" });
  await tab.until(() => tab.model(surfaceId).count === 2);
  await run(SetLanguage, { locale: "fr", scope: "workspace" });
  await tab.until(() => tab.model(surfaceId).countText === "Salutations comptées : 2");
  h.sleep();
});

test("agents greet and read the count through MCP", async () => {
  const { h } = await templateRuntime();
  const names = ((await h.api("runtime", RT, "tools")) as { name: string }[]).map((t) => t.name);
  expect(names).toEqual(
    expect.arrayContaining(["org_statewalker_hello__greet", "org_statewalker_hello__greetings"]),
  );
});
