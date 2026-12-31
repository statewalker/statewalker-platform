// The hello fragment on its own test application (statewalker-platform#338): the fragment and what
// it requires (system.l10n's L10n; the runtime's Views), with system.workbench for its greeting
// setting, driven through its commands and
// its view, signed in through the edge: greet answers with the greeting setting and counts, its
// name checked; the count survives a sleep; the Hello view greets the name typed in it; agents and
// MCP reach greet and the count, not the view; a stranger is refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { fragmentPackage, testApplication } from "@statewalker/core.host.node/testing";
import { defineFragment, messages } from "@statewalker/core.sdk";
import jobs from "@statewalker/system.jobs";
import { GetJob, ListJobs } from "@statewalker/system.jobs/api";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { SetSetting } from "@statewalker/system.workbench/api";
import { expect, test, vi } from "vitest";
import {
  CountGreetings,
  Greet,
  GreetingJob,
  GreetLater,
  HELLO_VIEW,
  ShowHello,
} from "../src/api.js";

// its runtime half and its server part, paired by its package's entries (`.`, `./server`)
const hello = await fragmentPackage(new URL("..", import.meta.url));

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function helloRuntime() {
  const app = await testApplication([l10n, workbench, hello], { owner: "alice" });
  const run = app.run as (command: { id: string }, args?: object) => Promise<Json>;
  return { app, run };
}

test("greet answers with the greeting setting and counts; the count survives a sleep", async () => {
  const { app, run } = await helloRuntime();
  expect(await run(Greet, { name: "Ada" })).toEqual({ message: "Hello, Ada!", count: 1 });
  await run(SetSetting, { key: "org.statewalker.hello/greeting", value: "Hi" });
  expect(await run(Greet, { name: " Bob " })).toEqual({ message: "Hi, Bob!", count: 2 });
  await expect(run(Greet, { name: "  " })).rejects.toThrow(/1 to 100/);
  await expect(run(Greet, { name: "x".repeat(101) })).rejects.toThrow(/1 to 100/);
  app.sleep();
  expect(await run(CountGreetings)).toEqual({ count: 2, last: "Bob" });
}, 60_000);

test("the Hello view greets the name typed in it, and shows the count", async () => {
  const { app, run } = await helloRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowHello);
  expect(surfaceId).toBe(HELLO_VIEW);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).count).toBe("Greetings so far: 0");
  await tab.write(surfaceId, "/name", "Grace");
  expect(await tab.act(surfaceId, "greet")).toEqual({ ok: true });
  await tab.until(() => tab.model(surfaceId).message === "Hello, Grace!");
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

// The view reloads on the typed change its type declares (`on: [GreetingsChanged]`), which the
// server part announces with each greeting: a greeting run by anyone, not only by the view.
test("the open Hello view shows a greeting run elsewhere, and its tab's title", async () => {
  const { app, run } = await helloRuntime();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.labels);
  expect(tab.model(surfaceId).title).toBe("Hello");
  await run(Greet, { name: "Ada" });
  await tab.until(() => tab.model(surfaceId).count === "Greetings so far: 1");
}, 60_000);

test("agents and MCP reach greet and the count, not the view; a stranger is refused", async () => {
  const { app } = await helloRuntime();
  const tools = ((await app.call("tools")) as { name: string }[]).map((t) => t.name);
  expect(tools).toEqual(
    expect.arrayContaining(["org_statewalker_hello__greet", "org_statewalker_hello__greetings"]),
  );
  expect(tools).not.toContain("org_statewalker_hello__show");
  await expect(app.runAs("mallory", Greet, { name: "Eve" })).rejects.toThrow();
  expect(await app.run(CountGreetings)).toEqual({ count: 0, last: null });
}, 60_000);

