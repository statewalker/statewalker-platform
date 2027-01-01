// An alarm that comes while the owner's vault is locked. In a file of its own, as sleep.test.ts: the
// runtime sleeps, which locks the vault again.

import { servePageFiles } from "@statewalker/core.host/page";
import { testHost } from "@statewalker/core.host.node/testing";
import { vaultAgent } from "@statewalker/core.shell.browser/vault";
import { expect, test } from "vitest";
import { settings, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("an alarm waits for a locked secret, and counts no try", async () => {
  const { app, make, ask, on } = await start({
    "wrangler.json": settings(["Clock"]),
    "src/worker.ts": `import { DurableObject } from "cloudflare:workers";
export class Clock extends DurableObject {
  async set() { await this.ctx.storage.setAlarm(Date.now() + 1000); }
  async alarm({ retryCount }) { console.log("rang", this.env.KEY, retryCount); }
}
export default { async fetch(request, env) {
  if (new URL(request.url).pathname === "/set") await env.CLOCK.getByName("wall").set();
  return new Response("done");
} };`,
  });
  let there = true;
  const page = await app.host.connect(app.runtime, "storage");
  const agent = vaultAgent(async () => "correct horse");
  const serve = (port: unknown) =>
    servePageFiles(port as never, async () => ({}) as never, {
      answer: (request) => {
        if (!there) throw new Error("The vault is locked: no password");
        return agent.answer(request);
      },
    });
  serve(page);
  expect(await make()).toEqual([]);
  await on.setVariable({ name: "KEY", value: "k" });
  expect((await ask("/set")).status).toBe(200);
  there = false;
  await app.sleep();
  const lines = async () => (await on.readLog({})).lines.map((l) => l.text);
  await expect.poll(lines, { timeout: 15_000 }).toContainEqual(expect.stringMatching(/locked/));
  expect((await on.readWorker({})).objects).toMatchObject([{ alarm: expect.any(Number) }]);
  // the owner is back: the next request has the secrets, and the alarm comes
  there = true;
  serve(await app.host.connect(app.runtime, "storage"));
  await expect.poll(async () => (await ask("/")).status, { timeout: 15_000 }).toBe(200);
  await expect.poll(lines, { timeout: 15_000 }).toContain("rang k 0");
});
