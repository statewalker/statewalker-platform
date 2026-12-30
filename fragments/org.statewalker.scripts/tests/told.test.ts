// Who is told that a scheduled run waits for a locked secret, inside workerd (statewalker/
// statewalker-root#1152). In a file of its own, as waiting.test.ts: the runtime sleeps.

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

inWorkerd("only the runtime's owner is told, not another administrator who is there", async () => {
  const { app, on, make } = await start({ "tells.ts": TELLS, "lib/key.ts": KEY });
  const page = await vaultPage(app);
  await on.setVariable({ name: "API_KEY", value: SECRET, secret: true });
  await make();
  page.close();
  await app.sleep();
  await app.call("share", "bob", "owner");
  const key = await projectKey(SITE);
  await on.setSchedule({ file: "tells.ts", every: "1 minute" });
  const bob = new Subscriber("bob", await app.connect("bob"));
  await app.runAs("bob", ShowWorkbench.id);
  vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + MINUTE + 1000 });
  const name = instanceName(app.runtime, ID, key);
  await app.host.api("fragment", name, "invoke", app.runtime, ID, "alarm", [], undefined, key);
  expect((await on.listRuns({})).runs).toMatchObject([{ state: "waiting" }]);
  await new Promise((r) => setTimeout(r, 300));
  const tab = new Subscriber("tab", await app.connect());
  await app.run(ShowWorkbench);
  const notes = (of: Subscriber, user: string) =>
    (of.model(dialogsView(user))?.notifications ?? []) as unknown[];
  await until(() => notes(tab, "alice").length === 1);
  expect(notes(bob, "bob")).toEqual([]);
});
