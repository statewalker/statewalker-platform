// The search view on the test application (statewalker/statewalker-root#862): one per member, its
// search run as the member who acts, so it shows only what they may read; a result opens in its
// editor.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, provide } from "@statewalker/core.sdk";
import { OpenResource, WriteFile } from "@statewalker/system.files/api";
import {
  dialogsView,
  Findable,
  ShowWorkbench,
  WORKBENCH_VIEW,
} from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { indexesView, ShowIndexes, ShowSearch, searchView } from "../src/api.js";
import { fragments, type Json } from "./app.js";

test("the search view searches as its member and opens a result", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/a/open.md", text: "# Plan\nOpen plan." });
  await app.run(WriteFile, { uri: "resource://notes/b/plan.md", text: "# Plan\nHidden plan." });
  // bob is an editor kept out of b/
  await app.call("share", "bob", "editor");
  await app.call("setRules", [{ path: "resource://notes/b", mode: "hidden", role: "editor" }]);

  const alice = new Subscriber("alice", await app.connect());
  const { surfaceId } = await app.run(ShowSearch);
  expect(surfaceId).toBe(searchView("alice"));
  await alice.until(() => alice.model(surfaceId)?.labels);
  await alice.act(surfaceId, "search", { query: "plan" });
  await alice.until(() => alice.model(surfaceId).results?.length === 2);

  const bob = new Subscriber("bob", await app.connect("bob"));
  const mine = await app.runAs("bob", ShowSearch);
  expect(mine.surfaceId).toBe(searchView("bob"));
  await bob.until(() => bob.model(mine.surfaceId)?.labels);
  await bob.act(mine.surfaceId, "search", { query: "plan" });
  await bob.until(() => bob.model(mine.surfaceId).results !== null);
  expect(bob.model(mine.surfaceId).results.map((r: Json) => r.uri)).toEqual([
    "resource://notes/a/open.md",
  ]);

  await app.run(ShowWorkbench);
  // read again, and told so by a notification of alice's own
  await app.run(WriteFile, { uri: "resource://notes/b/scan.pdf", text: "a\0b" });
  const reading: unknown[] = [];
  const seen = setInterval(() => reading.push(alice.model(surfaceId)?.rereading), 1);
  await alice.act(surfaceId, "read", { project: "resource://notes" });
  await alice.until(() => alice.model(surfaceId).reread > 0);
  clearInterval(seen);
  expect(reading).toContain("resource://notes");
  expect(alice.model(surfaceId).rereading).toBe("");
  // the files left out are never in the view's data: a member's agent may receive it
  expect(JSON.stringify(alice.model(surfaceId))).not.toContain("scan.pdf");
  // nor are the project and its count in the notification, which that agent may receive too
  await alice.until(() =>
    JSON.stringify(alice.model(dialogsView("alice")) ?? {}).includes("The files were read again."),
  );
  expect(JSON.stringify(alice.model(dialogsView("alice")))).not.toMatch(/notes|Files read/);
  await alice.act(surfaceId, "open", { uri: "resource://notes/a/open.md" });
  await alice.until(
    () => alice.model(dialogsView("alice"))?.focus?.id === "editor:resource://notes/a/open.md",
  );
  app.sleep();
});

test("the search view finds lines by a pattern, as its member, and words again after", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/a/open.md", text: "# Plan\nOne TODO.\ntodo" });
  await app.run(WriteFile, { uri: "resource://notes/b/plan.md", text: "# Plan\nA hidden TODO." });
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: "resource://notes/b", mode: "hidden", role: "viewer" }]);
  const bob = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", ShowSearch);
  await bob.until(() => bob.model(surfaceId)?.labels);
  const model = () => bob.model(surfaceId);
  const shown = () => model().lines?.map((l: Json) => [l.uri, l.line, l.text]);

  await bob.act(surfaceId, "search", { query: "TO+DO", byPattern: true });
  await bob.until(() => model().lines?.length === 2);
  expect(shown()).toEqual([
    ["resource://notes/a/open.md", 2, "One TODO."],
    ["resource://notes/a/open.md", 3, "todo"],
  ]);
  expect(model()).toMatchObject({ byPattern: true, matchCase: false, partial: false });
  expect(model().results ?? null).toBeNull();
  await bob.act(surfaceId, "search", { query: "TODO", byPattern: true, matchCase: true });
  await bob.until(() => model().lines?.length === 1);

  await bob.act(surfaceId, "search", { query: "(a|b)", byPattern: true });
  await bob.until(() => model().status);
  expect(model().status).toMatch(/not taken: it has a group/);
  expect(model().lines ?? null).toBeNull();

  await bob.act(surfaceId, "search", { query: "plan" });
  await bob.until(() => model().results?.length === 1);
  expect(model()).toMatchObject({ byPattern: false, status: "" });
  expect(model().lines ?? null).toBeNull();
  app.sleep();
});

