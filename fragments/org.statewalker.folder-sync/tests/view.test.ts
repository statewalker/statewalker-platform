// The Synchronized Folders view of each member, and the dialog that asks which folder to pair a
// folder with.

import { Subscriber } from "@statewalker/core.host/testing";
import { ListFiles } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { afterEach, expect, test } from "vitest";
import {
  ListPairs,
  PairFolders,
  PairWith,
  pairsView,
  ShowPairs,
  UnpairFolders,
} from "../src/api.js";
import { type App, start, until } from "./app.js";

const [A, B] = ["resource://a", "resource://b"];
// biome-ignore lint/suspicious/noExplicitAny: a view object's data model is any JSON
type Json = any;
let it: App;
afterEach(() => it.h.close());

const connect = async (user: string) =>
  new Subscriber(user, await it.h.connectWith(await it.h.login(user), "alice/sync"));
async function page(user = "alice") {
  const tab = await connect(user);
  const { surfaceId } = await it.runAs(user, ShowPairs);
  const now = () => tab.model(surfaceId) as Json;
  await tab.until(() => now()?.pairs);
  return { tab, now, press: (button: object) => tab.act(surfaceId, "go", button) };
}

test("each pair with where it stands, a conflict settled from it, and its end", async () => {
  it = await start();
  await it.write(`${A}/n.md`, "mine");
  await it.write(`${B}/n.md`, "theirs");
  await it.run(PairFolders, { a: A, b: B });
  const { tab, now, press } = await page();
  // (the conflict is shown while the run still goes on)
  await tab.until(() => now().pairs[0]?.detail === "Files the same: 0");
  const [pair] = now().pairs;
  expect(pair).toMatchObject({
    title: "a ⇄ b",
    detail: "Files the same: 0",
    buttons: [{ label: "Synchronize Now" }, { label: "Stop" }],
    lines: [
      {
        text: expect.stringMatching(
          /^n\.md is not the same in the two folders\n\na: .+, 4 byte.*\n\nb: .+, 6 byte/,
        ),
        buttons: [
          { label: "Compare" },
          { label: "Keep the One in a" },
          { label: "Keep the One in b" },
        ],
      },
    ],
  });
  expect(await press(pair.lines[0].buttons[0])).toMatchObject({ ok: true });
  await tab.until(() => tab.surfaces().some((id) => id.includes("compare")));
  // a viewer sees it, and has no button
  const carol = await page("carol");
  expect(carol.now().pairs).toMatchObject([
    { title: "a ⇄ b", buttons: [], lines: [{ buttons: [] }] },
  ]);

  expect(await press(pair.lines[0].buttons[2])).toMatchObject({ ok: true });
  await tab.until(() => now().pairs[0]?.detail === "The same. Files: 1");
  expect(await it.read(`${A}/n.md`)).toBe("theirs");
  await it.run(ShowWorkbench);
  const stop = async (choice: string) => {
    const pressed = press(pair.buttons[1]);
    const box = dialogsView("alice");
    const dialog = () => (tab.model(box) as Json)?.dialog;
    await tab.until(() => dialog()?.title === "Stop synchronizing a and b?");
    await tab.act(box, "answer", { id: dialog().id, choice, values: {} });
    await pressed;
  };
  await stop("cancel");
  expect((await it.run(ListPairs)).pairs).toHaveLength(1);
  await stop("yes");
  await tab.until(() => now().none.startsWith("No folder is synchronized"));
}, 60_000);

test("a storage that nobody writes in is not offered: a deployment can't be synchronized", async () => {
  it = await start([
    "a",
    {
      name: "live",
      title: "live",
      mountPoint: "live",
      files: { backend: "memory", type: "frozen" },
    },
    "b",
  ]);
  await it.write(`${A}/docs/n.md`, "n");
  await it.run(ShowWorkbench);
  const tab = await connect("alice");
  const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
  const answer = (choice: string, values: object = {}) =>
    tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice, values });
  const asked = it.run(PairWith, { uri: `${A}/docs` });
  await tab.until(() => dialog()?.title === "Synchronize “docs”");
  const [storages] = dialog().inputs;
  expect(storages.value).toBe("b");
  expect(storages.options.map((o: Json) => o.value)).toEqual(["a", "b"]);
  await answer("cancel");
  await asked;
}, 60_000);

test("a folder is paired from the explorer: the other one is asked for, and made", async () => {
  it = await start();
  await it.write(`${A}/docs/n.md`, "n");
  await it.run(ShowWorkbench);
  const tab = await connect("alice");
  const dialog = () => (tab.model(dialogsView("alice")) as Json)?.dialog;
  const answer = (choice: string, values: object = {}) =>
    tab.act(dialogsView("alice"), "answer", { id: dialog().id, choice, values });
  const asked = it.run(PairWith, { uri: `${A}/docs` });
  await tab.until(() => dialog()?.title === "Synchronize “docs”");
  expect(dialog().inputs).toMatchObject([{ value: "b" }, { value: "docs" }]);
  await answer("ok", { mount: "a", folder: "docs/inner" });
  await tab.until(() => dialog()?.problem);
  expect(dialog().problem).toBe("One of these folders is inside the other");
  await answer("ok", { mount: "b", folder: "copy/docs" });
  expect(await asked).toMatchObject({ pair: { a: `${A}/docs`, b: `${B}/copy/docs` } });
  await until(async () => (await it.read(`${B}/copy/docs/n.md`)) === "n");
  // the folder refused was not made
  expect((await it.run(ListFiles, { uri: `${A}/docs` })).entries).toHaveLength(1);
  expect((await it.run(ListPairs)).pairs).toHaveLength(1);
  // told where it goes on, once it is done, and when it stops
  await tab.until(() => tab.surfaces().includes(pairsView("alice")));
  const told = () =>
    ((tab.model(dialogsView("alice")) as Json)?.notifications ?? []).map((n: Json) => n.message);
  await tab.until(() => told().length === 1);
  expect(told()[0]).toMatch(/are the same now, and are kept so\. Files: 1$/);
  await it.run(UnpairFolders, {
    id: ((await it.run(ListPairs)).pairs[0] as Json).id,
    confirm: false,
  });
  await tab.until(() => told().length === 2);
  expect(told()[1]).toMatch(/no longer synchronized\. Both keep their files\.$/);
}, 60_000);
