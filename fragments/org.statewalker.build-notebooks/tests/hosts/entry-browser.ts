// The notebooks' pipeline in a browser page (tests/browser.test.ts bundles it): a project's
// notebooks in memory built with `buildOnce` (the state in another FilesApi, as the builder's
// instance keeps it), an edit built alone, a bad cell reported, and a built page's cell run by
// the page itself. Answers what it saw as `globalThis.result`.

import { buildOnce, readText, writeBytes } from "@statewalker/fragment.build/builder";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { ID } from "../../src/api.js";
import { moduleOf } from "../../src/modules.js";
import { pipeline } from "../../src/notebooks.js";
import { fetchPackage } from "../../src/packages.js";
import { pageOf } from "../../src/page.js";

async function main() {
  const files = new MemFilesApi();
  const storage = new MemFilesApi();
  const output = new CompositeFilesApi(files, "/build");
  await writeBytes(files, "a.md", "# A\n\n```js\nconst a = 20 + 1;\n```\n");
  await writeBytes(
    files,
    "b.html",
    '<notebook><title>B</title><script type="module">const b = 1;</script></notebook>',
  );
  const builders = pipeline(
    {
      project: { name: "p", uri: "resource://p" },
      config: { runtime: "/runtime.js", packages: "cdn" },
      files,
      output,
      outputPath: "build",
      place: (path) => new CompositeFilesApi(files, `/${path}`),
    },
    {
      storage,
      page: async (path, text, urls, site) => pageOf(path, text, urls, site),
      module: moduleOf,
      fetched: fetchPackage,
    },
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
  await writeBytes(files, "a.md", "# A\n\n```js\nconst a = 2 * 21;\n```\n");
  const second = await once(["a.md"]);
  const page = (await readText(files, "build/a.html.js")) ?? "";
  // the page's cell, run as notebook-kit's runtime would: its body is a function of its inputs
  const body = /body:\s*(\(\) => \{[\s\S]*?\n\})/.exec(page)?.[1] ?? "";
  const value = (new Function(`return (${body})();`) as () => { a: number })().a;
  await writeBytes(files, "a.md", "# A\n\n```js\nconst = ;\n```\n");
  const broken = await once(["a.md"]);
  return {
    first: first.stats,
    second: second.stats,
    kit: (await readText(files, "build/b.html.js")) ?? "",
    value,
    problems: broken.problems,
  };
}

main().then(
  (r) => Object.assign(globalThis, { result: r }),
  (e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }),
);
