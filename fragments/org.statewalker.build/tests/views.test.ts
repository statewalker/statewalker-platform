// The Problems view and the builds' progress on the test application
// (statewalker/statewalker-root#859): one view per member, `params.user` its audience, its data
// read as that member (a problem of a file hidden from them is missing); a build moving on marks
// it stale; its actions run as the member; a build that starts failing, and one that recovers,
// is a notification to each member, naming no project, counting the errors they see (#415).

import { Subscriber } from "@statewalker/core.host/testing";
import { command, defineFragment } from "@statewalker/core.sdk";
import { declare, s } from "@statewalker/core.sdk/schema";
import { OpenResource, ReadFile } from "@statewalker/system.files/api";
import {
  dialogsView,
  SetSetting,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { Build, FIXES, problemsView, ShowProblems } from "../src/api.js";
import { start, until } from "./app.js";
import { UPPER } from "./stand-in.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's model is any JSON
type Json = any;

const SITE = "resource://w/site";

async function project() {
  const app = await start(["w"]);
  await app.write(
    app.alice,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER] }),
  );
  await app.write(app.alice, `${SITE}/a.txt`, "an ERROR\n");
  await app.write(app.alice, `${SITE}/secret/s.txt`, "an ERROR\n");
  await app.h.api("runtime", "alice/build", "setRules", [
    { path: `${SITE}/secret`, mode: "hidden", user: "bob" },
  ]);
  return app;
}

/** A model filled: its fields come frame by frame. */
const filled = (m: Json) => m?.builds?.length === 1 && Array.isArray(m.problems);
const paths = (m: Json) => (m?.problems ?? []).map((p: Json) => p.path).sort();

test("a member's Problems view: theirs alone, filled as them, stale as builds move on", async () => {
  const app = await project();
  const aliceTab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const bobTab = new Subscriber("bob", await app.h.connectWith(app.bob, "alice/build"));
  await app.ok(app.alice, Build, { project: "site" });

  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.bob, ShowProblems, {});
  expect(surfaceId).toBe(problemsView("bob"));
  await bobTab.until(() => filled(bobTab.model(surfaceId)));
  const model = bobTab.model(surfaceId) as Json;
  expect(model.labels["view.title"]).toBe("Problems");
  expect(model.builds[0]).toEqual(
    expect.objectContaining({
      name: "site",
      builder: UPPER,
      state: "failed",
      errors: 1,
      problems: 1,
    }),
  );
  // the count, like the list, is what bob may read: secret/ is left out (a warning about a path
  // hidden from him, not counted for him, #373)
  expect(paths(model)).toEqual(["a.txt"]);
  expect(model.problems[0]).toEqual(
    expect.objectContaining({ project: SITE, line: 1, column: 4, message: "an ERROR" }),
  );
  expect(aliceTab.model(surfaceId)).toBeUndefined();

  const mine = await app.ok<{ surfaceId: string }>(app.alice, ShowProblems, {});
  await aliceTab.until(() => paths(aliceTab.model(mine.surfaceId)).length === 2);

  // a fix builds by itself; the view is marked stale, and its member reads it again
  const stale = (bobTab.model(surfaceId) as Json).stale ?? 0;
  await app.write(app.alice, `${SITE}/a.txt`, "fixed\n");
  await bobTab.until(() => ((bobTab.model(surfaceId) as Json)?.stale ?? 0) > stale);
  await until(async () => {
    await bobTab.act(surfaceId, "refresh");
    return paths(bobTab.model(surfaceId)).length === 0;
  });
});

