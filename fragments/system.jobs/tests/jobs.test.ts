// Jobs through their commands (statewalker/statewalker-root#880), on the test application (app.ts)
// in the Node host: a job started by a fragment's command answers its id at once and is listed as
// its starter's; its progress and log follow it, a reader catches up from its last stamp, after
// the host slept too; a waiting job cancelled ends at once, a running step gets its abort signal
// and no step starts after it; a failed step errors the job. A job and its log are seen by their
// starter and admins only; an agent's job is marked with it, and an agent cancels only its own.

import { issueToken, withinFiles } from "@statewalker/core.sdk/access/tokens";
import { afterEach, expect, test } from "vitest";
import { CancelJob, GetJob, type JobDetail, type JobInfo, ListJobs } from "../src/api.js";
import { start, until } from "./app.js";
import { Go, StartWork } from "./stand-in.js";

let app: Awaited<ReturnType<typeof start>> | undefined;
afterEach(async () => {
  await app?.h.close();
  app = undefined;
});

async function jobsApp() {
  app = await start();
  const { ok } = app;
  const get = (token: string, job: string, since?: number) =>
    ok<JobDetail>(token, GetJob, since === undefined ? { job } : { job, since });
  const list = async (token: string) => (await ok<{ jobs: JobInfo[] }>(token, ListJobs)).jobs;
  const work = async (token: string, args: object) =>
    (await ok<{ job: string }>(token, StartWork, { steps: 2, ...args })).job;
  const status = async (token: string, job: string) => (await get(token, job)).status;
  return { ...app, get, list, work, status };
}

test("a job starts at once, its progress and log follow it, a reader catches up from a stamp", async () => {
  const { alice, ok, get, list, work, status } = await jobsApp();
  const job = await work(alice, { title: "Export notes", steps: 3, gate: true });
  expect(job).toMatch(/^[0-9a-f-]{36}$/);
  const [listed] = await list(alice);
  expect(listed).toMatchObject({
    id: job,
    fragment: "test.jobs-work",
    workflow: "work",
    title: "Export notes",
    starter: "alice",
  });
  expect(listed?.agent).toBeUndefined();
  expect(["queued", "running", "waiting"]).toContain(listed?.status);
  await until(async () => (await status(alice, job)) === "waiting");

  await ok(alice, Go, { job });
  await until(async () => (await get(alice, job)).progress?.done === 1);
  const first = await get(alice, job);
  expect(first.log.map((l) => l.text)).toEqual(["step 1 of 3"]);
  expect(first.progress).toEqual({ done: 1, total: 3 });

  await ok(alice, Go, { job });
  await until(async () => (await get(alice, job)).progress?.done === 2);
  // only what came after the stamp read
  const next = await get(alice, job, first.stamp);
  expect(next.log.map((l) => l.text)).toEqual(["step 2 of 3"]);
  expect(next.stamp).toBeGreaterThan(first.stamp);

  await ok(alice, Go, { job });
  await until(async () => (await status(alice, job)) === "complete");
  const done = await get(alice, job);
  expect(done).toMatchObject({
    status: "complete",
    progress: { done: 3, total: 3 },
    output: { steps: 3 },
  });
  expect(done.ended).toBeGreaterThan(0);
  expect(done.log.map((l) => l.text)).toEqual(["step 1 of 3", "step 2 of 3", "step 3 of 3"]);
}, 60_000);

test("after the host slept, the job goes on and its log is caught up from the start", async () => {
  const { h, alice, ok, get, work, status } = await jobsApp();
  const job = await work(alice, { title: "Re-index", gate: true });
  await until(async () => (await status(alice, job)) === "waiting");
  await ok(alice, Go, { job });
  await until(async () => (await get(alice, job)).log.length === 1);
  await h.sleep();
  expect((await get(alice, job)).log.map((l) => l.text)).toEqual(["step 1 of 2"]);
  await ok(alice, Go, { job });
  await until(async () => (await status(alice, job)) === "complete");
  expect((await get(alice, job, 1)).log.map((l) => l.text)).toEqual(["step 2 of 2"]);
}, 60_000);

