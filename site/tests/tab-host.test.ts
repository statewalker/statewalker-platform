// The tab host: the platform's app runtime on CellB, over SQLite in memory (sqlite-wasm), as the
// pages run it in the reader's tab.
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { CountGreetings, Greet, ShowHello } from "@statewalker/fragment.hello/api";
import { expect, test } from "vitest";
import { startTabHost } from "../lib/tab-host.ts";

const RT = "alice/template";
const create = (host: Awaited<ReturnType<typeof startTabHost>>) =>
  host.api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: "org.statewalker.app.template",
  });

test("a command runs on CellB, and its count survives the objects' sleep", async () => {
  const host = await startTabHost();
  await create(host);
  expect(await host.api("runtime", RT, "run", Greet.id, { name: "Ada" })).toEqual({
    message: "Hello, Ada!",
    count: 1,
  });
  expect(host.awake().sort()).toEqual([
    "fragment:alice/template/org.statewalker.hello",
    "profile:alice",
    "runtime:alice/template",
  ]);
  await host.restart();
  expect(host.awake()).toEqual([]);
  expect(await host.api("runtime", RT, "run", CountGreetings.id, {})).toEqual({
    count: 1,
    last: "Ada",
  });
  await host.close();
});

test("a refused command answers its error, as over HTTP", async () => {
  const host = await startTabHost();
  await create(host);
  await expect(host.api("runtime", RT, "run", Greet.id, { name: " " })).rejects.toThrow(/1 to 100/);
  await host.close();
});

test("two connections to the view hub follow one view object", async () => {
  const host = await startTabHost();
  await create(host);
  const a = new Subscriber("a", await host.connect(RT));
  const b = new Subscriber("b", await host.connect(RT));
  const { surfaceId } = await host.api("runtime", RT, "run", ShowHello.id, {});
  await a.until(() => a.model(surfaceId)?.labels);
  await b.until(() => b.model(surfaceId)?.labels);
  await a.write(surfaceId, "/name", "Grace");
  await b.until(() => b.model(surfaceId)?.name === "Grace");
  await b.act(surfaceId, "greet");
  await a.until(() => a.model(surfaceId)?.message === "Hello, Grace!");
  await host.close();
});
