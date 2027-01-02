// What an agent reads of a previewed page (statewalker/statewalker-root#1172), on the test
// application: its user's open page answers, here a subscriber in its place, for the version of the
// last build; nobody else's does; and each reason why there is none is said.

import { Subscriber } from "@statewalker/core.host/testing";
import { command, commandToken, defineFragment } from "@statewalker/core.sdk";
import { asAgent, onlyReading } from "@statewalker/core.sdk/access/tokens";
import { s } from "@statewalker/core.sdk/schema";
import { Build } from "@statewalker/fragment.build/api";
import { CallStop, type CallStopApi, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { type PageStep, previewView, ReadPage, ShowPreview, UsePage } from "../src/api.js";
import { STEP_TEXTS, stepLine } from "../src/steps.js";
import { RT, start, until } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const WEB = "resource://w/web";
const REPORT = { path: "/", title: "web", text: "one", errors: 0, console: [] };

/** As the assistant ends the calls of a turn that its person stopped. */
const EndSteps = commandToken("test.stops/end", {
  title: "End",
  input: s.json<{ steps: PageStep[] }>({ type: "object" }),
  output: s.json<object>({}),
});
const stops = defineFragment({
  id: "test.stops",
  contributes: [
    command(EndSteps, async ({ workspace }, args) => {
      for (const p of workspace.registry.match(workspace, CallStop.id)) {
        const { command, stop } = p.create(workspace) as CallStopApi;
        if (command === UsePage.id) stop({ ...args }, { user: "alice" });
      }
      return {};
    }),
  ],
});

async function project() {
  const app = await start(["w"], [stops]);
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

test("pages asked for at once are read one after the other", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const view = previewView("alice");
  const model = () => tab.model(view) as Json;
  const reads = [1, 2].map(() => app.run<Json>(app.agent, ReadPage, { project: "web" }));
  const ids: string[] = [];
  for (const text of ["first", "second"]) {
    await tab.until(() => !!model()?.asked && !ids.includes(model().asked.id));
    const { asked, version } = model();
    ids.push(asked.id);
    await tab.act(view, "told", { id: asked.id, version, ...REPORT, text });
  }
  // either may be asked for first
  const texts = (await Promise.all(reads)).map((r) => r.value?.text);
  expect(texts.sort()).toEqual(["first", "second"]);
});

test("a page that may show a file hidden from agents is not read to one", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const [page] = (
    await app.ok<Json>(app.alice, { id: "system.files/list" }, { uri: `${WEB}/build` })
  ).entries;
  await app.h.api("runtime", RT, "setRules", [{ path: page.uri, mode: "hidden", agent: true }]);
  const refused = await app.run(app.agent, ReadPage, { project: "web" });
  expect(refused.error).toContain('The page of "web" may show files that are hidden from you');
  expect(refused.error).not.toContain(page.uri);
  // nobody was asked
  expect((tab.model(previewView("alice")) as Json)?.asked).toBeFalsy();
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

const USED = {
  done: 1,
  path: "/",
  title: "web",
  added: ["Tea"],
  removed: [],
  errors: 0,
  console: [],
  controls: [{ role: "button", name: "Add" }],
};

test("an agent uses its user's page: one of their pages does it, and the user can stop it", async () => {
  const app = await project();
  const steps = [{ do: "click", name: "Add" }];
  const use = () => app.run<Json>(app.agent, UsePage, { project: "web", steps });
  expect((await use()).error).toContain("has no page yet");
  await app.ok(app.alice, Build, { project: "web" });
  expect((await use()).error).toContain("ask them to open it");
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  const view = previewView("alice");
  const model = () => tab.model(view) as Json;

  // a write: not for one that only reads
  const viewer = asAgent(app.carol, "assistant");
  expect((await app.run(viewer, UsePage, { project: "web", steps })).status).toBe(403);
  expect((await app.run(onlyReading(app.agent), UsePage, { steps })).status).toBe(403);
  expect(await app.run(app.agent, UsePage, { steps: [] })).toMatchObject({ status: 400 });

  const first = use();
  await tab.until(() => !!model()?.asked);
  const { id } = model().asked;
  expect(model().asked).toEqual({ id, project: WEB, steps });
  // the first page that says so takes them
  await tab.act(view, "take", { id: "other", by: "x" });
  await tab.act(view, "take", { id, by: "a" });
  await tab.act(view, "take", { id, by: "b" });
  await tab.until(() => !!model().asked.by);
  expect(model().asked.by).toBe("a");
  await tab.act(view, "told", { id, ...USED, controls: "none" });
  await tab.act(view, "told", { id, ...USED });
  expect(await first).toEqual({ status: 200, value: USED });

  // stopped, it stays so until the user allows it again; reading is not in question
  const second = use();
  await tab.until(() => !!model()?.asked && model().asked.id !== id);
  await tab.act(view, "stop", { on: true });
  expect((await second).error).toContain("The user stopped you");
  await tab.until(() => !model().asked);
  expect(model().barred).toBe(true);
  expect((await use()).error).toContain("The user stopped you");
  // closing the preview allows nothing: opened again, it says so still
  await tab.act(view, "close", {});
  await tab.until(() => !model());
  expect((await use()).error).toContain("The user stopped you");
  await app.ok(app.alice, ShowPreview, { project: "web" });
  await tab.until(() => model()?.barred === true);
  await tab.act(view, "stop", { on: false });
  const third = use();
  await tab.until(() => !!model()?.asked);
  await tab.act(view, "told", { id: model().asked.id, ...USED });
  expect((await third).status).toBe(200);

  // the turn of the agent is stopped: its steps end, those that wait too, and later ones may run
  const other = [{ do: "click", name: "Other" }];
  const calls = [use(), use(), app.run<Json>(app.agent, UsePage, { project: "web", steps: other })];
  await tab.until(() => !!model()?.asked?.steps);
  await app.ok(app.alice, EndSteps, { steps });
  expect((await calls[0])?.error).toContain("The user stopped you");
  expect((await calls[1])?.error).toContain("The user stopped you");
  await tab.until(() => model()?.asked?.steps?.[0].name === "Other");
  expect(model().barred).toBeFalsy();
  await tab.act(view, "told", { id: model().asked.id, ...USED });
  expect((await calls[2])?.status).toBe(200);
}, 30_000);

test("the person who is asked reads the steps in words", async () => {
  const lines = (steps: PageStep[]) =>
    steps.map((step) =>
      stepLine(step, (key, values) =>
        STEP_TEXTS[key].replace(/\{(\w+)\}/g, (_, k) => values[k] ?? ""),
      ),
    );
  expect(
    lines([
      { do: "type", name: "Task", text: "Tea\n{name}", enter: true },
      { do: "click", name: "Remove", role: "button", nth: 2 },
      { do: "go", path: "/list" },
      { do: "phone-width" },
    ]),
  ).toEqual([
    'Type "Tea {name}" in "Task" and press Enter',
    'Click "Remove (button #2)"',
    "Go to /list",
    "Show the page as wide as a phone",
  ]);
});

test("a preview that no page draws, as it is in another place, comes to the front", async () => {
  const app = await project();
  await app.ok(app.alice, Build, { project: "web" });
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, RT));
  await app.ok(app.alice, ShowWorkbench, {});
  const view = previewView("alice");
  const model = () => tab.model(view) as Json;
  const inFront = () =>
    tab
      .surfaces()
      .some((id) => !!id.startsWith("workbench") && (tab.model(id) as Json)?.focus?.id === view);
  // steps that a page took are seen there, however long they take
  const steps = [{ do: "go" as const, path: "/" }];
  const used = app.run<Json>(app.agent, UsePage, { project: "web", steps });
  await tab.until(() => !!model()?.asked);
  await tab.act(view, "take", { id: model().asked.id, by: "one" });
  await new Promise((done) => setTimeout(done, 2500));
  expect(inFront()).toBe(false);
  await tab.act(view, "stop", { on: true });
  await used;
  await tab.act(view, "stop", { on: false });
  const read = app.run<Json>(app.agent, ReadPage, { project: "web" });
  await tab.until(() => !!model()?.asked);
  // a page that draws it answers by itself: nothing moves before it may have
  expect(inFront()).toBe(false);
  await tab.until(inFront);
  await tab.act(view, "told", { id: model().asked.id, version: model().version, ...REPORT });
  expect((await read).value?.text).toBe("one");
});
