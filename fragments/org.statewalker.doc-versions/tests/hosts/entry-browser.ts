// The versions' code in a browser page (tests/browser.test.ts bundles it): a .docx made in the
// page (fflate), taken apart by the fragment's format, two versions saved in a repository over an
// in-memory FilesApi as the fragment's instance keeps them (src/store.ts), compared part by part,
// one part's diff (WebCrypto's SHA-1 for its blob ids), and the first version reconstructed.
// Answers the results and every file of the repository, which the test hands to the git CLI.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { strToU8, unzipSync, zipSync } from "fflate";
import { partDiff } from "../../src/diff.js";
import { OOXML } from "../../src/formats.js";
import { compareParts } from "../../src/parts.js";
import {
  gitDirOf,
  openStore,
  partsOfVersion,
  readVersion,
  saveVersion,
  storeParts,
} from "../../src/store.js";

const URI = "resource://p/report.docx";
const who = { name: "page", email: "page@example.com" };

const docx = (text: string, media = false) =>
  zipSync({
    "[Content_Types].xml": strToU8("<Types/>"),
    "word/document.xml": strToU8(`<w:document><w:p><w:t>${text}</w:t></w:p></w:document>`),
    ...(media ? { "word/media/image1.png": new Uint8Array([0x89, 0x50, 0x4e, 0x47]) } : {}),
  });

const base64 = (b: Uint8Array) => {
  let s = "";
  for (const x of b) s += String.fromCharCode(x);
  return btoa(s);
};

async function run() {
  const storage = new MemFilesApi();
  const store = await openStore(storage, URI, true);
  if (!store) throw new Error("no store");
  const save = async (bytes: Uint8Array, message: string, options: { now: number }) =>
    saveVersion(
      store,
      await storeParts(store, await OOXML.decompose(bytes)),
      message,
      who,
      options,
    );
  const first = await save(docx("Hello"), "first", {
    now: 1000,
  });
  const again = await save(docx("Hello"), "same", {
    now: 2000,
  });
  const second = await save(docx("Hello again", true), "second", { now: 3000 });
  const a = await partsOfVersion(store, first.id);
  const b = await partsOfVersion(store, second.id);
  const changes = compareParts(a, b);
  const parts1 = await readVersion(store, first.id);
  const parts2 = await readVersion(store, second.id);
  const diff = await partDiff(
    store.history.blobs,
    "word/document.xml",
    parts1["word/document.xml"],
    parts2["word/document.xml"],
  );
  const rebuilt = unzipSync(await OOXML.reconstruct(parts1));
  const rebuiltSame =
    JSON.stringify(Object.keys(rebuilt).sort()) === JSON.stringify(Object.keys(parts1).sort()) &&
    Object.entries(parts1).every(
      ([p, bytes]) => base64(rebuilt[p] ?? new Uint8Array()) === base64(bytes),
    );
  await store.close();

  const repo: Record<string, string> = {};
  const root = gitDirOf(URI);
  for await (const e of storage.list(root, { recursive: true }))
    if (e.kind === "file") {
      const chunks: Uint8Array[] = [];
      for await (const c of storage.read(e.path)) chunks.push(c);
      const all = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
      let at = 0;
      for (const c of chunks) {
        all.set(c, at);
        at += c.length;
      }
      repo[e.path.slice(root.length + 1)] = base64(all);
    }
  return {
    ids: [second.id, first.id],
    again,
    changes,
    diff,
    rebuiltSame,
    repo,
  };
}

(globalThis as { versionsResult?: Promise<unknown> }).versionsResult = run().catch((e) => ({
  error: String(e?.stack ?? e),
}));
