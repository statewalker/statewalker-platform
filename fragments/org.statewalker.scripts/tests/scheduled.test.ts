// Scripts run by their schedules, inside workerd (statewalker/statewalker-root#1150): the host's
// alarm is run by the test, on a clock the test sets.

import { Subscriber } from "@statewalker/core.host/testing";
import { testHost } from "@statewalker/core.host.node/testing";
import { instanceName } from "@statewalker/core.sdk";
import { ReadFile } from "@statewalker/system.files/api";
import { dialogsView, SetSetting, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test, vi } from "vitest";
import { ID } from "../src/api.js";
import { projectKey } from "../src/scripts.js";
import { answer, SITE, start, undo } from "./app.js";

const inWorkerd = test.runIf(testHost === "workerd");
const MINUTE = 60_000;

afterEach(() => {
  vi.useRealTimers();
});

const until = async <T>(read: () => Promise<T | undefined | false> | T | undefined | false) => {
  for (let i = 0; i < 200; i++) {
    const value = await read();
    if (value) return value as T;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error("timed out");
};

const TOLD = "export default (input) => { console.log('told', input); return input; };\n";

async function scheduled(sources: Record<string, string>) {
  const its = await start(sources);
  expect(await its.make()).toEqual([]);
  const { app, on } = its;
  const key = await projectKey(SITE);
  let now = Date.now();
  vi.useFakeTimers({ toFake: ["Date"], now });
  const pass = (ms: number) => {
    now += ms;
    vi.setSystemTime(now);
  };
  /** The host's alarm comes. */
  const ring = () =>
    app.host.api(
      "fragment",
      instanceName(app.runtime, ID, key),
      "invoke",
      app.runtime,
      ID,
      "alarm",
      [],
      undefined,
      key,
    );
  const runs = async () => (await on.listRuns({})).runs;
  const ended = () => until(async () => (await runs()).every((r) => r.state !== "running"));
  const schedule = async () => (await on.listScripts({})).schedules[0];
  return { ...its, pass, ring, runs, ended, schedule, now: () => now };
}

inWorkerd("a schedule runs its script, told when it ran before; missed ones run once", async () => {
  const { on, pass, ring, runs, ended, schedule, now } = await scheduled({ "a.ts": TOLD });
  const first = now() + 15 * MINUTE;
  expect(await on.setSchedule({ file: "a.ts", every: "15 minutes" })).toEqual({
    file: "a.ts",
    every: "15 minutes",
    on: true,
    next: first,
  });
  // too early: nothing is due
  await ring();
  expect(await runs()).toEqual([]);
  pass(15 * MINUTE);
  await ring();
  await ended();
  expect(await runs()).toMatchObject([{ file: "a.ts", state: "ok", scheduled: true, by: "alice" }]);
  expect(await schedule()).toMatchObject({ last: first, next: first + 15 * MINUTE });
  // the host was off for two hours
  pass(120 * MINUTE);
  await ring();
  await ring();
  await ended();
  const [second, one] = await runs();
  expect(await runs()).toHaveLength(2);
  expect((await on.readRun({ run: one?.id ?? "" })).answer).toBe('{"lastRunAt":null}');
  expect((await on.readRun({ run: second?.id ?? "" })).answer).toBe(`{"lastRunAt":${first}}`);
  expect((await schedule())?.next).toBeGreaterThan(now());
});

inWorkerd("paused, started again and removed; a copied project's is off", async () => {
  const { app, on, write, pass, ring, runs, ended, schedule } = await scheduled({
    "a.ts": TOLD,
    "b.ts": TOLD,
  });
  const manifest = async () =>
    JSON.parse(
      ((await app.run(ReadFile, { uri: `${SITE}/.project/manifest.json` })) as { text: string })
        .text,
    );
  // as it comes with a copied project: known, and off
  await write(
    ".project/manifest.json",
    JSON.stringify({
      name: "tools",
      natures: [ID],
      scripts: { triggers: [{ file: "a.ts", on: "schedule", every: "1 minute" }] },
    }),
  );
  await until(async () => (await schedule())?.every === "1 minute");
  expect(await schedule()).toEqual({ file: "a.ts", every: "1 minute", on: false });
  pass(5 * MINUTE);
  await ring();
  expect(await runs()).toEqual([]);

  await on.setSchedule({ file: "a.ts" });
  pass(MINUTE);
  await ring();
  await ended();
  expect(await runs()).toHaveLength(1);
  await on.setSchedule({ file: "a.ts", on: false });
  pass(MINUTE);
  await ring();
  expect(await runs()).toHaveLength(1);

  await on.setSchedule({ file: "a.ts", every: "0 8 * * *", timeZone: "Europe/Paris" });
  expect(await schedule()).toMatchObject({ on: true, timeZone: "Europe/Paris" });
  expect((await manifest()).scripts.triggers).toEqual([
    { file: "a.ts", on: "schedule", every: "0 8 * * *", timeZone: "Europe/Paris" },
  ]);
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  const kept = on.removeSchedule({ file: "a.ts" });
  await answer(tab, "alice", "Remove the schedule of a.ts?", "cancel");
  expect(await kept).toEqual({ cancelled: true });
  expect(await schedule()).toMatchObject({ on: true });
  const gone = on.removeSchedule({ file: "a.ts" });
  await answer(tab, "alice", "Remove the schedule of a.ts?");
  await gone;
  expect(await schedule()).toBeUndefined();
  expect((await manifest()).scripts.triggers).toEqual([]);
  await undo(tab, "alice", "Schedule removed: a.ts");
  await expect.poll(schedule).toMatchObject({ on: true, timeZone: "Europe/Paris" });
  await on.removeSchedule({ file: "a.ts", confirm: false });

  await expect(on.setSchedule({ file: "a.ts" })).rejects.toMatchObject({ code: "no-schedule" });
  await expect(on.setSchedule({ file: "c.ts", every: "1 hour" })).rejects.toMatchObject({
    code: "no-script",
  });
  await expect(on.setSchedule({ file: "b.ts", every: "soon" })).rejects.toMatchObject({
    code: "bad-schedule",
  });
  await app.call("share", "carol", "viewer");
  await expect(
    app.runAs("carol", `${ID}/set-schedule`, { file: "b.ts", every: "1 hour" }),
  ).rejects.toMatchObject({ status: 403 });
});

inWorkerd("one still running when it is due again is skipped, and its log says so", async () => {
  const { on, pass, ring, runs, ended } = await scheduled({
    "slow.ts": "export default () => new Promise((r) => setTimeout(r, 1500));\n",
  });
  await on.setSchedule({ file: "slow.ts", every: "1 minute" });
  pass(MINUTE);
  await ring();
  expect(await runs()).toMatchObject([{ state: "running" }]);
  pass(MINUTE);
  await ring();
  expect(await runs()).toHaveLength(1);
  await ended();
  const [run] = await runs();
  expect((await on.readRun({ run: run?.id ?? "" })).log).toMatchObject([
    { level: "warn", text: expect.stringContaining("skipped") },
  ]);
  pass(MINUTE);
  await ring();
  expect(await runs()).toHaveLength(2);
  await ended();
});

inWorkerd(
  "who turned a schedule on is told once that it fails, and again after it went well",
  async () => {
    const { app, on, write, make, pass, ring, runs, ended, schedule } = await scheduled({
      "a.ts": "export default () => { throw new Error('no'); };\n",
    });
    const again = async () => {
      const before = (await runs()).length;
      pass(MINUTE);
      await ring();
      await until(async () => (await runs()).length > before);
      await ended();
    };
    await on.setSchedule({ file: "a.ts", every: "1 minute" });
    // nobody is there to be told
    await again();
    expect(await schedule()).toMatchObject({ failing: true });
    const page = new Subscriber("tab", await app.connect());
    await app.run(ShowWorkbench);
    const notes = (): { message: string }[] =>
      (page.model(dialogsView("alice"))?.notifications ?? []) as { message: string }[];
    await again();
    await until(() => notes().length === 1);
    expect(notes()[0]?.message).toBe("The scheduled script “a.ts” fails");
    await again();
    await new Promise((r) => setTimeout(r, 200));
    expect(notes()).toHaveLength(1);

    await write("a.ts", "export default () => 1;\n");
    await make();
    await again();
    await until(() => notes().length === 0);
    expect((await schedule())?.failing).toBeUndefined();
  },
);

inWorkerd("a manifest damaged for a while turns no schedule off", async () => {
  const { app, on, write, pass, ring, runs, ended, schedule } = await scheduled({ "a.ts": TOLD });
  await on.setSchedule({ file: "a.ts", every: "15 minutes" });
  const uri = `${SITE}/.project/manifest.json`;
  const { text } = (await app.run(ReadFile, { uri })) as { text: string };
  await write(".project/manifest.json", text.replace(/}\s*$/, ",}"));
  pass(15 * MINUTE);
  await ring();
  await write(".project/manifest.json", text);
  await ended();
  expect(await runs()).toHaveLength(1);
  expect(await schedule()).toMatchObject({ on: true });
  // no project of scripts any more
  await write(".project/manifest.json", JSON.stringify({ ...JSON.parse(text), natures: [] }));
  await ring();
  await write(".project/manifest.json", text);
  await until(async () => (await schedule())?.on === false);
});

