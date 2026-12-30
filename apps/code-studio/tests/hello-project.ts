// The sources of org.statewalker.hello as a project of the code studio, which its fragment builder
// makes into builds.

import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Build, type BuildInfo, ListProblems } from "@statewalker/fragment.build/api";
import { ID as BUILDER } from "@statewalker/fragment.build-fragment/api";
import { WriteFile } from "@statewalker/system.files/api";
import { BUILDS_FOLDER } from "@statewalker/system.fragments/api";
import { expect } from "vitest";
import { fragmentFolder } from "../scripts/build.ts";
import { SHARED } from "./installs-app.ts";

export const HELLO = fragmentFolder("org.statewalker.hello");
const PROJECT = "resource://notes/hello";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Call = (command: { id: string }, args?: object) => Promise<any>;

/** The project; `facts`: what its package.json says besides the fragment's own. */
export async function helloProject(call: Call, facts: object = {}) {
  const write = (path: string, text: string) =>
    call(WriteFile, { uri: `${PROJECT}/${path}`, text });
  await write(
    ".project/manifest.json",
    JSON.stringify({ name: "hello", builders: [{ id: BUILDER, shared: SHARED, npm: false }] }),
  );
  const pkg = JSON.parse(readFileSync(join(HELLO, "../package.json"), "utf8"));
  await write("package.json", JSON.stringify({ ...pkg, ...facts }));
  for (const file of readdirSync(HELLO, { recursive: true }) as string[])
    if (/\.\w+$/.test(file)) await write(`src/${file}`, readFileSync(join(HELLO, file), "utf8"));
  return {
    uri: PROJECT,
    /** The repository of its builds. */
    builds: `${PROJECT}/${BUILDS_FOLDER}`,
    /** Writes the source file `file` with `from` replaced. */
    async edit(file: string, from: string, to: string) {
      const text = readFileSync(join(HELLO, file), "utf8");
      expect(text).toContain(from);
      await write(`src/${file}`, text.replace(from, to));
    },
    async build() {
      const { builds } = (await call(Build, { project: "hello" })) as { builds: BuildInfo[] };
      expect((await call(ListProblems, { project: "hello" })).problems).toEqual([]);
      expect(builds.find((b) => b.builder === BUILDER)?.state).toBe("ok");
    },
  };
}