test("a job waiting on ask-user or an approval says it waits on a person, until it moves on", async () => {
  const { alice, ok, get, list, work, status } = await jobsApp();
  const asked = await work(alice, { title: "Ask", steps: 1, gate: true, ask: "ask-user" });
  await until(async () => (await status(alice, asked)) === "waiting");
  expect(await get(alice, asked)).toMatchObject({ status: "waiting", waitsOn: "ask-user" });
  expect((await list(alice)).find((j) => j.id === asked)?.waitsOn).toBe("ask-user");
  // answered: the job moves on and waits on nobody
  await ok(alice, Go, { job: asked });
  await until(async () => (await status(alice, asked)) === "complete");
  expect((await get(alice, asked)).waitsOn).toBeUndefined();
  expect((await list(alice)).find((j) => j.id === asked)?.waitsOn).toBeUndefined();

  const approval = await work(alice, { title: "Approve", steps: 1, gate: true, ask: "approval" });
  await until(async () => (await status(alice, approval)) === "waiting");
  expect((await get(alice, approval)).waitsOn).toBe("approval");
  // a job that ends while it waits waits on nobody
  await ok(alice, CancelJob, { job: approval });
  expect(await get(alice, approval)).toMatchObject({ status: "cancelled" });
  expect((await get(alice, approval)).waitsOn).toBeUndefined();
  // a plain wait (a timer, an event no person sends) is not one
  const plain = await work(alice, { title: "Wait", steps: 1, gate: true });
  await until(async () => (await status(alice, plain)) === "waiting");
  expect((await get(alice, plain)).waitsOn).toBeUndefined();
}, 60_000);

test("a waiting job cancelled ends at once", async () => {
  const { alice, ok, get, list, work, status } = await jobsApp();
  const job = await work(alice, { title: "Wait", gate: true });
  await until(async () => (await status(alice, job)) === "waiting");
  const cancelled = await ok<JobInfo>(alice, CancelJob, { job });
  expect(cancelled.status).toBe("cancelled");
  expect((await list(alice))[0]?.status).toBe("cancelled");
  // a gate opened after changes nothing: no step ran
  await ok(alice, Go, { job });
  await new Promise((r) => setTimeout(r, 500));
  expect(await get(alice, job)).toMatchObject({ status: "cancelled", log: [] });
}, 60_000);

test("a running step gets its abort signal, and no step starts after it", async () => {
  const { alice, ok, get, work, status } = await jobsApp();
  const job = await work(alice, { title: "Long", long: true });
  await until(async () => (await get(alice, job)).log.length === 1);
  const cancelling = await ok<JobInfo>(alice, CancelJob, { job });
  expect(cancelling.status).toBe("running");
  expect(cancelling.cancelling).toBe(true);
  await until(async () => (await status(alice, job)) === "cancelled");
  // the step stopped early (not after its 20 s), and step 2 never started
  expect((await get(alice, job)).log.map((l) => l.text)).toEqual(["step 1 of 2", "step 1 stopped"]);
  // cancelling an ended job leaves it as it ended
  expect((await ok<JobInfo>(alice, CancelJob, { job })).status).toBe("cancelled");
}, 60_000);

test("a failed step errors the job, with its error", async () => {
  const { alice, get, work, status } = await jobsApp();
  const job = await work(alice, { title: "Doomed", fail: true });
  await until(async () => (await status(alice, job)) === "errored");
  expect((await get(alice, job)).error).toMatch(/the disk is full/);
}, 60_000);

test("a job and its log are seen and cancelled by their starter and admins only", async () => {
  const { alice, bob, carol, run, ok, list, work, status } = await jobsApp();
  const bobs = await work(bob, { title: "Bob's", gate: true });
  const alices = await work(alice, { title: "Alice's", gate: true });
  await until(async () => (await status(alice, bobs)) === "waiting");
  // bob sees his own; alice, the owner, sees both; carol sees none
  expect((await list(bob)).map((j) => j.id)).toEqual([bobs]);
  expect((await list(alice)).map((j) => j.id).sort()).toEqual([alices, bobs].sort());
  expect(await list(carol)).toEqual([]);
  expect((await run(carol, GetJob, { job: bobs })).status).toBe(404);
  expect((await run(bob, GetJob, { job: alices })).status).toBe(404);
  expect((await run(carol, CancelJob, { job: bobs })).status).toBe(404);
  expect((await run(bob, CancelJob, { job: alices })).status).toBe(404);
  expect(await status(bob, bobs)).toBe("waiting");
  // an admin cancels another member's job
  expect((await ok<JobInfo>(alice, CancelJob, { job: bobs })).status).toBe("cancelled");
}, 60_000);

