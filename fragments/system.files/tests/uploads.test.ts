// Files that come from the person's computer (statewalker-platform#580): in their folders, under
// their own names, asked about once when the folder has some of them, never written over unasked.

import { type Ctx, fillParams } from "@statewalker/core.sdk";
import { expect, test } from "vitest";
import {
  CopyTo,
  Download,
  ListFiles,
  PlaceFiles,
  ReadFile,
  Upload,
  WriteFile,
} from "../src/api.js";
import { fitting } from "../src/uploads.js";
import { testRuntime } from "./app.js";

const N = "resource://notes";
const file = (name: string, text = name) => ({ name, base64: btoa(text) });

async function setup() {
  const { run, api } = await testRuntime({ mounts: ["notes", "other"] });
  const names = async (uri: string) =>
    (await run(ListFiles, { uri })).entries.map((e) => e.name).sort();
  const text = async (uri: string) => (await run(ReadFile, { uri })).text;
  return { run, names, text, api };
}

test("files come in with the folders they stand in, the empty ones too", async () => {
  const { run, names, text } = await setup();
  const { uris } = await run(Upload, {
    uri: N,
    files: [file("a.txt"), file("photos/2026/b.jpg")],
    folders: ["photos", "photos/none"],
  });
  expect(uris).toEqual([`${N}/a.txt`, `${N}/photos/2026/b.jpg`]);
  expect(await names(`${N}/photos`)).toEqual(["2026", "none"]);
  expect(await text(`${N}/photos/2026/b.jpg`)).toBe("photos/2026/b.jpg");
  for (const name of ["../up.txt", "a//b.txt", "/abs.txt", "x/../../y"])
    await expect(run(Upload, { uri: N, files: [file(name)] })).rejects.toMatchObject({
      code: "not-a-name",
    });
});

test("a name an address reads otherwise is kept whole, uploaded and copied", async () => {
  const { run, names } = await setup();
  const odd = ["a #1.txt", "a #2.txt", "b 100%.txt", "c?.txt"];
  await run(Upload, { uri: N, files: odd.map((name) => file(name)) });
  expect(await names(N)).toEqual(odd);
  const from = odd.map((name) => `${N}/${name.replace(/[%#?]/g, encodeURIComponent)}`);
  await run(CopyTo, { from, to: "resource://other" });
  expect(await names("resource://other")).toEqual(odd);
});

test("what the folder has already is replaced, kept beside or left out, never unasked", async () => {
  const { run, names, text } = await setup();
  await run(WriteFile, { uri: `${N}/a.txt`, text: "old" });
  await run(WriteFile, { uri: `${N}/photos/old.txt`, text: "old" });
  const files = [file("a.txt", "new"), file("b.txt", "new"), file("photos/new.txt", "new")];
  // no page to ask
  await expect(run(Upload, { uri: N, files })).rejects.toMatchObject({ code: "unavailable" });
  expect(await names(N)).toEqual(["a.txt", "photos"]);

  await run(Upload, { uri: N, files, onClash: "skip" });
  expect(await names(N)).toEqual(["a.txt", "b.txt", "photos"]);
  expect(await text(`${N}/a.txt`)).toBe("old");

  expect(
    await run(PlaceFiles, { uri: N, files: ["a.txt", "c.txt", "photos/new.txt"], onClash: "keep" }),
  ).toEqual({
    folder: N,
    names: { "a.txt": "a copy.txt", "c.txt": "c.txt", photos: "photos copy" },
  });

  // each its own name, also where a free one is another's
  await run(WriteFile, { uri: `${N}/c.txt`, text: "old" });
  expect(
    await run(PlaceFiles, { uri: N, files: ["c.txt", "c copy.txt"], onClash: "keep" }),
  ).toMatchObject({ names: { "c.txt": "c copy 2.txt", "c copy.txt": "c copy.txt" } });

  // a folder replaced keeps what it has
  await run(Upload, { uri: N, files, onClash: "replace" });
  expect(await text(`${N}/a.txt`)).toBe("new");
  expect(await names(`${N}/photos`)).toEqual(["new.txt", "old.txt"]);
  // a file does not take a folder's place
  await run(Upload, { uri: N, files: [file("photos", "a file")], onClash: "replace" });
  expect(await names(`${N}/photos`)).toEqual(["new.txt", "old.txt"]);
  expect(await names(N)).toContain("photos copy");
  expect((await run(Download, { uri: `${N}/photos copy` })).base64).toBe(btoa("a file"));
});

test("a file named with its size waits for its bytes; one that is too large is told, the others come", async () => {
  const { run, text, names } = await setup();
  const MB = 1024 * 1024;
  const answer = await run(Upload, {
    uri: N,
    files: [
      { name: "film.mov", size: 600 * MB },
      { name: "trip/b.bin", size: 9 * MB },
      file("a.txt"),
    ],
  });
  expect(answer).toEqual({
    uris: [`${N}/a.txt`],
    waiting: [{ name: "trip/b.bin", uri: `${N}/trip/b.bin` }],
  });
  expect(await text(`${N}/a.txt`)).toBe("a.txt");
  // nothing is made for a file that has not come yet
  expect(await names(N)).toEqual(["a.txt"]);
  const told: string[] = [];
  const ctx = {
    t: async (_: string, english: string, params?: object) => fillParams(english, params),
  } as Pick<Ctx, "t">;
  const film = { name: "film.mov", size: 600 * MB };
  expect(await fitting(ctx, [film], (message) => told.push(message))).toEqual([]);
  expect(told).toEqual([
    'The file "film.mov" was not uploaded: it is 600 MB, and one file can have 100 MB at most.',
  ]);
});

test("a large file is downloaded by its address, one that is too large not at all", async () => {
  const { run, api } = await setup();
  const write = (name: string, mb: number) =>
    api("writeContent", `${N}/${name}`, new Uint8Array(mb * 1024 * 1024));
  await write("b.bin", 9);
  expect(await run(Download, { uri: `${N}/b.bin` })).toEqual({ name: "b.bin", uri: `${N}/b.bin` });
  await write("c.bin", 101);
  await expect(run(Download, { uri: `${N}/c.bin` })).rejects.toMatchObject({
    code: "too-large",
    data: { name: "c.bin", size: 101, max: 100 },
  });
  // it writes 110 MB, which takes a busy machine more than the usual five seconds
}, 30_000);
