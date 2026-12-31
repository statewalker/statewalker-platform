// Versions of a repository opened as folders, compared as any other folders are: two of them over
// the one they come from, and one with the working folder; no member sees more there than here.

import compare from "@statewalker/fragment.compare";
import {
  ID as COMPARE,
  type ComparedFile,
  CompareFolders,
  ShowFolders,
} from "@statewalker/fragment.compare/api";
import { FileActionsFor } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { OpenVersion } from "../src/api.js";
import { RT, start } from "./app.js";
import { folder, git, put } from "./cli.js";

type Compared = { files: ComparedFile[]; same: number };

const lines = (...changed: string[]) =>
  `${Array.from({ length: 12 }, (_, i) => changed.find((c) => c.startsWith(`${i} `)) ?? `${i}`).join("\n")}\n`;

/** `mine` and `theirs`, two branches of `v0`; the working folder is on `mine`, one file changed. */
function branches() {
  const dir = folder();
  git(dir, "init", "-q", "-b", "mine");
  for (const name of ["both.txt", "apart.txt", "same.txt", "left.txt", "gone.txt"])
    put(dir, name, lines());
  put(dir, "secret/key.txt", "old key\n");
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  git(dir, "tag", "v0");
  git(dir, "checkout", "-q", "-b", "theirs");
  put(dir, "both.txt", lines("5 theirs"));
  put(dir, "apart.txt", lines("10 theirs"));
  put(dir, "secret/key.txt", "their key\n");
  git(dir, "rm", "-q", "gone.txt");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "theirs");
  git(dir, "checkout", "-q", "mine");
  put(dir, "both.txt", lines("5 mine"));
  put(dir, "apart.txt", lines("1 mine"));
  put(dir, "left.txt", lines("3 mine"));
  put(dir, "docs/new #1.txt", "new\n");
  git(dir, "add", "-A");
  git(dir, "commit", "-q", "-m", "mine");
  put(dir, "left.txt", lines("3 now"));
  return dir;
}

test("versions opened as folders are compared: two over their base, and one with the folder", async () => {
  const dir = branches();
  const { h, alice, bob, ok } = await start(
    [{ name: "doc", files: { backend: "node", root: dir } }],
    [compare],
  );
  const open = async (version: string) =>
    (await ok<{ uri: string }>(alice, OpenVersion, { project: "doc", version })).uri;
  const [base, left, right] = [await open("v0"), await open("mine"), await open("theirs")];
  const said = async (who: string, args: object) =>
    Object.fromEntries(
      (await ok<Compared>(who, CompareFolders, args)).files.map((f) => [f.path, f.state]),
    );

  const three = await said(alice, { left, base, right });
  expect(three).toEqual({
    "both.txt": "conflict",
    "apart.txt": "changed",
    "left.txt": "changed",
    "gone.txt": "deleted",
    "docs/new #1.txt": "new",
    "secret/key.txt": "changed",
  });
  // the conflicts are the ones git's own merge has
  let merged = "";
  try {
    git(dir, "merge-tree", "--write-tree", "--name-only", "mine", "theirs");
  } catch (error) {
    merged = String((error as { stdout?: unknown }).stdout);
  }
  expect(merged.split("\n\n")[0]?.split("\n").slice(1)).toEqual(["both.txt"]);

  // the working folder over a version: only what is not committed, and nothing of `.git`
  expect(await said(alice, { left: "resource://doc", right: left })).toEqual({
    "left.txt": "changed",
  });

  // the explorer offers it for the folders at the top, and the view opens
  const actions = await ok<{ actions?: { id: string }[] }>(alice, FileActionsFor, {
    uris: [left, base, right],
  });
  expect(JSON.stringify(actions)).toContain(COMPARE);
  expect(await ok<{ surfaceId: string }>(alice, ShowFolders, { left, base, right })).toHaveProperty(
    "surfaceId",
  );
  // a version is the older side, in whatever order the two were chosen: what came since is new
  for (const uris of [
    [left, "resource://doc"],
    ["resource://doc", left],
  ])
    expect(JSON.stringify(await ok(alice, FileActionsFor, { uris }))).toContain(
      JSON.stringify({ left: "resource://doc", right: left }),
    );

  // what is hidden in the repository's folder is hidden in the comparison of its versions
  await h.api("runtime", RT, "setRules", [
    { path: "resource://doc/secret", mode: "hidden", user: "bob" },
  ]);
  const { "secret/key.txt": _, ...rest } = three;
  expect(await said(bob, { left, base, right })).toEqual(rest);
});
