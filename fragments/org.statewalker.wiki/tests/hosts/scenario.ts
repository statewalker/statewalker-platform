// The wikis' index on a host (statewalker/statewalker-root#883): what every host must do. A change
// to a wiki's pages is indexed with no search asking (the wiki's count, which brings nothing up to
// date, then a search), and again after a sleep (a restart where the host is a process of its
// own). Where the edge is reached directly (every host but the browser), a viewer's search leaves
// out what a rule hides from them. Run by run.ts on each host, and in process by
// tests/hosts.test.ts.

import assert from "node:assert/strict";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { ListWikis, SearchWiki } from "@statewalker/fragment.wiki/api";
import { WriteFile } from "@statewalker/system.files/api";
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
  const documents = async (wiki: string) =>
    ((await run(ListWikis)).wikis as Json[]).find((w) => w.id === wiki)?.documents ?? 0;
  /** Waits until the index holds `count` documents of `wiki`. */
  const holds = async (wiki: string, count: number, ms = 90_000) => {
    const end = Date.now() + ms;
    for (;;) {
      const found = await documents(wiki);
      if (found === count) return;
      if (Date.now() > end) throw new Error(`${wiki}: ${found} documents indexed, not ${count}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  };

  log("\n1. A change to a wiki's pages is indexed with no search");
  await api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: wikiTestApp.id,
    mounts: ["notes"],
  });
  await run(WriteFile, {
    uri: "resource://notes/guide/setup.md",
    text: "# Vector index\nThe vector index persists embeddings to disk.\n",
  });
  await holds("notes/guide", 1);

  log("\n2. A search finds it");
  const { results } = await run(SearchWiki, { query: "embeddings" });
  assert.equal(results[0]?.path, "setup.md");
  log("   notes/guide: 1 document, and a search finds it");

  log("\n3. After a sleep, a change is indexed again");
  await restart();
  await run(WriteFile, { uri: "resource://notes/guide/faq.md", text: "# Sky\nRayleigh.\n" });
  await holds("notes/guide", 2);
  log("   notes/guide: 2 documents");

  if (!edge) {
    log("\n4. (no edge on this host: the per-caller step is skipped)");
    return;
  }
  log("\n4. Search stays filtered per caller");
  await api("runtime", RT, "share", "bob", "viewer");
  await api("runtime", RT, "setRules", [
    { path: "resource://notes/secret", mode: "hidden", role: "viewer" },
  ]);
  await run(WriteFile, { uri: "resource://notes/secret/plan.md", text: "# Plan\nRayleigh.\n" });
  await holds("notes/secret", 1);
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
  log("   alice finds notes/secret, bob (a viewer it is hidden from) does not");
}