test("the view's actions run as its member: a viewer's build is refused, an owner's runs", async () => {
  const app = await project();
  const carolTab = new Subscriber("carol", await app.h.connectWith(app.carol, "alice/build"));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.carol, ShowProblems, {});
  await carolTab.until(() => filled(carolTab.model(surfaceId)));
  await carolTab.act(surfaceId, "build", { project: "site" });
  // a viewer's view only reads: the hub refuses the action before it runs
  await carolTab.until(
    () => (carolTab.model(surfaceId) as Json)?.meta?.actions?.build?.status === "failed",
  );
  expect((carolTab.model(surfaceId) as Json).builds[0].state).toBe("idle");

  const aliceTab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const mine = await app.ok<{ surfaceId: string }>(app.alice, ShowProblems, {});
  await aliceTab.act(mine.surfaceId, "build", { project: "site" });
  await aliceTab.until(
    () => (aliceTab.model(mine.surfaceId) as Json)?.builds?.[0]?.state === "failed",
  );
  expect((aliceTab.model(mine.surfaceId) as Json).error).toBe("");
});

test("a command tagged FIXES gets the project of the build that fails; without one, none is offered", async () => {
  const asked: { project: string }[] = [];
  const Help = declare("test.help").command("help", {
    title: "Help",
    tags: [FIXES],
    input: { project: s.string() },
    output: s.object({}),
  });
  const help = defineFragment({
    id: "test.help",
    contributes: [
      command(Help, async (_ctx, input) => {
        asked.push(input);
        return {};
      }),
    ],
  });
  const plain = await start(["w"]);
  const none = new Subscriber("alice", await plain.h.connectWith(plain.alice, "alice/build"));
  const shown = await plain.ok<{ surfaceId: string }>(plain.alice, ShowProblems, {});
  await none.until(() => (none.model(shown.surfaceId) as Json)?.labels);
  expect((none.model(shown.surfaceId) as Json).fixes).toBe(false);

  const app = await start(["w"], [help]);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowProblems, {});
  await tab.until(() => (tab.model(surfaceId) as Json)?.fixes);
  await tab.act(surfaceId, "fix", { project: SITE });
  await until(async () => asked.length > 0);
  expect(asked).toEqual([{ project: SITE }]);
});

test("a build that starts failing, and one that recovers, is a notification to its member, with the project's name", async () => {
  const app = await project();
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const notes = () => ((tab.model(dialogsView("alice")) as Json)?.notifications ?? []) as Json[];
  await app.ok(app.alice, Build, { project: "site" });
  await tab.until(() => notes().some((n) => n.level === "error"));
  const failed = notes().find((n) => n.level === "error");
  expect(failed.message).toBe("site (Upper case): the build failed (1 error)");
  expect(failed.actions).toEqual([{ label: "Problems", command: ShowProblems.id }]);
  // another failing build says nothing again
  await app.write(app.alice, `${SITE}/a.txt`, "still an ERROR\n");
  await app.ok(app.alice, Build, { project: "site" });
  expect(notes().filter((n) => n.level === "error")).toHaveLength(1);
  await app.write(app.alice, `${SITE}/a.txt`, "fixed\n");
  await app.write(app.alice, `${SITE}/secret/s.txt`, "fixed\n");
  await tab.until(() => notes().some((n) => n.level === "success"));
  expect(notes().find((n) => n.level === "success").message).toBe(
    "site (Upper case): the build succeeded",
  );
});

test("a build's notifications follow their setting: failing and recovering, not told or listed alone", async () => {
  const app = await project();
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const notes = () => ((tab.model(dialogsView("alice")) as Json)?.notifications ?? []) as Json[];
  const set = (value: string) =>
    app.ok(app.alice, SetSetting, { key: "org.statewalker.build/notify", value });
  const fixed = async (text: string) => {
    await app.write(app.alice, `${SITE}/a.txt`, text);
    await app.write(app.alice, `${SITE}/secret/s.txt`, text);
    await app.ok(app.alice, Build, { project: "site" });
    await new Promise((r) => setTimeout(r, 500)); // the notification follows the build
  };
  await set("off");
  await fixed("an ERROR\n");
  expect(notes()).toEqual([]);
  await fixed("fixed\n");
  expect(notes()).toEqual([]);
  await set("bell");
  await fixed("an ERROR\n");
  await tab.until(() => notes().some((n) => n.level === "error"));
  await fixed("fixed\n");
  await tab.until(() => notes().some((n) => n.level === "success"));
  // the recovery takes the place of the failure
  expect(notes()).toHaveLength(1);
  expect(notes().every((n) => n.quiet === true)).toBe(true);
});