inWorkerd("times changed in the manifest, by an agent say, wait for a person", async () => {
  const { app, on, write, runs, pass, ring, schedule } = await scheduled({ "a.ts": TOLD });
  await on.setSchedule({ file: "a.ts", every: "1 day" });
  const { text } = (await app.run(ReadFile, { uri: `${SITE}/.project/manifest.json` })) as {
    text: string;
  };
  expect(text).toContain("1 day");
  await write(".project/manifest.json", text.replace("1 day", "1 minute"));
  await until(async () => (await schedule())?.every === "1 minute");
  expect(await schedule()).toMatchObject({ on: false });
  pass(2 * MINUTE);
  await ring();
  expect(await runs()).toHaveLength(0);
  expect(await on.setSchedule({ file: "a.ts" })).toMatchObject({ on: true, every: "1 minute" });
});

inWorkerd("the least time between two scheduled runs is a setting", async () => {
  const { app, on, pass, ring, ended, schedule, now } = await scheduled({ "a.ts": TOLD });
  await app.run(SetSetting, { key: `${ID}/minutes`, value: "15", scope: "workspace" });
  await on.setSchedule({ file: "a.ts", every: "10 minutes" });
  pass(10 * MINUTE);
  await ring();
  await ended();
  // ten minutes later is too soon; twenty is the next of its times
  expect((await schedule())?.next).toBe(now() + 20 * MINUTE);
});
