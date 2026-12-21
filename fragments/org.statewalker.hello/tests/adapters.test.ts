// The hello fragment's adapter, reached by other fragments (ADR fragment-declaration-api, the
// human's answers of 2026-12-20; statewalker/statewalker-root#1004), at the runtime seam:
// - a migrated fragment reaches it with `ctx.get(Greeter)`, which acts as its command's caller:
//   a greeting later it starts is the caller's job, which another member may not follow;
// - `workspace.require(Greeter)`, the old way to reach it acting as the runtime, is refused
//   (statewalker/statewalker-root#1014): a gateway is reached only through a call's context.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { command, commandToken, defineFragment } from "@statewalker/core.kernel";
import { s } from "@statewalker/core.kernel/schema";
import jobs from "@statewalker/system.jobs";
import { GetJob, ListJobs } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { expect, test } from "vitest";
import { Greeter } from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const hello = await fragmentPackage(new URL("..", import.meta.url));

const params = { name: "Lin", seconds: 600, greeting: "Hello" };

/** A fragment in the declaration API: its command starts a greeting later through hello's
 * adapter, as its caller. */
const LaterAsCaller = commandToken("org.example.caller/later", {
  title: "Greet Lin later",
  input: { type: "object", additionalProperties: false },
  output: { type: "object", properties: { job: { type: "string" } }, required: ["job"] },
});
const caller = defineFragment({
  id: "org.example.caller",
  requires: [Greeter],
  contributes: [
    command(LaterAsCaller, async (ctx) => ({
      job: await ctx.get(Greeter).greetLater("Greet Lin", params),
    })),
  ],
});

/** A fragment that reaches the adapter from the workspace, the removed way. */
const CountFromWorkspace = commandToken("org.example.legacy/count", {
  title: "Count",
  access: "read",
  input: {},
  output: s.object({ count: s.integer() }),
});
const legacy = defineFragment({
  id: "org.example.legacy",
  requires: [Greeter],
  contributes: [
    command(CountFromWorkspace, async ({ workspace }) => ({
      count: (await workspace.require(Greeter).greetings()).count,
    })),
  ],
});

async function application() {
  const app = await testApplication([l10n, workbench, jobs, hello, caller, legacy], {
    owner: "alice",
  });
  await app.call("share", "bob", "editor");
  return app;
}

test("another fragment's ctx.get acts as its caller: the job is theirs, a stranger is refused", async () => {
  const app = await application();
  const { job } = await app.run(LaterAsCaller);
  expect((await app.run(ListJobs)).jobs).toMatchObject([{ id: job, starter: "alice" }]);
  expect(await app.run(GetJob, { job })).toMatchObject({ id: job, starter: "alice" });
  // bob, a member, is a stranger to alice's job; mallory is no member at all
  await expect(app.runAs("bob", GetJob, { job })).rejects.toThrow();
  expect((await app.runAs("bob", ListJobs)).jobs).toEqual([]);
  await expect(app.runAs("mallory", LaterAsCaller)).rejects.toThrow();
}, 60_000);

test("the adapter is never reached from the workspace: `workspace.require` refuses it", async () => {
  const app = await application();
  await expect(app.run(CountFromWorkspace)).rejects.toMatchObject({ code: "internal" });
}, 60_000);
