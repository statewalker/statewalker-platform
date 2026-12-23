// What a module's README may not say, and what its example must do. A README describes the module
// as it is, for a reader who can't open our tickets and decision records; its example is meant to be
// pasted, so it pairs each fragment that has a server part with it (`withServer`).
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";

const root = join(import.meta.dirname, "..");
const readmes = globSync("{README.md,{apps,fragments,packages}/{README.md,*/README.md}}", {
  cwd: root,
})
  .filter((f) => !f.includes("node_modules"))
  .sort();
const read = (file: string) => readFileSync(join(root, file), "utf8");

/** The packages with a server part. */
const withServerPart = new Set(
  globSync("fragments/*/package.json", { cwd: root })
    .map((f) => JSON.parse(read(f)) as { name: string; exports?: Record<string, unknown> })
    .filter((p) => p.exports?.["./server"])
    .map((p) => p.name),
);

test("no README names a ticket, a pull request or a decision record", () => {
  expect(readmes.length).toBeGreaterThan(50);
  const found = readmes.flatMap((file) =>
    read(file)
      .split("\n")
      .flatMap((line, n) => {
        const ref = /\bADRs?\b|\b[\w.-]+#\d+\b|(?<!UAX)[\s(]#\d{2,}\b/.exec(line);
        return ref ? [`${file}:${n + 1} ${ref[0].trim()}`] : [];
      }),
  );
  expect(found).toEqual([]);
});

test("each README example pairs the fragments it runs with their server parts", () => {
  const unpaired = readmes.flatMap((file) =>
    [...read(file).matchAll(/```ts\n(.*?)```/gs)]
      .map((m) => m[1] as string)
      .filter((code) => code.includes("testApplication("))
      .flatMap((code) =>
        [...code.matchAll(/^import \w+ from "([^"]+)";$/gm)]
          .map((m) => m[1] as string)
          .filter((name) => withServerPart.has(name) && !code.includes(`"${name}/server"`))
          .map((name) => `${file}: ${name}`),
      ),
  );
  expect(unpaired).toEqual([]);
});
