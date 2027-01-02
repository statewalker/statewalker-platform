// A few files of the set on every host: their texts extracted and recognized, the three indexes
// made, then files added, changed, renamed and removed with nobody asking for their indexes; last, the index removed, created and changed by its commands. What a
// host answers is compared with subset.json, so that it is the same on all of them:
//
//   node tests/set/run.ts <host> --subset           checks
//   node tests/set/run.ts <host> --subset --write   writes subset.json anew

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { HostRun } from "@statewalker/devkit.app.node/hosts";
import { ID as OCR, RECOGNIZE } from "@statewalker/fragment.ocr/api";
import {
  CreateIndex,
  FindSimilar,
  MEANING,
  PARTS,
  RemoveIndex,
  ID as SEARCH,
  Search,
  SearchPattern,
  Status,
  UpdateIndex,
} from "@statewalker/fragment.search/api";
import { Delete, ReadDocument, Rename, WriteFile } from "@statewalker/system.files/api";
import { addressOf, driven, type Json, PROJECT } from "./app-run.ts";

const EXPECTED = new URL("./subset.json", import.meta.url);

/** Typed, scanned, both, locked, empty; a name with a space; a scan whose text is known. */
const FILES = [
  "files/pypdf/00/example.pdf",
  "files/pypdf/00/hello-world.pdf",
  "files/pypdf/00/outline-without-title.pdf",
  "files/pypdf/00/crazyones.pdf",
  "files/pypdf/00/encrypted-file.pdf",
  "files/pypdf/00/inkscape-abc.pdf",
  "files/pypdf/00/test Orient.pdf",
  "files/tabula/00/data.pdf",
  "files/pikepdf/00/blank.pdf",
  "files/pikepdf/00/c03-29.pdf",
  "files/pikepdf/00/congress.pdf",
  "files/pikepdf/00/ccitt.pdf",
  "files/pikepdf/00/francais.pdf",
  "scans/00/pypdf-example.pdf",
];
/** What they are searched for. */
const QUERIES = {
  text: [
    "MIDI sequencer tempo",
    "consular regulations Japan",
    "Watson clothes",
    "whisky juge blond",
  ],
  parts: ["equence", "onsula"],
  similarity: [
    "a letter of the President to the Senate about courts of law in another country",
    "software to record and play music",
  ],
};

