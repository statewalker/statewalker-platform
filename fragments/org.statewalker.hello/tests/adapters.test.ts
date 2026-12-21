// The hello fragment's adapter, reached by other fragments (ADR fragment-declaration-api, the
// human's answers of 2026-12-20; statewalker/statewalker-root#1004), at the runtime seam:
// - a migrated fragment reaches it with `ctx.get(Greeter)`, which acts as its command's caller:
//   a greeting later it starts is the caller's job, which another member may not follow;
// - a fragment not migrated yet reaches it with `workspace.require(Greeter)`, which acts as the
//   runtime: it keeps working, and the job it starts is the runtime's own.

import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { adapterToken, command, commandToken, defineFragment } from "@statewalker/core.kernel";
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
  version: "1.0.0",
  requires: [Greeter],
  contributes: () => [
    command(LaterAsCaller, async (ctx) => ({
      job: await ctx.get(Greeter).greetLater("Greet Lin", params),
    })),
  ],
});

/** A fragment not migrated: the old declarations, the adapter from the workspace. */
const LaterAsRuntime = commandToken<Record<string, never>, { job: string }>(
  "org.example.legacy/later",
);
const CountAsRuntime = commandToken<Record<string, never>, { count: number }>(
  "org.example.legacy/count",
  { access: "read" },
);
const legacy = defineFragment({
  id: "org.example.legacy",
  version: "1.0.0",
  requires: [adapterToken("org.statewalker.hello/greeter")],
  contributes: () => [
    command(
      LaterAsRuntime,
      async ({ workspace }) => ({
        job: await workspace.require(Greeter).greetLater("Greet Lin", params),
      }),
      "Later",
    ),
    command(
      CountAsRuntime,
      async ({ workspace }) => ({ count: (await workspace.require(Greeter).greetings()).count }),
      "Count",
    ),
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

test("a fragment not migrated keeps working against the adapter, acting as the runtime", async () => {
  const app = await application();
  expect(await app.run(CountAsRuntime)).toEqual({ count: 0 });
  const { job } = await app.run(LaterAsRuntime);
  expect(job).toMatch(/^[0-9a-f-]{36}$/);
  // the runtime's own job, not alice's
  expect(
    (await app.run(ListJobs)).jobs.filter((j: { starter: string }) => j.starter === "alice"),
  ).toEqual([]);
}, 60_000);
