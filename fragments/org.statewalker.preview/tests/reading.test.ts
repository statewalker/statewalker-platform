// What an agent reads of a previewed page (statewalker/statewalker-root#1172), on the test
// application: its user's open page answers, here a subscriber in its place, for the version of the
// last build; nobody else's does; and each reason why there is none is said.

import { Subscriber } from "@statewalker/core.host/testing";
import { Build } from "@statewalker/fragment.build/api";
import { expect, test } from "vitest";
import { previewView, ReadPage } from "../src/api.js";
import { RT, start, until } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const WEB = "resource://w/web";
const REPORT = { path: "/", title: "web", text: "one", errors: 0, console: [] };

async function project() {
  const app = await start(["w"]);
  const { alice, write } = app;
  await write(alice, `${WEB}/.project/manifest.json`, JSON.stringify({ name: "web" }));
  await write(alice, `${WEB}/index.html`, '<script type="module" src="./src/main.js"></script>\n');
  await write(alice, `${WEB}/src/main.ts`, 'export const v: string = "one";\n');
  return app;
}

test("an agent reads what its user's page shows of the last build", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const bobTab = new Subscriber("bob", await app.h.connectWith(app.bob, RT));
  const view = previewView("alice");
  const model = () => tab.model(view) as Json;
  const tell = (more: object) =>
    tab.act(view, "told", {
      id: model().asked.id,
      version: model().version,
      ...REPORT,
      ...more,
    });

  const read = app.run<Json>(app.agent, ReadPage, { project: "web" });
  await tab.until(() => !!model()?.asked);
  // opened for them, on the project asked for; no other member is asked
  expect(model().asked).toEqual({ id: expect.any(String), project: WEB });
  expect(bobTab.model(view)).toBeUndefined();
  // a page of an older build, one that says too much, and another request's answer count for nothing
  await tell({ version: -1, text: "old" });
  await tell({ text: "x", console: [{ level: "loud", text: "" }] });
  await tell({ id: "other", text: "other" });
  await tell({
    text: "two",
    errors: 1,
    console: [{ level: "error", text: "no", uri: `${WEB}/a.ts`, line: 3 }],
  });
  expect(await read).toEqual({
    status: 200,
    value: {
      ...REPORT,
      text: "two",
      errors: 1,
      console: [{ level: "error", text: "no", uri: `${WEB}/a.ts`, line: 3 }],
    },
  });
  await until(async () => !model().asked);
});

test("why there is nothing to read is said", async () => {
  const app = await project();
  const error = async (args: object, token = app.agent) =>
    (await app.run(token, ReadPage, args)).error;
  expect(await error({ project: "nope" })).toBe('No project "nope"');
  expect(await error({ uri: `${WEB}/src/main.ts` })).toContain("No build makes a page of");
  expect(await error({ project: "web" })).toContain("has no page yet");
  await app.ok(app.alice, Build, { project: "web" });
  expect(await error({ project: "web" })).toContain("ask them to open it");
  // an output hidden from agents is not read through a page
  await app.h.api("runtime", RT, "setRules", [
    { path: `${WEB}/build`, mode: "hidden", agent: true },
  ]);
  expect((await app.run(app.agent, ReadPage, { project: "web" })).status).toBe(404);
});
