// The sources of a fragment as a project of the code studio, which its fragment builder makes into
// builds: org.statewalker.hello, or another.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { Build, type BuildInfo, ListProblems } from "@statewalker/fragment.build/api";
import { ID as BUILDER } from "@statewalker/fragment.build-fragment/api";
import { WriteFile } from "@statewalker/system.files/api";
import { BUILDS_FOLDER } from "@statewalker/system.fragments/api";
import { expect } from "vitest";
import { fragmentFolder, SHARED } from "../scripts/build.ts";

const HELLO = join(fragmentFolder("org.statewalker.hello"), "..");

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Call = (command: { id: string }, args?: object) => Promise<any>;

/** The project of hello; `facts`: what its package.json says besides the fragment's own. */
export const helloProject = (call: Call, facts: object = {}) =>
  fragmentProject(call, "hello", HELLO, facts);

/** The project `name` of the fragment in `folder` (its package.json, `src/` and `client/`). */
export async function fragmentProject(
  call: Call,
  name: string,
  folder: string,
  facts: object = {},
) {
  const PROJECT = `resource://notes/${name}`;
  const write = (path: string, text: string) =>
    call(WriteFile, { uri: `${PROJECT}/${path}`, text });
  await write(
    ".project/manifest.json",
    JSON.stringify({ name, builders: [{ id: BUILDER, shared: SHARED, npm: false }] }),
  );
  const pkg = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
  await write("package.json", JSON.stringify({ ...pkg, ...facts }));
  for (const part of ["src", "client"].filter((dir) => existsSync(join(folder, dir))))
    for (const file of readdirSync(join(folder, part), { recursive: true }) as string[])
      if (/\.\w+$/.test(file))
        await write(`${part}/${file}`, readFileSync(join(folder, part, file), "utf8"));
  return {
    uri: PROJECT,
    /** The repository of its builds. */
    builds: `${PROJECT}/${BUILDS_FOLDER}`,
    /** Writes the source file `file` with `from` replaced. */
    async edit(file: string, from: string, to: string) {
      const text = readFileSync(join(folder, "src", file), "utf8");
      expect(text).toContain(from);
      await write(`src/${file}`, text.replace(from, to));
    },
    async build() {
      const { builds } = (await call(Build, { project: name })) as { builds: BuildInfo[] };
      expect((await call(ListProblems, { project: name })).problems).toEqual([]);
      expect(builds.find((b) => b.builder === BUILDER)?.state).toBe("ok");
    },
  };
}
