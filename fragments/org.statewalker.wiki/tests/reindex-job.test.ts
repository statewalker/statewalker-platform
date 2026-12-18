// The wiki re-indexes in the background as a job (statewalker-platform#323,
// statewalker/statewalker-root#883): a change to a wiki's pages starts a job of the runtime's own
// (its Workflow "reindex"), which the Jobs views list for admins; when it ends, the search index
// holds the change. On the wiki's test application (tests/app.ts), driven through its commands as
// every caller runs them, through the edge.

import type { JobDetail, JobInfo } from "@statewalker/core.kernel";
import { Delete, WriteFile } from "@statewalker/system.files/api";
import { CancelJob, GetJob, ListJobs } from "@statewalker/system.jobs/api";
import { expect, test } from "vitest";
import { ID, ListWikis, REINDEX_FLOW, SearchWiki } from "../src/api.js";
import { type Json, type Ok, start } from "./app.js";

const reindexJobs = (jobs: JobInfo[]) =>
  jobs.filter((j) => j.fragment === ID && j.workflow === REINDEX_FLOW);

/** Waits until `check` holds (polled), or fails after `ms`. */
async function until<T>(check: () => Promise<T | undefined | false>, ms = 20_000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const value = await check();
    if (value) return value;
    if (Date.now() > end) throw new Error("Timed out");
    await new Promise((r) => setTimeout(r, 50));
  }
}

/** The re-index jobs, once none of them runs any more (and at least `count` of them). */
const settled = (ok: Ok, count = 1) =>
  until(async () => {
    const jobs = reindexJobs((await ok(ListJobs)).jobs);
    return jobs.length >= count && jobs.every((j) => j.ended) && jobs;
  });

const docs = async (ok: Ok, wiki: string) =>
  ((await ok(ListWikis)).wikis as Json[]).find((w) => w.id === wiki)?.documents ?? 0;

test("a change to a wiki's pages starts a re-index job; the index holds it when the job ends", async () => {
  const { ok } = await start().then((s) => ({ ok: s.as(s.alice) }));
  await ok(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Setup\nThe vector index.",
  });
  const [job] = (await settled(ok)) as JobInfo[];
  // the runtime's own work: no member started it, and its title names the wiki
  expect(job).toMatchObject({ status: "complete", starter: "", title: "Index notes/guide" });
  const detail = (await ok(GetJob, { job: job?.id })) as JobDetail;
  expect(detail.progress).toEqual({ done: 1, total: 1 });
  expect(detail.log.map((l) => l.text)).toEqual(["notes/guide: 1 added, 0 updated, 0 removed"]);
  expect(detail.output).toEqual({
    wikis: [{ id: "notes/guide", documents: 1, added: 1, updated: 0, removed: 0 }],
  });
  // the search index holds it: its count (no search ran, so nothing indexed it on use) and a search
  expect(await docs(ok, "notes/guide")).toBe(1);
  expect((await ok(SearchWiki, { query: "vector" })).results[0]).toMatchObject({
    wiki: "notes/guide",
    path: "setup.md",
  });
}, 60_000);

test("an edit and a deletion are indexed by the next job; the counts follow", async () => {
  const { ok } = await start().then((s) => ({ ok: s.as(s.alice) }));
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nApples." });
  await ok(WriteFile, { uri: "resource://notes/guide/b.md", text: "# B\nBananas." });
  await until(async () => (await docs(ok, "notes/guide")) === 2 && (await settled(ok)));
  const before = reindexJobs((await ok(ListJobs)).jobs).length;
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nApricots." });
  await ok(Delete, { uri: "resource://notes/guide/b.md", confirm: false });
  await until(async () => (await docs(ok, "notes/guide")) === 1 && (await settled(ok, before + 1)));
  expect((await ok(SearchWiki, { query: "apricots" })).results).toHaveLength(1);
  expect((await ok(SearchWiki, { query: "bananas" })).results).toEqual([]);
}, 60_000);

