// Scanned documents on a host: a picture, and a PDF whose second page is a scan, are found by the
// text recognized in them, with nobody asking for it; one that waits when the host restarts is read
// after it.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { Search } from "@statewalker/fragment.search/api";
import { ReadDocument, WriteFile } from "@statewalker/system.files/api";
import { scansApp } from "./app-catalog.ts";

const RT = "alice/scans";
const file = (path: string) => readFileSync(new URL(path, import.meta.url)).toString("base64");
const PICTURES = "../../../org.statewalker.ocr/tests/fixtures";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

export async function scansScenario(
  { api, restart }: Pick<HostRun, "api" | "restart">,
  log: (line: string) => void = console.log,
) {
  const run = (command: { id: string }, args: object = {}): Promise<Json> =>
    api("runtime", RT, "run", command.id, args);
  /** Waits until a search for `query` finds exactly `paths`. */
  const finds = async (query: string, paths: string[], ms = 60_000) => {
    const from = Date.now();
    for (;;) {
      const { results } = await run(Search, { query });
      const found = [...new Set((results as Json[]).map((hit) => hit.path))].sort();
      if (JSON.stringify(found) === JSON.stringify(paths)) return Date.now() - from;
      if (Date.now() - from > ms) throw new Error(`"${query}" finds ${JSON.stringify(found)}`);
      await new Promise((r) => setTimeout(r, 300));
    }
  };

  log("\n1. A scanned page and a picture are found by their text");
  await api("runtime", RT, "create", {
    id: RT,
    owner: "alice",
    application: scansApp.id,
    mounts: ["notes"],
  });
  await run(WriteFile, {
    uri: "resource://notes/minutes.pdf",
    base64: file("./fixtures/minutes.pdf"),
  });
  await run(WriteFile, { uri: "resource://notes/board.png", base64: file(`${PICTURES}/scan.png`) });
  const ms = await finds("lighthouse", ["board.png", "minutes.pdf"]);
  log(`   both found, ${(ms / 1000).toFixed(1)} s after they were written`);

  log("\n2. The PDF reads as one document, its typed page and its scanned one");
  const read = JSON.stringify(await run(ReadDocument, { uri: "resource://notes/minutes.pdf" }));
  assert.match(read, /This cover page was typed/);
  assert.match(read, /The keeper reported that the lamp/);
  assert.match(read, /page-2/);

  log("\n3. A picture that waits when the host restarts is read after it");
  await run(WriteFile, { uri: "resource://notes/photo.jpg", base64: file(`${PICTURES}/scan.jpg`) });
  await run(Search, { query: "harbour" });
  await restart();
  await finds("harbour", ["board.png", "minutes.pdf", "photo.jpg"]);
  log("   found");
}
