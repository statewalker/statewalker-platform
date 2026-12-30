// The server bundle's pipeline in a browser page (tests/browser.test.ts bundles it): esbuild-wasm
// from the URL the page serves its WASM at, a project's files in memory bundled with `buildOnce`
// (the state in another FilesApi, as the builder's instance keeps it), an imported file edited
// and bundled again, an error reported. Answers what it saw as `globalThis.result`.

import { buildOnce, readText, writeBytes } from "@statewalker/fragment.build/builder";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { ID } from "../../src/api.js";
import { pipeline } from "../../src/bundle.js";
import { bundleEntry } from "../../src/bundling.js";
import { esbuildFrom, useEsbuild } from "../../src/esbuild.js";

useEsbuild(esbuildFrom({ wasmURL: "http://builders.test/esbuild.wasm" }));

async function main() {
  const files = new MemFilesApi();
  const storage = new MemFilesApi();
  const output = new CompositeFilesApi(files, "/build");
  await writeBytes(
    files,
    "src/main.ts",
    'import { greet } from "./greet.ts";\nexport const answer: string = greet("page");\n',
  );
  await writeBytes(files, "src/greet.ts", "export const greet = (w: string) => 'hello, ' + w;\n");
  const builders = pipeline(
    {
      project: { name: "p", uri: "resource://p" },
      config: { entry: "src/main.ts" },
      files,
      output,
      outputPath: "build",
      place: (path) => new CompositeFilesApi(files, `/${path}`),
    },
    bundleEntry,
  );
  const once = (paths?: string[]) =>
    buildOnce({
      storage,
      folder: "/state",
      files,
      outputPath: "build",
      builders,
      builder: ID,
      ...(paths ? { paths } : {}),
    });
  await once();
  const first = await readText(files, "build/main.js");
  await writeBytes(files, "src/greet.ts", "export const greet = (w: string) => 'bonjour, ' + w;\n");
  await once(["src/greet.ts"]);
  const second = await readText(files, "build/main.js");
  await writeBytes(files, "src/greet.ts", "export const greet = (w: string) =>;\n");
  const broken = await once(["src/greet.ts"]);
  return { first, second, problems: broken.problems };
}

main().then(
  (r) => Object.assign(globalThis, { result: r }),
  (e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }),
);
