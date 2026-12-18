// The build engine's core in a browser page (tests/browser.test.ts bundles it): a project's files
// in memory, built by the stand-in's pipeline with `buildOnce` (the state in another FilesApi, as
// a builder's instance keeps it), an edit built again alone, a problem, and a fresh engine over
// the same state that finds nothing left to do. Answers what it saw as `globalThis.result`.

import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { buildOnce, readText, writeBytes } from "../../src/builder.js";
import { runs, UPPER, upperPipeline } from "../stand-in.js";

async function main() {
  const files = new MemFilesApi();
  const storage = new MemFilesApi();
  const output = new CompositeFilesApi(files, "/build");
  await writeBytes(files, "a.txt", "one\n");
  await writeBytes(files, "b.txt", "two\n");
  const once = (paths?: string[]) =>
    buildOnce({
      storage,
      folder: "/state",
      files,
      outputPath: "build",
      builders: upperPipeline({ files, output }),
      builder: UPPER,
      ...(paths ? { paths } : {}),
    });
  const first = await once();
  const built = {
    a: await readText(files, "build/a.txt"),
    b: await readText(files, "build/b.txt"),
  };
  await writeBytes(files, "a.txt", "an ERROR\n");
  const second = await once(["a.txt"]);
  const third = await once();
  return {
    first: first.stats,
    built,
    runs: Object.fromEntries(runs),
    problems: second.problems,
    third: third.stats,
  };
}

main().then(
  (r) => Object.assign(globalThis, { result: r }),
  (e) => Object.assign(globalThis, { result: { error: String(e?.stack ?? e) } }),
);