test("each member is notified of the errors they see: none of a file hidden from them (#415)", async () => {
  const app = await project();
  // the output folder in secret/, hidden from bob too: secret/s.txt is built (its output shows
  // it to no one more), and fails
  await app.write(
    app.alice,
    `${SITE}/.project/manifest.json`,
    JSON.stringify({ name: "site", builders: [UPPER], output: "secret/build" }),
  );
  const aliceTab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  const bobTab = new Subscriber("bob", await app.h.connectWith(app.bob, "alice/build"));
  await app.ok(app.alice, ShowWorkbench, {});
  const notesOf = (tab: Subscriber, user: string) =>
    ((tab.model(dialogsView(user)) as Json)?.notifications ?? []) as Json[];
  const broadcast = () => ((aliceTab.model(WORKBENCH_VIEW) as Json)?.notifications ?? []) as Json[];
  await app.ok(app.alice, Build, { project: "site" });
  await aliceTab.until(() => notesOf(aliceTab, "alice").some((n) => n.level === "error"));
  await bobTab.until(() => notesOf(bobTab, "bob").some((n) => n.level === "error"));
  // alice reads both failing files, bob only a.txt: his count leaves secret/ out
  expect(notesOf(aliceTab, "alice").map((n) => n.message)).toEqual([
    "site (Upper case): the build failed (2 errors)",
  ]);
  expect(notesOf(bobTab, "bob").map((n) => n.message)).toEqual([
    "site (Upper case): the build failed (1 error)",
  ]);
  // each member's notifications reach their own page alone; none goes to every page
  expect(aliceTab.model(dialogsView("bob"))).toBeUndefined();
  expect(bobTab.model(dialogsView("alice"))).toBeUndefined();
  expect(broadcast()).toEqual([]);

  // a.txt fixed: the build still fails, on a file bob cannot see; for him it recovered
  await app.write(app.alice, `${SITE}/a.txt`, "fixed\n");
  await bobTab.until(() => notesOf(bobTab, "bob").some((n) => n.level === "success"));
  expect(notesOf(aliceTab, "alice").map((n) => n.level)).toEqual(["error"]);

  // the hidden file fails again on its own: bob, who sees none of it, is told nothing
  await app.write(app.alice, `${SITE}/secret/s.txt`, "fixed\n");
  await aliceTab.until(() => notesOf(aliceTab, "alice").some((n) => n.level === "success"));
  await app.write(app.alice, `${SITE}/secret/s.txt`, "an ERROR again\n");
  await aliceTab.until(() => notesOf(aliceTab, "alice").some((n) => n.level === "error"));
  expect(notesOf(aliceTab, "alice").at(-1).message).toBe(
    "site (Upper case): the build failed (1 error)",
  );
  expect(notesOf(bobTab, "bob").map((n) => n.level)).toEqual(["success"]);
  expect(broadcast()).toEqual([]);
});

