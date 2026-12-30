// A release of a fragment (statewalker/statewalker-root#1138; ADR fragment-manifest, point 6): built
// from a commit, which its manifest names, and checked by building it again from there.

import { execFileSync } from "node:child_process";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FragmentManifest } from "@statewalker/core.sdk/archive";
import { afterAll, beforeAll, expect, test } from "vitest";
import { buildFragmentArchive, checkFragmentRelease } from "../src/index.js";

// beside the fixture, so its bare imports resolve in the workspace; a repository of its own
const folder = mkdtempSync(join(import.meta.dirname, "fixtures", ".release-"));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const git = (...args: string[]) =>
  execFileSync("git", ["-C", folder, ...args], { encoding: "utf8" }).trim();
const commit = () => {
  git("add", "-A");
  const who = ["-c", "user.name=T", "-c", "user.email=t@example.org", "-c", "commit.gpgsign=false"];
  git(...who, "commit", "-qm", "change");
  return git("rev-parse", "HEAD");
};
const edit = (file: string, change: (text: string) => string) =>
  writeFileSync(join(folder, file), change(readFileSync(join(folder, file), "utf8")));
const setPackage = (fields: object) =>
  edit("package.json", (text) => JSON.stringify({ ...JSON.parse(text), ...fields }));

const out = join(folder, "dist", "archive");
const release = () => buildFragmentArchive(folder, { release: true });
let released: string;

beforeAll(async () => {
  cpSync(join(import.meta.dirname, "fixtures", "archive-fragment"), folder, { recursive: true });
  setPackage({
    repository: { type: "git", url: "git+https://example.org/archived.git" },
    dependencies: { "@statewalker/core.sdk": "^1.0.0" },
  });
  writeFileSync(join(folder, ".gitignore"), "dist\n");
  git("init", "-q");
  released = commit();
  await release();
}, 60_000);

/** The released `fragment.json` with a change, checked, then put back. */
async function checkedWith(change: (manifest: FragmentManifest) => void) {
  const file = join(out, "fragment.json");
  const text = readFileSync(file, "utf8");
  const manifest = JSON.parse(text) as FragmentManifest;
  change(manifest);
  writeFileSync(file, JSON.stringify(manifest));
  try {
    return await checkFragmentRelease(folder, out);
  } finally {
    writeFileSync(file, text);
  }
}

test("a release names its commit, and its check gives the same archive", async () => {
  const manifest = await checkFragmentRelease(folder, out);
  expect(manifest).toMatchObject({
    version: "1.2.3",
    platform: "^1.0.0",
    source: { repository: "https://example.org/archived.git", commit: released },
    commands: [{ id: "org.example.archived/greet", access: "write", agents: false }],
  });
});

test("the check fails when the manifest says something else than the source", async () => {
  await expect(
    checkedWith((m) => {
      for (const c of m.commands ?? []) c.access = "read";
    }),
  ).rejects.toThrow(/differs from what its source gives, at commands\[0\]\.access$/);
  await expect(
    checkedWith((m) => {
      m.permissions.enforced.bindings.push("loader");
      m.title = "Another";
    }),
  ).rejects.toThrow(/at title, permissions\.enforced\.bindings\[0\]$/);
});

test("the check fails when a file is not what the manifest says", async () => {
  const file = join(out, "runtime.js");
  const code = readFileSync(file, "utf8");
  writeFileSync(file, `${code}\n// changed`);
  await expect(checkFragmentRelease(folder, out)).rejects.toThrow(/runtime\.js doesn't match/);
  writeFileSync(file, code);
});

test("a release is refused from files not committed, and at version 0.0.0", async () => {
  setPackage({ version: "0.0.0" });
  await expect(release()).rejects.toThrow(/built from a commit.*package\.json/s);
  commit();
  await expect(release()).rejects.toThrow(/package\.json has 0\.0\.0/);
  // for development, it builds
  const { manifest } = await buildFragmentArchive(folder);
  expect(manifest).toMatchObject({ version: "0.0.0" });
  expect(manifest.source).toBeUndefined();
});
