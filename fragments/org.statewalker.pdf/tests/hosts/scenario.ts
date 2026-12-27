// Scanned documents on a host: a picture, and a PDF whose second page is a scan, are found by the
// text recognized in them, with nobody asking for it; one that waits when the host restarts is read
// after it. One larger than a call between a host's parts can carry is read by ranges.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { type FramePort, servePageFiles } from "@statewalker/core.host/page";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { Search } from "@statewalker/fragment.search/api";
import { Mount, ReadDocument, Unmount, WriteFile } from "@statewalker/system.files/api";
import { ListJobs } from "@statewalker/system.jobs/api";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { scansApp } from "./app-catalog.ts";

const RT = "alice/scans";
const file = (path: string) => readFileSync(new URL(path, import.meta.url)).toString("base64");
const PICTURES = "../../../org.statewalker.ocr/tests/fixtures";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

export async function scansScenario(
  { api, connect, restart }: Pick<HostRun, "api" | "connect" | "restart">,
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
  const document = JSON.stringify(await run(ReadDocument, { uri: "resource://notes/minutes.pdf" }));
  assert.match(document, /This cover page was typed/);
  assert.match(document, /The keeper reported that the lamp/);
  assert.match(document, /page-2/);

  log("\n3. A PDF of 60 MB, in a folder that a page holds, is read by ranges");
  const small = readFileSync(new URL("./fixtures/minutes.pdf", import.meta.url));
  // 60 MB of nothing, and once more where the table of the PDF's objects stands
  const end = small.subarray(small.lastIndexOf("startxref"));
  const large = Buffer.concat([small, Buffer.alloc(60 * 1024 * 1024, "\n"), end]);
  let given = 0;
  const held = new MemFilesApi();
  await held.write("/large.pdf", [large]);
  const read = held.read.bind(held);
  held.read = async function* (...args: Parameters<typeof read>) {
    for await (const part of read(...args)) {
      given += part.length;
      yield part;
    }
  };
  servePageFiles((await connect(RT, "storage")) as FramePort, async () => held);
  await run(Mount, { name: "held", backend: "page-opfs", root: "held" });
  const from = Date.now();
  for (;;) {
    const text = JSON.stringify(await run(ReadDocument, { uri: "resource://held/large.pdf" }));
    if (/The keeper reported that the lamp/.test(text)) break;
    assert.match(text, /This cover page was typed/);
    assert.ok(Date.now() - from < 60_000, "its scanned page is not read");
    await new Promise((r) => setTimeout(r, 500));
  }
  assert.ok(given < large.length, `${given} bytes of it were read`);
  log(`   read, after ${(given / 1024 / 1024).toFixed(1)} MB of it`);
  // its job is done with the folder before it goes
  while ((await run(ListJobs)).jobs.some((job: Json) => job.ended === undefined)) {
    assert.ok(Date.now() - from < 60_000, "its job does not end");
    await new Promise((r) => setTimeout(r, 200));
  }
  await run(Unmount, { name: "held", confirm: false });

  log("\n4. A picture that waits when the host restarts is read after it");
  await run(WriteFile, { uri: "resource://notes/photo.jpg", base64: file(`${PICTURES}/scan.jpg`) });
  await run(Search, { query: "harbour" });
  await restart();
  await finds("harbour", ["board.png", "minutes.pdf", "photo.jpg"]);
  log("   found");
}
