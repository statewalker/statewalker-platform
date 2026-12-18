// The Sync view (statewalker/statewalker-root#861): a member's own, its actions run as them. Alice
// shares from her view and sees the link once; Bob joins from his and syncs; an editor's Share is
// refused and says why; the shares' list on the view holds no grant.

import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { afterEach, expect, test } from "vitest";
import { ShowSync, syncView } from "../src/api.js";
import { mesh } from "./app.js";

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
  expect(tabA.model(a).title).toBe("File sync");
  expect(tabA.model(a).self).toContain("peer-alice");
  expect(tabA.model(a).noShares).toBe("Nothing shared yet.");
  await tabA.write(a, "/project", "resource://notes/shared");
  await tabA.write(a, "/peer", "peer-bob");
  await tabA.act(a, "share");
  await tabA.until(() => tabA.model(a).shares?.length === 1);
  const link = String(tabA.model(a).made);
  expect(link).toMatch(/^httpeers:\/\/peer-alice\//);
  expect(tabA.model(a).shares[0].line).toBe(
    "resource://notes/shared → peer-bob (pulls and pushes)",
  );
  expect(JSON.stringify(tabA.model(a).shares)).not.toContain(link.split("#")[1]);

  const tabB = new Subscriber("tab-b", await bob.connect());
  const { surfaceId: b } = (await bob.run(ShowSync)) as { surfaceId: string };
  await tabB.until(() => tabB.model(b)?.labels);
  await tabB.write(b, "/link", link);
  await tabB.write(b, "/folder", "resource://notes/from-alice");
  await tabB.act(b, "join");
  await tabB.until(() => tabB.model(b).joined?.length === 1);
  expect(tabB.model(b).error).toBe("");
  expect(await bob.read("resource://notes/from-alice/a.md")).toBe("one\n");
  await bob.write("resource://notes/from-alice/a.md", "two\n");
  await tabB.act(b, "sync", { project: "resource://notes/from-alice" });
  await tabB.until(() => tabB.model(b).status === "In sync.");
  expect(await alice.read("resource://notes/shared/a.md")).toBe("two\n");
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
  await tab.until(() => tab.model(surfaceId).error);
  expect(tab.model(surfaceId).error).toMatch(/may not|admin/i);
  // Alice's own view is not served to Dave
  await alice.run(ShowSync);
  expect(tab.surfaces()).not.toContain(syncView("alice"));
});
