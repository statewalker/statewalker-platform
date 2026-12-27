// What a build is writing, kept before it is written (src/writing.ts).

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { readText, writeBytes } from "../src/builder.js";
import { Writing } from "../src/writing.js";

const FILE = "/writing.json";

test("only what is being written, and is there, is the build's own after a stop", async () => {
  const storage = new MemFilesApi();
  const outputs = new MemFilesApi();
  const next = (output = "build") => new Writing(storage, FILE, output);
  const writing = next();
  await writing.during("a", () => writeBytes(outputs, "a", "A"));
  await writing.saved(async () => {});
  // recorded by the build itself: named here no more, even once another file is in its place
  expect(await storage.exists(FILE)).toBe(false);

  await writing.during("b", () => writeBytes(outputs, "b", "B"));
  let end = () => {};
  const hung = writing.during("c", () => new Promise<void>((r) => (end = r)));
  await expect.poll(() => readText(storage, FILE)).toContain('"c"');
  await writeBytes(outputs, "c", "C");
  expect(await next().left(outputs)).toEqual(["b", "c"]);
  // the record of the others leaves the one in flight named
  await writing.saved(async () => {});
  expect(await next().left(outputs)).toEqual(["c"]);
  end();
  await hung;

  // stopped before anything was written: what someone puts there later is theirs
  const outside = new MemFilesApi();
  expect(await next().left(outside)).toEqual([]);
  await writeBytes(outside, "c", "someone's");
  expect(await next().left(outside)).toEqual([]);

  // the output folder moved: what is in the new one is not the build's
  await next().during("d", () => writeBytes(outputs, "d", "D"));
  expect(await next("docs").left(outputs)).toEqual([]);
  expect(await next().left(outputs)).toEqual([]);
});
