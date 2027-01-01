// The page's build with a package that names a worker and a WebAssembly module beside itself: both
// are written with the chunks, and every URL in the output points at a file that is there.

import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { rolldown } from "rolldown";
import { expect, test } from "vitest";
import { urlsBeside } from "../src/urls.js";

test("a package's worker and wasm are built beside the chunks, and found from each of them", async () => {
  const dir = mkdtempSync(join(tmpdir(), "urls-"));
  const engine = join(dir, "engine");
  mkdirSync(engine);
  writeFileSync(join(engine, "engine.wasm"), "wasm bytes");
  writeFileSync(
    join(engine, "shared.js"),
    "export const load = () => fetch(new URL('engine.wasm', import.meta.url));\n",
  );
  writeFileSync(
    join(engine, "worker.js"),
    "import { load } from './shared.js';\nonmessage = load;\n",
  );
  writeFileSync(
    join(engine, "index.js"),
    `import { load } from "./shared.js";
export const start = () => [load(), new Worker(new URL("./worker.js", import.meta.url), { type: "module" })];
export const missing = () => new URL("./absent.wasm", import.meta.url);
`,
  );
  writeFileSync(join(dir, "app.js"), "export const open = () => import('./engine/index.js');\n");
  const build = await rolldown({
    input: { app: join(dir, "app.js"), "fragments/one": join(engine, "index.js") },
    platform: "browser",
    plugins: [urlsBeside()],
  });
  const out = join(dir, "out");
  await build.write({
    dir: out,
    format: "esm",
    entryFileNames: "[name].js",
    chunkFileNames: "chunks/[name]-[hash].js",
    assetFileNames: "chunks/[name]-[hash][extname]",
  });
  await build.close();
  const files = readdirSync(out, { recursive: true, encoding: "utf8" });
  const wasm = files.filter((f) => f.endsWith(".wasm"));
  expect(wasm).toHaveLength(1);
  expect(readFileSync(join(out, wasm[0] as string), "utf8")).toBe("wasm bytes");
  const named: string[] = [];
  for (const file of files.filter((f) => f.endsWith(".js"))) {
    const code = readFileSync(join(out, file), "utf8");
    expect(code).not.toContain("__sw_file_");
    for (const [, url] of code.matchAll(/new URL\("([^"]+)", import\.meta\.url\)/g)) {
      if (url === "./absent.wasm") continue; // not there to begin with: left as it is
      named.push(url as string);
      expect(existsSync(new URL(url as string, `file://${out}/${file}`)), `${file}: ${url}`).toBe(
        true,
      );
    }
  }
  expect(named.some((u) => u.endsWith(".js"))).toBe(true);
  expect(named.some((u) => u.endsWith(".wasm"))).toBe(true);
});

test("a chunk has another name once a worker it starts has changed, which a browser may keep for good", async () => {
  const dir = mkdtempSync(join(tmpdir(), "urls-"));
  const write = (name: string, code: string) => writeFileSync(join(dir, name), code);
  write("app.js", "export const open = () => import('./panel.js');\n");
  write(
    "panel.js",
    "export const start = () => new Worker(new URL('./worker.js', import.meta.url), { type: 'module' });\n",
  );
  write("worker.js", "import { answer } from './answer.js';\npostMessage(answer);\n");
  const built = async (answer: number) => {
    write("answer.js", `export const answer = ${answer};\n`);
    const build = await rolldown({ input: join(dir, "app.js"), plugins: [urlsBeside()] });
    const { output } = await build.generate({ chunkFileNames: "chunks/[name]-[hash].js" });
    await build.close();
    return new Map(output.map((o) => [o.fileName, o.type === "chunk" ? o.code : ""]));
  };
  const first = await built(1);
  const next = await built(2);
  const panel = (files: Map<string, string>) => [...files.keys()].find((f) => /panel-/.test(f));
  expect(panel(first)).toBeDefined();
  expect(panel(next)).not.toBe(panel(first));
  expect(next.get("app.js")).toContain(panel(next)?.split("/").pop());
  // and the same one while nothing changed
  expect([...(await built(2))]).toEqual([...next]);
});

test("a package's font and stylesheet are copied beside the chunks, also when named by the package", async () => {
  const dir = mkdtempSync(join(tmpdir(), "urls-"));
  const styles = join(dir, "node_modules", "styles");
  mkdirSync(styles, { recursive: true });
  writeFileSync(join(styles, "package.json"), '{ "name": "styles", "exports": { "./*": "./*" } }');
  writeFileSync(join(styles, "editor.css"), "p { color: red }");
  writeFileSync(join(dir, "letters.ttf"), "font bytes");
  writeFileSync(
    join(dir, "app.js"),
    `export const urls = [
  new URL("./letters.ttf", import.meta.url).href,
  new URL("styles/editor.css", import.meta.url).href,
  new URL("absent/editor.css", import.meta.url).href,
];
`,
  );
  const build = await rolldown({
    input: join(dir, "app.js"),
    platform: "browser",
    plugins: [urlsBeside()],
  });
  const out = join(dir, "out");
  await build.write({ dir: out, format: "esm", assetFileNames: "chunks/[name]-[hash][extname]" });
  await build.close();
  const { urls } = (await import(/* @vite-ignore */ join(out, "app.js"))) as { urls: string[] };
  expect(urls.slice(0, 2).map((url) => readFileSync(new URL(url), "utf8"))).toEqual([
    "font bytes",
    "p { color: red }",
  ]);
  expect(urls[2]).toMatch(/absent\/editor\.css$/); // not there to begin with: left as it is
});
