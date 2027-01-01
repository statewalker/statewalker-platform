// The client modules' pipeline in a browser page (tests/browser.test.ts bundles it): a page's
// files in memory transformed with `buildOnce` (the state in another FilesApi, as the builder's
// instance keeps it), an edit transformed alone, and the result imported by the page itself.
// Answers what it saw as `globalThis.result`.

import { buildOnce, readText, writeBytes } from "@statewalker/fragment.build/builder";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { ID } from "../../src/api.js";
import { pipeline } from "../../src/modules.js";
import { compileStyle } from "../../src/style.js";
import { transformModule } from "../../src/transform.js";

async function main() {
  const files = new MemFilesApi();
  const storage = new MemFilesApi();
  const output = new CompositeFilesApi(files, "/build");
  await writeBytes(
    files,
    "main.ts",
    'import { x } from "./x.ts";\nexport const y: number = x * 2;\n',
  );
  await writeBytes(files, "x.ts", "export const x: number = 21;\n");
  const builders = pipeline(
    {
      project: { name: "p", uri: "resource://p" },
      config: {},
      files,
      output,
      outputPath: "build",
      place: (path) => new CompositeFilesApi(files, `/${path}`),
    },
    { transform: transformModule, style: compileStyle },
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
  const first = await once();
  await writeBytes(files, "x.ts", "export const x: number = 50;\n");
  const second = await once(["x.ts"]);
  // the built modules, as the page loads them (one module per blob, imports rewritten to blobs)
  const x = URL.createObjectURL(
    new Blob([(await readText(files, "build/x.js")) ?? ""], { type: "text/javascript" }),
  );
  const main = ((await readText(files, "build/main.js")) ?? "").replace(
    '"./x.js"',
    JSON.stringify(x),
  );
  const mod = await import(URL.createObjectURL(new Blob([main], { type: "text/javascript" })));
  return { first: first.stats, second: second.stats, y: mod.y };
}

main().then(
  (r) => Object.assign(globalThis, { result: r }),
  (e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }),
);
