// Each project runs what it says it runs.

import { fragmentPackage, testApplication, testHost } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { Add, Count } from "../src/api.js";

const fragment = await fragmentPackage(new URL("..", import.meta.url));

test("the project runs its host, and `archive` the archive's server part in a facet", async () => {
  const inWorkerd = navigator.userAgent === "Cloudflare-Workers";
  expect(inWorkerd).toBe(testHost !== "node");
  const app = await testApplication([fragment], { owner: "alice" });
  await app.run(Add);
  const { loaded } = (await app.host.api("fragment", `${app.runtime}/${fragment.id}`, "stats")) as {
    loaded?: { code: string | null };
  };
  if (testHost === "archive") expect(loaded?.code).toMatch(/^org\.example\.preset@[0-9a-f]{16}$/);
  else expect(loaded?.code ?? null).toBeNull();
  expect(fragment.version).toBe("1.2.3");
});

test("the count survives a sleep, asked for without waiting; two applications share nothing", async () => {
  const app = await testApplication([fragment], { owner: "alice" });
  await app.run(Add);
  app.sleep();
  expect(await app.run(Count)).toEqual({ count: 1 });
  const other = await testApplication([fragment], { owner: "alice" });
  expect(await other.run(Count)).toEqual({ count: 0 });
});

test("a stranger is refused, and so is their connection", async () => {
  const app = await testApplication([fragment], { owner: "alice" });
  await expect(app.runAs("mallory", Count)).rejects.toMatchObject({ status: 403 });
  await expect(app.connect("mallory")).rejects.toMatchObject({ status: 403 });
});

test("a call of an object asks Vitest for no module, so one after the last test fails no run", async () => {
  const app = await testApplication([fragment], { owner: "alice" });
  await app.run(Add);
  const { __vitest_worker__: worker } = globalThis as unknown as {
    __vitest_worker__: { rpc: { resolve(id: string, ...more: unknown[]): Promise<unknown> } };
  };
  const { rpc } = worker;
  const asked: string[] = [];
  worker.rpc = new Proxy(rpc, {
    get: (to, name) =>
      name === "resolve"
        ? (id: string, ...more: unknown[]) => {
            asked.push(id);
            return to.resolve(id, ...more);
          }
        : Reflect.get(to, name),
  });
  try {
    await app.run(Add);
    app.sleep();
    expect(await app.run(Count)).toEqual({ count: 2 });
  } finally {
    worker.rpc = rpc;
  }
  expect(asked).toEqual([]);
});
