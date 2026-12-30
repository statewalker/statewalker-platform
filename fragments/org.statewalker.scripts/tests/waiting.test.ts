// A scheduled run that waits for a locked secret, inside workerd (statewalker/statewalker-root#1152).
// In a file of its own, as sleep.test.ts: the runtime sleeps, which locks the vault again.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { instanceName } from "@statewalker/core.sdk";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test, vi } from "vitest";
import { ID } from "../src/api.js";
import { projectKey } from "../src/scripts.js";
import { KEY, SECRET, SITE, start, TELLS, vaultPage } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
const MINUTE = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

const until = async <T>(read: () => Promise<T | undefined | false> | T | undefined | false) => {
  for (let i = 0; i < 400; i++) {
    const value = await read();
    if (value) return value as T;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out");
};

inWorkerd("a scheduled run waits for a locked secret; its owner is told once", async () => {
  const { app, on, make } = await start({
    "do.ts": "export default () => 1;\n",
    "tells.ts": TELLS,
    "lib/key.ts": KEY,
  });
  const page = await vaultPage(app);
  await on.setVariable({ name: "API_KEY", value: SECRET, secret: true });
  expect(await make()).toEqual([]);
  page.close();
  await app.sleep();
  // by hand, it says why it does not start
  await expect(on.runScript({ file: "tells.ts" })).rejects.toMatchObject({
    code: "locked",
    message: expect.stringMatching(/API_KEY.*vault is locked/),
  });
  expect((await on.listRuns({})).runs).toEqual([]);
  const key = await projectKey(SITE);
  let now = Date.now();
  await on.setSchedule({ file: "tells.ts", every: "1 minute" });
  await on.setSchedule({ file: "do.ts", every: "1 hour" });
  vi.useFakeTimers({ toFake: ["Date"], now });
  const again = async () => {
    now += MINUTE + 1000;
    vi.setSystemTime(now);
    const name = instanceName(app.runtime, ID, key);
    const args = [app.runtime, ID, "alarm", [], undefined, key] as const;
    await app.host.api("fragment", name, "invoke", ...args);
  };
  await again();
  await again();
  const { runs } = await on.listRuns({});
  expect(runs).toMatchObject([{ file: "tells.ts", state: "waiting", scheduled: true }]);
  expect((await on.readRun({ run: runs[0]?.id ?? "" })).log).toMatchObject([
    { level: "warn", text: expect.stringMatching(/waits for a secret, API_KEY/) },
  ]);
  // the owner's page opens: told, once
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  type Note = { message: string; actions?: { command: string }[] };
  const notes = () => (tab.model(dialogsView("alice"))?.notifications ?? []) as Note[];
  await until(() => notes().length === 1);
  expect(notes()[0]).toMatchObject({
    message: "Scheduled scripts of “tools” wait for a secret of your vault",
    actions: [{ command: `${ID}/resume` }],
  });
  await again();
  await new Promise((r) => setTimeout(r, 200));
  expect(notes()).toHaveLength(1);
  await expect(on.resumeRuns({})).rejects.toMatchObject({ code: "still-locked" });
  const open = await vaultPage(app);
  const { runs: started } = await on.resumeRuns({});
  expect(started).toHaveLength(1);
  await until(async () => (await on.listRuns({})).runs.every((r) => r.state === "ok"));
  expect((await on.listRuns({})).runs).toHaveLength(1);
  await until(() => notes().length === 0);
  // unlocked, it runs by itself
  const states = async () => (await on.listRuns({})).runs.map((r) => r.state);
  const went = (n: number) =>
    until(async () => (await states()).filter((state) => state === "ok").length === n);
  await again();
  await went(2);
  open.close();

  // what goes on for one that waited is told when the last one ran, not when that one waited
  const lastRan = async () => {
    const ok = (await on.listRuns({})).runs.find((r) => r.state === "ok");
    return {
      at: ok?.started,
      given: JSON.parse((await on.readRun({ run: ok?.id ?? "" })).input ?? "null"),
    };
  };
  const { at: second } = await lastRan();
  await app.sleep();
  await again();
  expect(await states()).toContain("waiting");
  const reopened = await vaultPage(app);
  // the vault is unlocked by somebody's question, not for the run that waits
  await on.setVariable({ name: "OTHER", value: "x", secret: true });
  await again();
  await went(3);
  expect((second ?? 0) - (await lastRan()).given.lastRunAt).toBeLessThan(1000);
  expect(await states()).toHaveLength(3);
  reopened.close();

  // paused while it waits, it waits no more, and the last run is the one before it
  const { at: third } = await lastRan();
  await app.sleep();
  await again();
  expect(await states()).toContain("waiting");
  await on.setSchedule({ file: "tells.ts", on: false });
  expect(await states()).toEqual(["ok", "ok", "ok"]);
  const paused = (await on.listScripts({})).schedules.find((x) => x.file === "tells.ts");
  expect((third ?? 0) - (paused?.last ?? 0)).toBeLessThan(1000);
  await on.setSchedule({ file: "tells.ts" });
  // the person unlocks the vault after the run gave up asking: it goes on by itself
  await vaultPage(app, 7000);
  await again();
  expect(await states()).toContain("waiting");
  await went(4);
  expect(await states()).toHaveLength(4);
});