test("a search empties the list at once; a late answer never fills a newer one's", async () => {
  // something found beside the files, as late as the last word of the search says (ms)
  const slow = defineFragment({
    id: "test.slow",
    title: "Slow",
    contributes: [
      provide(Findable, {
        level: "workspace",
        create: () => ({
          id: "test.slow/things",
          async find(_scope, query) {
            await new Promise((done) => setTimeout(done, Number(query.split(" ").pop()) || 0));
            return [{ title: query, kind: "Thing", command: "test.slow/open" }];
          },
        }),
      }),
    ],
  });
  const app = await testApplication([...fragments, slow], { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/plan.md", text: "# Plan\nA plan." });
  const alice = new Subscriber("alice", await app.connect());
  const { surfaceId } = await app.run(ShowSearch);
  const model = () => alice.model(surfaceId);
  await alice.until(() => model()?.labels);
  await alice.act(surfaceId, "search", { query: "plan", turn: "1" });
  await alice.until(() => model().results?.length === 1 && model().busy === false);

  const old = alice.act(surfaceId, "search", { query: "plan 500", turn: "2" });
  await alice.until(() => model().turn === "2" && !model().results);
  expect(model()).toMatchObject({ query: "plan 500", busy: true, things: [] });
  const last = alice.act(surfaceId, "search", { query: "plan 1500", turn: "3" });
  await old;
  await alice.until(() => model().turn === "3");
  expect(model()).toMatchObject({ query: "plan 1500", busy: true, things: [] });
  await last;
  await alice.until(() => model().busy === false);
  expect(model().things.map((t: Json) => t.title)).toEqual(["plan 1500"]);

  // one that fails is no longer running either
  await alice.act(surfaceId, "search", { query: "(a|b)", byPattern: true });
  await alice.until(() => model().status);
  expect(model()).toMatchObject({ busy: false, things: [] });
  expect(model().results ?? model().lines ?? null).toBeNull();
  app.sleep();
});

test("a viewer searches in their own view, and does nothing else there", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/a/open.md", text: "# Plan\nOpen plan." });
  await app.run(WriteFile, { uri: "resource://notes/b/plan.md", text: "# Plan\nHidden plan." });
  await app.call("share", "bob", "viewer");
  await app.call("setRules", [{ path: "resource://notes/b", mode: "hidden", role: "viewer" }]);

  const bob = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", ShowSearch);
  await bob.until(() => bob.model(surfaceId)?.labels);
  expect(bob.model(surfaceId).reader).toBe(true);
  await bob.act(surfaceId, "search", { query: "plan" });
  await bob.until(() => bob.model(surfaceId).results !== null);
  expect(bob.model(surfaceId).results.map((r: Json) => r.uri)).toEqual([
    "resource://notes/a/open.md",
  ]);
  for (const [action, input] of [
    ["read", { project: "resource://notes" }],
    ["open", { uri: "resource://notes/a/open.md" }],
  ] as const)
    expect(await bob.act(surfaceId, action, input), action).toMatchObject({ ok: false });

  // an editor now: the next search says so
  await app.call("share", "bob", "editor");
  const again = new Subscriber("bob", await app.connect("bob"));
  await again.until(() => again.model(surfaceId)?.labels);
  await again.act(surfaceId, "search", { query: "plan" });
  await again.until(() => again.model(surfaceId).reader === false);
  app.sleep();
});

test("the panel of the indexes is its member's own, and holds only its texts", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/site/.project/manifest.json", text: "{}" });
  await app.call("share", "bob", "viewer");
  const bob = new Subscriber("bob", await app.connect("bob"));
  const { surfaceId } = await app.runAs("bob", ShowIndexes);
  expect(surfaceId).toBe(indexesView("bob"));
  await bob.until(() => bob.model(surfaceId)?.labels);
  expect(bob.model(surfaceId).reader).toBe(true);
  expect(JSON.stringify(bob.model(surfaceId))).not.toContain("site");
  const alice = await app.run(ShowIndexes);
  expect(alice.surfaceId).toBe(indexesView("alice"));
  app.sleep();
});

test("the view offers the folder of the file in front, while it is open", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/papers/offer.md", text: "# Offer" });
  await app.run(WriteFile, { uri: "resource://notes/web/.project/manifest.json", text: "{}" });
  await app.run(WriteFile, { uri: "resource://notes/web/src/a.md", text: "# A" });
  const alice = new Subscriber("alice", await app.connect());
  await app.run(ShowWorkbench);
  const { surfaceId } = await app.run(ShowSearch);
  await alice.until(() => alice.model(surfaceId)?.labels);
  expect(alice.model(surfaceId).current).toBe("");
  const front = async (uri: string) => {
    const opened = await app.run(OpenResource, { uri });
    await alice.until(() => alice.model(WORKBENCH_VIEW));
    await alice.act(WORKBENCH_VIEW, "activate", { id: opened.surfaceId });
  };
  await front("resource://notes/papers/offer.md");
  await alice.until(() => alice.model(surfaceId).current === "/notes/papers");
  // a project's file offers the project
  await front("resource://notes/web/src/a.md");
  await alice.until(() => alice.model(surfaceId).current.startsWith("/notes/web"));
  app.sleep();
});
