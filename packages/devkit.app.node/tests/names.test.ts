// A built chunk's name follows all that is in it, the files it starts included: a browser keeps it
// for good, by its name.

import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { nameByContent } from "../src/names.js";
import { urlsBeside } from "../src/urls.js";

const SOURCES: Record<string, string> = {
  "app.js": "export const open = () => import('./page.js');\n",
  "page.js":
    "import { start } from './panel.js';\nexport const show = () => [start, import('./other.js')];\n",
  "other.js": "import { start } from './panel.js';\nexport const again = start;\n",
  "panel.js":
    "export const start = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });\n",
  "worker.js":
    "import { answer } from './answer.js';\nimport { used } from './kinds.js';\npostMessage([answer, used]);\n",
  "answer.js": "export const answer = 1;\n",
  "kinds.js": "export const used = 'used';\nexport const more = 'more';\n",
};

async function built(changed: Record<string, string> = {}) {
  const dir = mkdtempSync(join(tmpdir(), "names-"));
  for (const [name, code] of Object.entries({ ...SOURCES, ...changed }))
    writeFileSync(join(dir, name), code);
  const out = join(dir, "out");
  const build = await rolldown({ input: join(dir, "app.js"), plugins: [urlsBeside()] });
  await build.write({
    dir: out,
    entryFileNames: "[name].js",
    chunkFileNames: "chunks/[name]-[hash].js",
  });
  await build.close();
  nameByContent(out);
  const files = new Map(
    readdirSync(join(out, "chunks")).map((f) => [f, readFileSync(join(out, "chunks", f), "utf8")]),
  );
  const app = readFileSync(join(out, "app.js"), "utf8");
  rmSync(dir, { recursive: true });
  return { files, app };
}
type Built = Awaited<ReturnType<typeof built>>;

/** Two builds may be mixed: what has one name is one file, and every file named is there. */
function agree(one: Built, other: Built) {
  for (const [name, code] of one.files)
    if (other.files.has(name)) expect(other.files.get(name), name).toBe(code);
  for (const { files, app } of [one, other])
    for (const code of [app, ...files.values()])
      for (const [named] of code.matchAll(/[\w]+-[\w-]{8}\.js/g))
        expect([...files.keys()]).toContain(named);
}

test("a chunk has another name once a worker it starts has changed, and so have those that name it", async () => {
  const first = await built();
  expect([...first.files.keys()].some((f) => f.startsWith("worker-"))).toBe(true);
  const next = await built({ "answer.js": "export const answer = 2;\n" });
  agree(first, next);
  expect(next.app).not.toBe(first.app);
  expect([...next.files.keys()]).not.toEqual([...first.files.keys()]);
});

test("also when only the page's use of what it shares with the worker changed", async () => {
  const first = await built({
    "other.js": "import { used } from './kinds.js';\nexport const again = used;\n",
  });
  const next = await built({
    "other.js": "import { used, more } from './kinds.js';\nexport const again = [used, more];\n",
  });
  agree(first, next);
  agree(await built(), next);
});
