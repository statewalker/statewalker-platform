// The Sync view (statewalker/statewalker-root#861): a member's own, its actions run as them. Alice
// shares from her view and sees the link once; Bob joins from his and syncs; an editor's Share is
// refused and says why; the shares' list on the view holds no grant.

import { Subscriber } from "@statewalker/core.host/testing";
import { afterEach, expect, test } from "vitest";
import { ShareProject, ShowSync, syncView, Unshare } from "../src/api.js";
import { mesh } from "./app.js";

// biome-ignore lint/suspicious/noExplicitAny: components and models are any JSON
type Json = any;

let stop: (() => Promise<void>) | undefined;
afterEach(async () => {
  await stop?.();
  stop = undefined;
});

test("Alice shares from her view, Bob joins and syncs from his", async () => {
  const m = await mesh();
  stop = m.stop;
  const { alice, bob } = m;
  await alice.write("resource://notes/shared/a.md", "one\n");

  const tabA = new Subscriber("tab-a", await alice.connect());
  const { surfaceId: a } = (await alice.run(ShowSync)) as { surfaceId: string };
  expect(a).toBe(syncView("alice"));
  await tabA.until(() => tabA.model(a)?.labels);
  expect(tabA.model(a).title).toBe("Sync with Another Server");
  expect(tabA.model(a).self).toContain("peer-alice");
  expect(tabA.model(a).noShares).toBe("Nothing shared yet.");
  await tabA.write(a, "/project", "/notes/shared");
  await tabA.write(a, "/peer", "peer-bob");
  await tabA.write(a, "/mode", ["write"]); // the Mode picker's value: a list of one
  await tabA.act(a, "share");
  await tabA.until(() => tabA.model(a).shares?.length === 1);
  const link = String(tabA.model(a).made);
  expect(link).toMatch(/^httpeers:\/\/peer-alice\//);
  expect(tabA.model(a).shares[0].line).toBe("/notes/shared → peer-bob (pulls and pushes)");
  expect(tabA.model(a).shareStatus).toBe("/notes/shared → peer-bob");
  expect(tabA.model(a).status).toBe("");
  expect(JSON.stringify(tabA.model(a).shares)).not.toContain(link.split("#")[1]);

  const tabB = new Subscriber("tab-b", await bob.connect());
  const { surfaceId: b } = (await bob.run(ShowSync)) as { surfaceId: string };
  await tabB.until(() => tabB.model(b)?.labels);
  await tabB.write(b, "/link", link);
  await tabB.act(b, "join");
  await tabB.until(() => tabB.model(b).error === "Type the folder to put the files in.");
  await tabB.write(b, "/folder", "/notes/from-alice");
  await tabB.act(b, "join");
  await tabB.until(() => tabB.model(b).joined?.length === 1);
  expect(tabB.model(b).error).toBe("");
  expect(await bob.read("resource://notes/from-alice/a.md")).toBe("one\n");
  await bob.write("resource://notes/from-alice/a.md", "two\n");
  await tabB.act(b, "sync", { project: "resource://notes/from-alice" });
  await tabB.until(() => tabB.model(b).status === "In sync.");
  expect(await alice.read("resource://notes/shared/a.md")).toBe("two\n");
});

test("the view's parts (#371): Mode a choice of two, the link a value to copy, each outcome by its form", async () => {
  const m = await mesh();
  stop = m.stop;
  const tab = new Subscriber("tab-a", await m.alice.connect());
  const { surfaceId } = (await m.alice.run(ShowSync)) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.labels);
  const components = tab.components(surfaceId) as Json[];
  const byId = (id: string) => components.find((c) => c.id === id);
  expect(byId("mode")).toMatchObject({ component: "ChoicePicker", variant: "mutuallyExclusive" });
  expect(byId("mode").options.map((o: Json) => o.value)).toEqual(["read", "write"]);
  expect(tab.model(surfaceId).mode).toEqual(["write"]);
  expect(byId("made")).toMatchObject({ component: "CopyText" });
  const root = byId("root").children as string[];
  expect(root.indexOf("shareStatus")).toBe(root.indexOf("shareForms") + 1);
  expect(root.indexOf("status")).toBe(root.indexOf("joinForms") + 1);
});

test("an editor's Share is refused, and the view says why; each member has their own view", async () => {
  const m = await mesh();
  stop = m.stop;
  const { alice } = m;
  await alice.call("share", "dave", "editor");
  const tab = new Subscriber("tab-d", await alice.connect("dave"));
  const { surfaceId } = (await alice.runAs("dave", ShowSync)) as { surfaceId: string };
  expect(surfaceId).toBe(syncView("dave"));
  await tab.until(() => tab.model(surfaceId)?.labels);
  await tab.write(surfaceId, "/project", "resource://notes");
  await tab.write(surfaceId, "/peer", "peer-bob");
  await tab.act(surfaceId, "share");
  await tab.until(() => tab.model(surfaceId).shareError);
  expect(tab.model(surfaceId).shareError).toMatch(/may not|admin/i);
  expect(tab.model(surfaceId).error).toBe("");
  // Alice's own view is not served to Dave
  await alice.run(ShowSync);
  expect(tab.surfaces()).not.toContain(syncView("alice"));
});

test("the view reloads when the shares change, whoever changed them (SyncChanged)", async () => {
  const m = await mesh();
  stop = m.stop;
  const { alice } = m;
  await alice.write("resource://notes/shared/a.md", "one\n");
  const tab = new Subscriber("tab-a", await alice.connect());
  const { surfaceId } = (await alice.run(ShowSync)) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).shares).toEqual([]);
  // shared through the API, not the view: the view hears it
  const { share } = (await alice.run(ShareProject, {
    project: "resource://notes/shared",
    peer: "peer-bob",
    mode: "read",
  })) as { share: { id: string } };
  await tab.until(() => tab.model(surfaceId).shares?.length === 1);
  expect(tab.model(surfaceId).shares[0]).toEqual({
    id: share.id,
    line: "/notes/shared → peer-bob (pulls only)",
  });
  await alice.run(Unshare, { id: share.id, confirm: false });
  // the model comes in parts: wait for both
  await tab.until(
    () =>
      tab.model(surfaceId).shares?.length === 0 &&
      tab.model(surfaceId).noShares === "Nothing shared yet.",
  );
});