test("the problems of the files open in editors show with the builds', saved or opened since (code.problems)", async () => {
  const { command: token } = declare("test.checker");
  const Check = token("check", {
    title: "Check",
    tags: ["code.problems"],
    access: "read",
    input: s.object({ uri: s.string() }),
    output: s.object({
      diagnostics: s.array(
        s.object({
          line: s.number(),
          column: s.number(),
          severity: s.string(),
          message: s.string(),
        }),
      ),
    }),
  });
  const checker = defineFragment({
    id: "test.checker",
    contributes: [
      command(Check, async (ctx, { uri }) => {
        const { text } = await ctx.runtime.run(ReadFile, { uri });
        const wrong = String(text).includes("WRONG");
        const found = { line: 1, column: 1, severity: "error", message: "Wrong" };
        return { diagnostics: wrong ? [found] : [] };
      }),
    ],
  });
  const app = await start(["w"], [checker]);
  const file = `${SITE}/a.md`;
  await app.write(app.alice, `${SITE}/.project/manifest.json`, JSON.stringify({ name: "site" }));
  await app.write(app.alice, file, "WRONG\n");
  await app.write(app.alice, `${SITE}/closed.md`, "WRONG\n");
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  await app.ok(app.alice, ShowWorkbench, {});
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowProblems, {});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => Array.isArray(model()?.problems));
  expect(model().problems).toEqual([]);
  const read = async (since: number) => {
    await tab.until(() => (model().stale ?? 0) > since);
    await tab.act(surfaceId, "refresh");
  };

  // an editor comes to the front: its file is checked
  let at = model().stale ?? 0;
  const editor = await app.ok<{ surfaceId: string }>(app.alice, OpenResource, { uri: file });
  await tab.act(WORKBENCH_VIEW, "activate", { id: editor.surfaceId });
  await read(at);
  await tab.until(() => paths(model()).length === 1);
  expect(model().problems[0]).toEqual(
    expect.objectContaining({ uri: file, path: "a.md", builder: "", message: "Wrong" }),
  );

  // and again once it is saved
  at = model().stale;
  await app.write(app.alice, file, "right\n");
  await read(at);
  await tab.until(() => paths(model()).length === 0);
});

test("a command that fails shows in its member's Problems until they take it off", async () => {
  const Break = declare("test.broken").command("break", {
    title: "Break",
    input: s.object({}),
    output: s.object({}),
  });
  // a check of the files open that fails whenever the view reads: nobody ran it, and it lists
  // nothing, or the view would read for ever
  const Check = declare("test.broken").command("check", {
    title: "Check",
    input: s.object({ uri: s.string() }),
    output: s.object({}),
    tags: ["code.problems"],
  });
  let checks = 0;
  const broken = defineFragment({
    id: "test.broken",
    contributes: [
      command(Check, async () => {
        checks++;
        throw new Error("no server for it");
      }),
      command(Break, async () => {
        throw new Error("no space left");
      }),
    ],
  });
  const app = await start(["w"], [broken]);
  const tab = new Subscriber("alice", await app.h.connectWith(app.alice, "alice/build"));
  await app.ok(app.alice, ShowWorkbench, {});
  const { surfaceId } = await app.ok<{ surfaceId: string }>(app.alice, ShowProblems, {});
  const model = () => tab.model(surfaceId) as Json;
  await tab.until(() => Array.isArray(model()?.failures));
  expect(model().failures).toEqual([]);
  await app.write(app.alice, "resource://w/a.md", "a\n");
  const file = { uri: "resource://w/a.md" };
  const editor = await app.ok<{ surfaceId: string }>(app.alice, OpenResource, file);
  await tab.act(WORKBENCH_VIEW, "activate", { id: editor.surfaceId });
  await new Promise((done) => setTimeout(done, 300));
  await tab.act(surfaceId, "refresh");
  expect(checks).toBeGreaterThan(0);
  const at = model().stale ?? 0;
  await new Promise((done) => setTimeout(done, 300));
  expect(model().stale ?? 0).toBe(at);
  expect(model().failures).toEqual([]);

  await app.run(app.alice, Break, {});
  await tab.until(() => (model().stale ?? 0) > at);
  await tab.act(surfaceId, "refresh");
  await tab.until(() => model().failures.length === 1);
  const [failure] = model().failures;
  expect(failure).toMatchObject({ title: "Break", command: Break.id });
  expect(failure.message).toContain('Something went wrong in "Break": no space left');

  await tab.act(surfaceId, "dismiss", { id: failure.id });
  await tab.until(() => model().failures.length === 0);
});
