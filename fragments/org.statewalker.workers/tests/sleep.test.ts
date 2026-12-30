// A Worker whose instance slept, in a file of its own: on workerd an instance that builds with an
// esbuild another instance loaded is not put to sleep.

import { testHost } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { settings, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("an alarm wakes the instance, and the objects have what they kept", async () => {
  const { app, make, ask, on } = await start({
    "wrangler.json": settings(["Clock"]),
    "src/worker.ts": `import { DurableObject } from "cloudflare:workers";
export class Clock extends DurableObject {
  async set() { await this.ctx.storage.put("set", 1); await this.ctx.storage.setAlarm(Date.now() + 1000); }
  async alarm() { console.log("rang", await this.ctx.storage.get("set")); }
}
export default { async fetch(request, env) {
  await env.CLOCK.getByName("wall").set();
  return new Response("set");
} };`,
  });
  expect(await make()).toEqual([]);
  expect(await (await ask("/")).text()).toBe("set");
  await app.sleep();
  await expect
    .poll(async () => (await on.readLog({})).lines.map((l) => l.text), { timeout: 15_000 })
    .toContain("rang 1");
});
