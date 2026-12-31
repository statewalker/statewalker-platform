// The files a diff names (../src/diff-text.ts), on git's own output: what is hidden from a caller is
// left out however git writes its name.

import { expect, test } from "vitest";
import { visibleDiff } from "../src/diff-text.js";
import { folder, git, put } from "./cli.js";

const visible = (path: string) => !/^secret/.test(path);

function repository(files: Record<string, string>) {
  const dir = folder();
  git(dir, "init", "-q", "-b", "main");
  for (const [path, text] of Object.entries(files)) put(dir, path, text);
  git(dir, "add", ".");
  git(dir, "commit", "-q", "-m", "first");
  return dir;
}

test("a hidden file is left out, whatever its name", () => {
  const names = [
    "clé.txt",
    'q"t.txt',
    "a b.txt",
    " b/x b/secret.txt",
    "tab\there.txt",
    "back\\s.txt",
  ];
  const files = names.flatMap((n) => [`secret/${n}`, `open/${n}`]);
  files.push("secret b/x.txt", "open b/x.txt");
  const dir = repository(Object.fromEntries(files.map((f) => [f, `was\n`])));
  for (const f of files) put(dir, f, `${f.startsWith("open") ? "SHOWN" : "HIDDEN"}\n`);
  const text = git(dir, "diff");
  expect(text.match(/HIDDEN/g)).toHaveLength(names.length + 1);
  const seen = visibleDiff(text, visible);
  expect(seen).not.toContain("HIDDEN");
  expect(seen.match(/SHOWN/g)).toHaveLength(names.length + 1);
  expect(visibleDiff(text, () => true)).toBe(text);
});

test("a renamed file is told to who sees both its names", () => {
  const body = "one\ntwo\nthree\nfour\nfive\n";
  const dir = repository({ "secret/a.txt": body, "open/b.txt": `${body}six\n` });
  git(dir, "mv", "secret/a.txt", "open/é a.txt");
  git(dir, "mv", "open/b.txt", "open/c b.txt");
  const text = git(dir, "diff", "--cached", "-M");
  expect(text.match(/^rename from/gm)).toHaveLength(2);
  const seen = visibleDiff(text, visible);
  expect(seen).toContain("rename to open/c b.txt");
  expect(seen).not.toContain("secret");
});

test("a hidden file in conflict is left out", () => {
  const dir = repository({ "secret/s.txt": "was\n", "open/o.txt": "was\n" });
  const both = (text: string) => {
    put(dir, "secret/s.txt", `HIDDEN ${text}\n`);
    put(dir, "open/o.txt", `SHOWN ${text}\n`);
    git(dir, "commit", "-q", "-am", text);
  };
  git(dir, "checkout", "-q", "-b", "other");
  both("theirs");
  git(dir, "checkout", "-q", "main");
  both("ours");
  expect(() => git(dir, "merge", "other")).toThrow();
  for (const text of [git(dir, "diff"), git(dir, "diff", "--cached")]) {
    expect(text).toContain("secret/s.txt");
    const seen = visibleDiff(text, visible);
    expect(seen).not.toMatch(/secret|HIDDEN/);
    expect(seen).toContain("open/o.txt");
  }
});

test("a file's own text begins no part", () => {
  const dir = repository({ "secret/s.txt": "was\n" });
  const ends = ["\r", "\u2028", "\u2029"];
  const heads = ["diff --git a/open.txt b/open.txt", "* Unmerged path open.txt"];
  put(dir, "secret/s.txt", ends.flatMap((e) => heads.map((h) => `x${e}${h}\nHIDDEN\n`)).join(""));
  expect(visibleDiff(git(dir, "diff"), visible)).toBe("");
});

test("what names no file that can be read is left out", () => {
  expect(visibleDiff("diff --git x y\n+HIDDEN\n", () => true)).toBe("");
  expect(visibleDiff("+HIDDEN\n", () => true)).toBe("");
});
