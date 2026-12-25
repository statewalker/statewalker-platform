// The search view on the test application (statewalker/statewalker-root#862): one per member, its
// search run as the member who acts, so it shows only what they may read; a result opens in its
// editor.

import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { WriteFile } from "@statewalker/system.files/api";
import { dialogsView, ShowWorkbench } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import { ShowSearch, searchView } from "../src/api.js";
import { fragments, type Json } from "./app.js";

test("the search view searches as its member and opens a result", async () => {
  const app = await testApplication(fragments, { owner: "alice" });
  await app.run(WriteFile, { uri: "resource://notes/a/open.md", text: "# Plan\nOpen plan." });
  await app.run(WriteFile, { uri: "resource://notes/b/plan.md", text: "# Plan\nHidden plan." });
  // a viewer's connection only reads (it runs no action): bob is an editor kept out of b/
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
  await app.run(WriteFile, { uri: "resource://notes/b/scan.pdf", text: "scan" });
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
