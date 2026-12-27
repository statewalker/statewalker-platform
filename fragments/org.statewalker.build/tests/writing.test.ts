// What a build is writing, kept before it is written (src/writing.ts).

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { writeBytes } from "../src/builder.js";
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
  await expect.poll(() => next().left(outputs)).toEqual(["b"]);
  await writeBytes(outputs, "c", "C");
  expect(await next().left(outputs)).toEqual(["b", "c"]);
  // the record of the others leaves the one in flight named
  await writing.saved(async () => {});
  expect(await next().left(outputs)).toEqual(["c"]);
  end();
  await hung;

  // the output folder moved: what is in the new one is not the build's
  await writeBytes(outputs, "c", "someone's");
  expect(await next("docs").left(outputs)).toEqual([]);
  expect(await next().left(outputs)).toEqual([]);
});