// A greeting later, as a job (statewalker/statewalker-root#879): the fragment's Workflow
// "greet-later" (src/workflow.ts) waits, then greets once in a step; the command answers with the
// job's id at once, and the job's status follows it to its greeting.
test("greet-later starts a job that waits, then greets once; its status follows it", async () => {
  const { run } = await helloRuntime();
  const { job } = await run(GreetLater, { name: "Lin", seconds: 1 });
  expect(job).toMatch(/^[0-9a-f-]{36}$/);
  expect(["queued", "running", "waiting"]).toContain((await run(GreetingJob, { job })).status);
  for (const end = Date.now() + 20_000; Date.now() < end; ) {
    if ((await run(GreetingJob, { job })).status === "complete") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  expect(await run(GreetingJob, { job })).toEqual({
    status: "complete",
    output: { message: "Hello, Lin!", count: 1 },
  });
  expect(await run(CountGreetings)).toEqual({ count: 1, last: "Lin" });
  await expect(run(GreetLater, { name: " ", seconds: 1 })).rejects.toThrow(/1 to 100/);
  await expect(run(GreetLater, { name: "Lin", seconds: 0 })).rejects.toThrow(/1 to 3600/);
  // a declared error (`fail(GreetingJob, "not-found", { job })`), its message its description
  await expect(run(GreetingJob, { job: "nobody" })).rejects.toThrow(/No greeting job "nobody"/);
}, 60_000);

// A failure's message in the interface language (statewalker/statewalker-root#1005), through
// system.l10n: a declared error's from the fragment's `error.<code>` text, a refused input's from
// the runtime's `error.invalid-input` (namespace `runtime`), here both from a French pack.
test("a refused input and a declared error are told in the interface language", async () => {
  const french = defineFragment({
    id: "org.example.hello-fr",
    contributes: [
      messages("fr", { "error.not-found": "Aucune salutation « {job} »" }, "org.statewalker.hello"),
      messages("fr", { "error.invalid-input": "Arguments refusés : {problems}" }, "runtime"),
    ],
  });
  const app = await testApplication([l10n, workbench, hello, french], {
    owner: "alice",
    settings: { "system.l10n/locale": "fr" },
  });
  await expect(app.run(GreetingJob, { job: "nobody" })).rejects.toThrow(
    "Aucune salutation « nobody »",
  );
  await expect(app.run(Greet, { name: "" })).rejects.toThrow(
    "Arguments refusés : name: Who to greet (1 to 100 characters)",
  );
}, 60_000);

// The greeting later is a job of its caller's (statewalker/statewalker-root#880): system.jobs lists
// it with its title, and follows its log line and progress to its result.
test("greet-later is the caller's job: listed with its title, its log and progress followed", async () => {
  const app = await testApplication([l10n, workbench, jobs, hello], { owner: "alice" });
  const { job } = await app.run(GreetLater, { name: "Lin", seconds: 1 });
  const { jobs: listed } = await app.run(ListJobs);
  expect(listed).toMatchObject([{ id: job, title: "Greet Lin", starter: "alice" }]);
  for (const end = Date.now() + 20_000; Date.now() < end; ) {
    if ((await app.run(GetJob, { job })).status === "complete") break;
    await new Promise((r) => setTimeout(r, 100));
  }
  expect(await app.run(GetJob, { job })).toMatchObject({
    status: "complete",
    progress: { done: 1, total: 1 },
    log: [{ stamp: 1, text: "Greeting Lin" }],
    output: { message: "Hello, Lin!", count: 1 },
  });
}, 60_000);

test("the Hello view's Greet later starts a job of its member's, greeting the name typed", async () => {
  const app = await testApplication([l10n, workbench, jobs, hello], { owner: "alice" });
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = await app.run(ShowHello);
  await tab.until(() => tab.model(surfaceId)?.labels?.later);
  expect(tab.model(surfaceId).labels.later).toBe("Greet later");
  await tab.write(surfaceId, "/name", "Grace");
  expect(await tab.act(surfaceId, "greetLater")).toEqual({ ok: true });
  await tab.until(() => /Grace/.test(tab.model(surfaceId).message));
  expect(tab.model(surfaceId).message).toBe("Greeting Grace in 10 seconds");
  const { jobs: listed } = await app.run(ListJobs);
  expect(listed).toMatchObject([{ title: "Greet Grace", starter: "alice" }]);
  // it waits ten seconds by now: nothing of it is on its way when the file's tests are over
  await vi.waitFor(
    async () => expect((await app.run(ListJobs)).jobs[0]?.status).toBe("waiting"),
    10_000,
  );
}, 60_000);
