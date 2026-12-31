// The schedules of a deployment, also after its instances slept. In a file of its own: on workerd an
// instance that builds with an esbuild another instance loaded is not put to sleep.

import { testHost } from "@statewalker/core.host.node/testing";
import { expect, test } from "vitest";
import { COUNT, LIVE, SITE, start } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");

inWorkerd("a schedule that is on in the project is on there, and survives a restart", async () => {
  const { app, on, scripts } = await start(
    { "count.ts": COUNT("one"), "page.ts": 'export default () => new Response("here");' },
    { triggers: [{ file: "page.ts", on: "http" }] },
  );
  await on.deploy({});
  await scripts.setSchedule({ project: SITE, file: "count.ts", every: "1 hour" });
  await on.deploy({});
  const schedules = async () => (await scripts.listScripts({ project: LIVE })).schedules;
  expect(await schedules()).toMatchObject([{ file: "count.ts", on: true, every: "1 hour" }]);
  // paused there, it stays so
  await scripts.setSchedule({ project: LIVE, file: "count.ts", on: false });
  await on.deploy({});
  expect(await schedules()).toMatchObject([{ on: false }]);
  await scripts.setSchedule({ project: LIVE, file: "count.ts", on: true });
  // other times, and back: it stays on
  await scripts.setSchedule({ project: SITE, file: "count.ts", every: "2 hours" });
  const { deployment } = await on.deploy({});
  expect(await schedules()).toMatchObject([
    { on: true, every: "2 hours", next: expect.any(Number) },
  ]);
  const [, back] = deployment.releases;
  await on.useRelease({ deployment: "tools", release: back?.id ?? "" });
  expect(await schedules()).toMatchObject([
    { on: true, every: "1 hour", next: expect.any(Number) },
  ]);
  const { id } = await scripts.runScript({ project: LIVE, file: "count.ts" });
  const before = await schedules();
  const { url = "" } = await on.setVisitors({ deployment: LIVE, visitors: "everyone" });
  await app.sleep();
  // the first to come is a visitor
  expect(await (await app.host.fetch(new Request(`${url}/`))).text()).toBe("here");
  expect(await schedules()).toEqual(before);
  expect(await scripts.readRun({ project: LIVE, run: id })).toMatchObject({ state: "ok" });
});