test("an agent's job is marked with it; an agent sees its user's jobs and cancels only its own", async () => {
  const { alice, agent, other, run, ok, list, work, status } = await jobsApp();
  const mine = await work(alice, { title: "Alice's", gate: true });
  const its = await work(agent, { title: "The assistant's", gate: true });
  await until(async () => (await status(alice, its)) === "waiting");
  const listed = await list(agent);
  expect(listed.find((j) => j.id === its)).toMatchObject({ starter: "alice", agent: "assistant" });
  expect(listed.map((j) => j.id)).toContain(mine);
  // not its user's own job, not another agent's
  expect((await run(agent, CancelJob, { job: mine })).status).toBe(403);
  expect((await run(other, CancelJob, { job: its })).status).toBe(403);
  expect(await status(alice, mine)).toBe("waiting");
  expect((await ok<JobInfo>(agent, CancelJob, { job: its })).status).toBe("cancelled");
  // its user cancels her own
  expect((await ok<JobInfo>(alice, CancelJob, { job: mine })).status).toBe("cancelled");
}, 60_000);

test("an agent held to chosen files sees the jobs started under the same files alone", async () => {
  const { alice, agent, run, list, work } = await jobsApp();
  const held = withinFiles(agent, ["notes/a.md"]);
  const elsewhere = withinFiles(agent, ["notes/b.md"]);
  const mine = await work(alice, { title: "Alice's" });
  const free = await work(agent, { title: "The assistant's" });
  const its = await work(held, { title: "On chosen files" });
  // what the others read, their titles, logs and errors tell
  expect((await list(held)).map((j) => j.id)).toEqual([its]);
  expect(await list(elsewhere)).toEqual([]);
  for (const job of [mine, free]) expect((await run(held, GetJob, { job })).status).toBe(404);
  for (const token of [alice, agent]) expect(await list(token)).toHaveLength(3);
});

test("a job's run acts as its starter: their access, their agent", async () => {
  const { h, alice, bob, agent, ok, get, work, status } = await jobsApp();
  const SECRET = "w/secret";
  await h.api("runtime", "alice/jobs", "setRules", [
    { path: `resource://${SECRET}`, mode: "hidden", user: "bob" },
  ]);
  const done = async (token: string, job: string) => {
    await until(async () => ["complete", "errored"].includes(await status(token, job)));
    return (await get(token, job)).output;
  };
  // bob's job runs as bob: the path hidden from him is hidden from it
  expect(await done(bob, await work(bob, { title: "Bob's", who: SECRET }))).toEqual({
    principal: "bob",
    agent: null,
    access: "hidden",
  });
  // alice's agent's job runs as alice, marked with her agent
  expect(await done(alice, await work(agent, { title: "Its", who: SECRET }))).toMatchObject({
    principal: "alice",
    agent: "assistant",
  });
  void ok;
}, 60_000);

