// The wiki's background re-index on a host (statewalker-platform#323, statewalker/statewalker-root#883):
// what every host must do. A change to a wiki's pages starts a re-index job of the runtime's own
// (the wiki's Workflow, through ctx.jobs); when it ends, the search index holds the change (the
// wiki's count, which no search updated, and a search). After a sleep (a restart where the host
// is a process of its own), a change starts a job again. Where the edge is reached directly (every
// host but the browser), a viewer's search leaves out what a rule hides from them, and the job is
// not theirs to see. Run by run.ts on each host, and in process by tests/hosts.test.ts.

import assert from "node:assert/strict";
import type { HostRun } from "@statewalker/devkit.app-shell.node/hosts";
import { ID, ListWikis, REINDEX_FLOW, SearchWiki } from "@statewalker/fragment.wiki/api";
import { WriteFile } from "@statewalker/system.files/api";
import { type JobInfo, ListJobs } from "@statewalker/system.jobs/api";
import { wikiTestApp } from "../app-catalog.ts";

export const RT = "alice/wiki";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

export async function wikiScenario(
  { api, restart, edge }: Pick<HostRun, "api" | "restart"> & Partial<Pick<HostRun, "edge">>,
  log: (line: string) => void = console.log,
) {
  const run = (command: { id: string }, args: object = {}): Promise<Json> =>
    api("runtime", RT, "run", command.id, args);
  const jobs = async () =>
    ((await run(ListJobs)).jobs as JobInfo[]).filter(
      (j) => j.fragment === ID && j.workflow === REINDEX_FLOW,
    );
  const documents = async (wiki: string) =>
    ((await run(ListWikis)).wikis as Json[]).find((w) => w.id === wiki)?.documents ?? 0;
  /** Waits until there are `count` re-index jobs and none runs; they, newest first. */
  const settled = async (count: number, ms = 90_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const found = await jobs();
      if (found.length >= count && found.every((j) => j.ended)) return found;
      if (Date.now() > end)
        throw new Error(`No ${count} ended re-index jobs: ${JSON.stringify(found)}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  log("\n1. A change to a wiki's pages starts a re-index job of the runtime's own");
  await api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: wikiTestApp.id,
    mounts: ["notes"],
  });
  assert.deepEqual(await jobs(), []);
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  const [first] = await settled(1);
  assert.equal(first?.status, "complete");
  assert.equal(first?.starter, "");
  assert.equal(first?.title, "Index notes/guide");
  log(`   job "${first?.title}": ${first?.status}, started by the runtime`);

  log("\n2. When it ends, the search index holds the change");
  assert.equal(await documents("notes/guide"), 1);
  const { results } = await run(SearchWiki, { query: "embeddings" });
  assert.equal(results[0]?.path, "setup.md");
  log("   notes/guide: 1 document, and a search finds it");

  log("\n3. After a sleep, a change starts a job again");
  await restart();
  await run(WriteFile, { uri: "resource://notes/guide/faq.md", text: "# Sky\nRayleigh.\n" });
  const after = await settled(2);
  assert.ok(after.every((j) => j.status === "complete"));
  assert.equal(await documents("notes/guide"), 2);
  log("   a second job: notes/guide holds 2 documents");

  if (!edge) {
    log("\n4. (no edge on this host: the per-caller step is skipped)");
    return;
  }
  log("\n4. Search stays filtered per caller; the job is not a viewer's to see");
  await api("runtime", RT, "share", "bob", "viewer");
  await api("runtime", RT, "setRules", [
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
  ]);
  await run(WriteFile, { uri: "resource://notes/secret/plan.md", text: "# Plan\nRayleigh.\n" });
  await settled(3);
  const bob = await edge.login("bob");
  const asBob = async (command: { id: string }, args: object = {}) => {
    const res = await edge.fetch(
      new Request("http://local/api/runtime/run", {
        method: "POST",
        headers: { authorization: `Bearer ${bob}` },
        body: JSON.stringify({ name: RT, args: [command.id, args] }),
      }),
    );
    const body = (await res.json()) as {
      value?: Json;
      error?: { code: string; message: string; data?: unknown };
    };
    if (res.status !== 200) throw new Error(`${command.id}: ${res.status} ${body.error?.message}`);
    return body.value;
  };
  const wikis = (r: Json) => (r.results as Json[]).map((h) => h.wiki).sort();
  assert.deepEqual(wikis(await run(SearchWiki, { query: "rayleigh" })), [
    "notes/guide",
    "notes/secret",
  ]);
  assert.deepEqual(wikis(await asBob(SearchWiki, { query: "rayleigh" })), ["notes/guide"]);
  assert.deepEqual(
    ((await asBob(ListJobs)).jobs as JobInfo[]).filter((j) => j.fragment === ID),
    [],
  );
  log("   alice finds notes/secret, bob (a viewer it is hidden from) does not; bob sees no job");
}
