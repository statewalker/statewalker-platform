// A project's files lent to a builder fragment's instance: reached by their token alone, while
// they are lent, and however many are read at once.

import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { expect, test } from "vitest";
import { answerLent, lend, lentFiles, readText, writeBytes } from "../src/builder.js";

test("many files read at once, written back", async () => {
  const files = new MemFilesApi();
  const names = Array.from({ length: 600 }, (_, i) => `src/m${i}.ts`);
  for (const name of names) await writeBytes(files, name, name);
  const read = await lend(files, async (token) => {
    const there = lentFiles(answerLent, token);
    await writeBytes(there, "out.txt", "written");
    return Promise.all(names.map((name) => readText(there, name)));
  });
  expect(read).toEqual(names);
  expect(await readText(files, "out.txt")).toBe("written");
});

test("a file left half read gives its place to the next", async () => {
  const files = new MemFilesApi();
  await files.write("/big", [new Uint8Array(1_000_000)]);
  await lend(files, async (token) => {
    const there = lentFiles(answerLent, token);
    for (let i = 0; i < 100; i++) for await (const _ of there.read("/big")) break;
    expect((await readText(there, "/big"))?.length).toBe(1_000_000);
  });
});

test("a large file that is left as it is, or refused, holds nothing up", async () => {
  const files = new MemFilesApi();
  const write = files.write.bind(files);
  files.write = async (path, content) => {
    if (path === "/refused") throw new Error("no");
    if (path !== "/kept") await write(path, content);
  };
  const large = new Uint8Array(6_000_000);
  await lend(files, async (token) => {
    const there = lentFiles(answerLent, token);
    await writeBytes(there, "kept", large);
    await expect(writeBytes(there, "refused", large)).rejects.toThrow("no");
    await writeBytes(there, "written", large);
  });
  expect(await files.exists("/kept")).toBe(false);
  expect((await readText(files, "written"))?.length).toBe(large.length);
});

test("nothing is reached with another token, or once the call is over", async () => {
  const files = new MemFilesApi();
  await writeBytes(files, "a.txt", "a");
  const token = await lend(files, async (token) => {
    await expect(lentFiles(answerLent, "other").exists("/a.txt")).rejects.toThrow(
      "Nothing is lent",
    );
    expect(await lentFiles(answerLent, token).exists("/a.txt")).toBe(true);
    return token;
  });
  await expect(lentFiles(answerLent, token).exists("/a.txt")).rejects.toThrow("Nothing is lent");
  await expect(answerLent("other", [token, "exists", ["/a.txt"]])).rejects.toThrow();
});