export async function subset(run: HostRun, folder: string, write: boolean) {
  const { command, create, install, turn, heed, states, settled, pause, busy } = driven(run);
  const bytes = (path: string) => readFileSync(join(folder, path)).toString("base64");
  const store = (path: string, from = path) =>
    command(WriteFile, { uri: addressOf(path), base64: bytes(from) });
  const search = async (query: string, args: object = {}): Promise<Json[]> =>
    (await command(Search, { query, limit: 5, ...args })).results;
  const answers: Record<string, unknown> = {};
  const from = Date.now();
  const say = (line: string) =>
    console.log(`${((Date.now() - from) / 1000).toFixed(1).padStart(6)} s  ${line}`);

  await create();
  await turn(`${OCR}/${RECOGNIZE}`, true);
  await turn(`${SEARCH}/${MEANING}`, true);
  await turn(`${SEARCH}/${PARTS}`, true);
  await install(SEARCH);
  for (const path of FILES) await store(path);
  say(`${FILES.length} files stored`);

  await heed();
  await settled();
  const read = await states();
  answers.states = Object.fromEntries([...read].sort());
  const texts: Record<string, string> = {};
  for (const [path, state] of [...read].sort()) {
    if (state !== "read") continue;
    const { markdown } = await command(ReadDocument, { uri: addressOf(path) });
    texts[path] =
      `${markdown.length} ${createHash("sha256").update(markdown).digest("hex").slice(0, 16)}`;
  }
  answers.texts = texts;
  const { documents, blocks, meaning } = (await command(Status, { under: PROJECT })).indexes[0];
  answers.index = { documents, blocks, meaning };
  say(`read: ${JSON.stringify(answers.index)}`);

  const found: Record<string, unknown> = {};
  for (const [kind, queries] of Object.entries(QUERIES))
    for (const query of queries)
      found[`${kind}: ${query}`] = (await search(query)).map(
        (hit) => `${hit.path}#${hit.key} ${hit.by.join("+")}`,
      );
  answers.found = found;
  const lines = (await command(SearchPattern, { pattern: "onsular\\b", under: PROJECT })).lines;
  const alike = { uri: addressOf("files/pypdf/00/example.pdf"), under: PROJECT, limit: 1 };
  answers.asked = {
    "by meaning alone": (await search("consular regulations Japan", { by: ["meaning"] }))
      .slice(0, 1)
      .map((hit) => `${hit.path} ${hit.by.join("+")}`),
    pattern: [...new Set(lines.map((line: Json) => line.path))],
    // its scanned copy
    similar: (await command(FindSimilar, alike)).results.map((hit: Json) => hit.path),
  };
  say("searched");

  // ---- the files change: from here nobody searches, or asks for an index, until it is done ----

  await command(Delete, { uri: addressOf("files/pypdf/00/crazyones.pdf"), confirm: false });
  await store("files/pypdf/00/hello-world.pdf", "files/pypdf/00/toy.pdf");
  await store("files/tabula/00/campaign_donors.pdf");
  await store("files/pikepdf/00/jbig2.pdf");
  await command(Rename, {
    uri: addressOf("files/tabula/00/data.pdf"),
    name: "renamed.pdf",
  });
  /** Until the indexes hold `count` files, as they stand: nothing is brought up to date for the
   * answer. */
  const follow = async (count: number) => {
    const end = Date.now() + 120_000;
    for (;;) {
      const now = (await command(Status, { under: PROJECT })).indexes[0];
      if (now.documents === count && now.meaning === count && !(await busy())) return;
      assert.ok(Date.now() < end, `the indexes do not follow: ${JSON.stringify(now)}`);
      await pause(500);
    }
  };
  // one is gone, and two came
  await follow(documents + 1);
  say("the indexes followed five changes by themselves");
  const paths = async (query: string) => [...new Set((await search(query)).map((h) => h.path))];
  answers.followed = {
    states: Object.fromEntries([...(await states())].sort()),
    added: await paths("Apellido Nombre Matricula"),
    "added, scanned": (await paths("consular regulations Japan")).sort(),
    changed: await paths("Something cited"),
    renamed: await paths("Toyota Corolla Fiat"),
    removed: (await paths("crazy ones misfits rebels")).filter((p) => p.includes("crazyones")),
  };

  await run.restart();
  await store("files/pypdf/00/crazyones.pdf");
  await store("files/pypdf/00/commented.pdf");
  await command(Delete, { uri: addressOf("files/tabula/00/renamed.pdf"), confirm: false });
  await follow(documents + 2);
  answers["after a restart"] = {
    added: await paths("crazy ones misfits rebels"),
    removed: (await paths("Toyota Corolla Fiat")).filter((p) => p.includes("renamed")),
  };
  say("and after a restart of the host");

  // ---- the project's index as the commands choose it ----

  await command(WriteFile, {
    uri: addressOf(".project/manifest.json"),
    text: JSON.stringify({ name: "set" }),
  });
  await command(RemoveIndex, { project: "set", confirm: false });
  const removed = await paths("Watson clothes");
  await command(CreateIndex, { project: "set", kinds: ["words"], extensions: ["pdf"] });
  await settled();
  const words = await search("consular regulations Japan");
  const exclude = ["files/pikepdf/00/jbig2.pdf"];
  await command(UpdateIndex, { project: "set", kinds: ["words", "parts"], exclude });
  await settled();
  answers.chosen = {
    removed,
    created: words.map((hit) => `${hit.path} ${hit.by.join("+")}`),
    "by parts, without one": await paths("onsula"),
  };
  say("its index removed, created and changed");

  const made = `${JSON.stringify(answers, null, 2)}\n`;
  if (write || !existsSync(EXPECTED)) writeFileSync(EXPECTED, made);
  else assert.deepEqual(answers, JSON.parse(readFileSync(EXPECTED, "utf8")));
  say("the same answers as on the other hosts");
}