test("changes while a job runs are indexed by one job after it; each wiki is one step", async () => {
  const { ok } = await start().then((s) => ({ ok: s.as(s.alice) }));
  await Promise.all([
    ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nOne." }),
    ok(WriteFile, { uri: "resource://notes/recipes/b.md", text: "# B\nTwo." }),
    ok(WriteFile, { uri: "resource://notes/guide/c.md", text: "# C\nThree." }),
  ]);
  await until(
    async () =>
      (await docs(ok, "notes/guide")) === 2 &&
      (await docs(ok, "notes/recipes")) === 1 &&
      (await settled(ok)),
  );
  const jobs = reindexJobs((await ok(ListJobs)).jobs);
  // never more jobs than changes, never two at once (each started once the one before ended)
  expect(jobs.length).toBeGreaterThanOrEqual(1);
  expect(jobs.length).toBeLessThanOrEqual(3);
  const sorted = [...jobs].sort((a, b) => a.created - b.created);
  for (let i = 1; i < sorted.length; i++)
    expect(sorted[i]?.created).toBeGreaterThanOrEqual(sorted[i - 1]?.ended ?? Infinity);
  expect(jobs.every((j) => j.status === "complete")).toBe(true);
}, 60_000);

test("a change outside the wikis starts no job: files at the top, dot folders", async () => {
  const { ok } = await start().then((s) => ({ ok: s.as(s.alice) }));
  await ok(WriteFile, { uri: "resource://notes/top.md", text: "# Top" });
  await ok(WriteFile, { uri: "resource://notes/.drafts/x.md", text: "# Draft" });
  await new Promise((r) => setTimeout(r, 500));
  expect(reindexJobs((await ok(ListJobs)).jobs)).toEqual([]);
}, 60_000);

test("search stays filtered per caller; the job is the runtime's, seen by admins only", async () => {
  const { alice, bob, agent, as, run, owner } = await start();
  const asAlice = as(alice);
  await owner("setRules", [
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
    { path: "resource://notes/private", mode: "hidden", agent: true },
  ]);
  await asAlice(WriteFile, { uri: "resource://notes/secret/plan.md", text: "# Plan\nVector." });
  await asAlice(WriteFile, { uri: "resource://notes/private/x.md", text: "# X\nVector." });
  await asAlice(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nVector." });
  await until(
    async () =>
      (await docs(asAlice, "notes/secret")) === 1 &&
      (await docs(asAlice, "notes/private")) === 1 &&
      (await docs(asAlice, "notes/guide")) === 1 &&
      (await settled(asAlice)),
  );
  const wikisOf = async (token: string) =>
    ((await as(token)(SearchWiki, { query: "vector" })).results as Json[])
      .map((r) => r.wiki)
      .sort();
  expect(await wikisOf(alice)).toEqual(["notes/guide", "notes/private", "notes/secret"]);
  expect(await wikisOf(bob)).toEqual(["notes/guide", "notes/private"]);
  expect(await wikisOf(agent)).toEqual(["notes/guide", "notes/secret"]);
  // the job and its log (which names wikis) are the runtime's: a viewer and an agent see none
  expect(reindexJobs((await as(bob)(ListJobs)).jobs)).toEqual([]);
  expect(reindexJobs((await as(agent)(ListJobs)).jobs)).toEqual([]);
  const [job] = reindexJobs((await asAlice(ListJobs)).jobs);
  const r = await run(bob, GetJob, { job: job?.id });
  expect(r.status).toBe(404);
}, 60_000);

test("after a sleep, a change starts a job again; an admin cancels one", async () => {
  const s = await start();
  const { h } = s;
  const ok = s.as(s.alice);
  await ok(WriteFile, { uri: "resource://notes/guide/a.md", text: "# A\nOne." });
  await settled(ok);
  await h.sleep();
  await ok(WriteFile, { uri: "resource://notes/guide/b.md", text: "# B\nTwo." });
  const jobs = await settled(ok, 2);
  expect(jobs.every((j) => j.status === "complete")).toBe(true);
  expect(await docs(ok, "notes/guide")).toBe(2);
  // an ended job stays as it ended when cancelled
  const [last] = jobs;
  expect(await ok(CancelJob, { job: last?.id })).toMatchObject({ status: "complete" });
}, 60_000);