// What reaches the runtime's job index from a fragment (on Cloudflare, a fragment Worker's binding
// back) names a job only: the runtime reads who started it, its title and where it stands from the
// fragment's own instance, and refuses a fragment it does not run. A forged start or report
// changes nothing (gate pass 1 of statewalker/statewalker-platform#445, H2).
test("a forged start or report from a fragment changes no job", async () => {
  const { h, alice, bob, list, work, status, get } = await jobsApp();
  const internal = (method: string, ...args: unknown[]) =>
    h.api("runtime", "alice/jobs", method, ...args);
  // a job its fragment's instance never started; a fragment the runtime does not run
  await expect(internal("jobStarted", "test.jobs-work", "forged")).rejects.toThrow();
  await expect(internal("jobStarted", "org.example.nope", "forged")).rejects.toThrow();
  // the old shape, a whole record, is refused too
  await expect(
    internal("jobStarted", {
      id: "forged",
      fragment: "test.jobs-work",
      workflow: "work",
      title: "x",
      starter: "bob",
    }),
  ).rejects.toThrow();
  expect(await list(bob)).toEqual([]);

  // a real job: a report claiming it errored does not make it so
  const job = await work(alice, { title: "Real", gate: true });
  await until(async () => (await status(alice, job)) === "waiting");
  await internal("jobUpdate", job, { status: "errored", error: "forged" });
  const read = await get(alice, job);
  expect(read.status).toBe("waiting");
  expect(read.error).toBeUndefined();
}, 60_000);

// A run acts as its starter as they stand when it runs, not as they stood when it started (gate
// pass 2 of statewalker/statewalker-platform#445): a starter taken off the runtime, or out of the
// team that made them a member, leaves their waiting job nothing to act with; an agent's job is
// narrowed by the rules for agents, as the agent is.
test("a run acts as its starter now: removed, out of their team, or an agent narrowed", async () => {
  const { h, alice, bob, agent, ok, get, work, status } = await jobsApp();
  const RT = "alice/jobs";
  const ended = async (job: string) => {
    await until(async () => ["complete", "errored"].includes(await status(alice, job)));
    return get(alice, job);
  };
  const go = (job: string) => ok(alice, Go, { job });

  // bob, a member by his own grant, taken off while his job waits: it acts with nothing
  const bobs = await work(bob, { title: "Bob's", who: "w/a", gate: true });
  await until(async () => (await status(alice, bobs)) === "waiting");
  await h.api("runtime", RT, "share", "bob", null);
  await go(bobs);
  expect((await ended(bobs)).status).toBe("errored");

  // dan, a member through team eng, out of it (his latest token names no team) while it waits
  const secret = (h.env as unknown as { AUTH_SECRET_KEY: string }).AUTH_SECRET_KEY;
  await h.api("runtime", RT, "share", "eng", "editor");
  const dan = issueToken(secret, "dan", { teams: ["eng"] });
  const dans = await work(dan, { title: "Dan's", who: "w/a", gate: true });
  await until(async () => (await status(alice, dans)) === "waiting");
  expect(
    (await work(issueToken(secret, "dan"), { title: "x" }).catch((e) => String(e))) as string,
  ).toMatch(/403/);
  await go(dans);
  expect((await ended(dans)).status).toBe("errored");

  // the rules for agents narrow an agent's job: a path hidden from agents is hidden from it, not
  // from its user's own job
  await h.api("runtime", RT, "setRules", [
    { path: "resource://w/drafts", mode: "hidden", agent: true },
  ]);
  const its = await work(agent, { title: "Its", who: "w/drafts" });
  expect((await ended(its)).output).toMatchObject({ agent: "assistant", access: "hidden" });
  const hers = await work(alice, { title: "Hers", who: "w/drafts" });
  expect((await ended(hers)).output).toMatchObject({ principal: "alice", access: "admin" });
}, 90_000);

// statewalker-platform#450: a read that finds the job ended has what its run reported before it
// ended. The engine's status is asked first, then the instance's record: a run reports its end
// before it returns, so an engine that says complete means the record holds the last log line
// and the output. Read as fast as possible while quick steps run, every read that says complete
// has all of them.
test("a read that finds a job complete has its whole log and its output", async () => {
  const { alice, get, work } = await jobsApp();
  for (let round = 0; round < 3; round++) {
    const job = await work(alice, { title: "Quick", steps: 6 });
    for (const end = Date.now() + 20_000; Date.now() < end; ) {
      const read = await get(alice, job);
      if (read.status !== "complete") continue;
      expect(read.log.map((l) => l.text)).toEqual(
        Array.from({ length: 6 }, (_, i) => `step ${i + 1} of 6`),
      );
      expect(read.output).toBeDefined();
      break;
    }
  }
}, 60_000);
