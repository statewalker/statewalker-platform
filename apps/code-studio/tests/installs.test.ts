// A fragment written, built and installed in the code studio (statewalker/statewalker-root#1102),
// with no tool outside it: the sources of org.statewalker.hello are a project; the fragment
// builder makes its archive as they are saved; the runtime's owner installs it and its command
// answers; an edit builds again and the upgrade answers with it, the data kept. Its manifest is the
// one Node's tooling writes, its definition run by the host's Worker Loader (#1138). On workerd and
// CellB, under the runtime's supervisor.

import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import type { FragmentManifest, UploadedArchive } from "@statewalker/core.sdk/archive";
import {
  appBuilder,
  buildFragmentArchive,
  buildSharedModules,
  RELEASE_SPECIFIERS,
} from "@statewalker/devkit.app.node";
import { type HostApp, runOnHost } from "@statewalker/devkit.app.node/hosts";
import { Build, type BuildInfo, ListProblems } from "@statewalker/fragment.build/api";
import { ID as BUILDER } from "@statewalker/fragment.build-fragment/api";
import { ReadFile, WriteFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import { codeStudioApp } from "../application.ts";
import { catalog } from "../catalog.ts";
import { fragmentFolder } from "../scripts/build.ts";

const root = new URL("./installs/", import.meta.url).pathname;
/** The platform modules this host shares with installed fragments. */
const SPECIFIERS = ["@statewalker/system.l10n/api", "@statewalker/system.jobs/api"];
const app: HostApp = {
  root,
  name: "code-studio-installs",
  catalog,
  ...appBuilder({
    root,
    catalog,
    fragmentFolder,
    runtimeRelease: { catalog: `${root}catalog.ts`, specifiers: SPECIFIERS },
  }),
};
const HELLO = fragmentFolder("org.statewalker.hello");
const RT = "alice/studio";
const PROJECT = "resource://notes/hello";

// biome-ignore lint/suspicious/noExplicitAny: replies are JSON
type Json = any;

test.each(["workerd", "cellb"] as const)(
  "on %s, hello edited in the code studio installs, answers, and is upgraded by an edit",
  {
    timeout: 240_000,
  },
  async (host) => {
    const shared = await buildSharedModules(
      [FACET_SPECIFIER, ...RELEASE_SPECIFIERS, ...SPECIFIERS],
      {
        from: root,
      },
    );
    mkdirSync(join(root, "workerd"), { recursive: true });
    writeFileSync(join(root, "workerd", "shared-modules.json"), JSON.stringify(shared));

    await runOnHost(app, host, async (run) => {
      const api = (method: string, ...args: unknown[]) =>
        run.api("runtime", RT, method, ...args) as Promise<Json>;
      const call = (command: { id: string }, args: object = {}) => api("run", command.id, args);
      const write = (path: string, text: string) =>
        call(WriteFile, { uri: `${PROJECT}/${path}`, text });
      const read = async (path: string): Promise<string> =>
        (await call(ReadFile, { uri: `${PROJECT}/build/archive/${path}` })).text;
      /** The archive as its owner uploads it: read from the project's output folder. */
      const archive = async (): Promise<UploadedArchive> => {
        const manifest = JSON.parse(await read("fragment.json")) as FragmentManifest;
        const files: Record<string, string> = {};
        for (const { file } of manifest.files) files[file] ??= await read(file);
        return { manifest, files };
      };
      const greet = () => api("run", "org.statewalker.hello/greet", { name: "Ada" });

      await api("create", { id: RT, owner: "alice", application: codeStudioApp.id });
      const shares = [...RELEASE_SPECIFIERS, ...SPECIFIERS];
      await write(
        ".project/manifest.json",
        JSON.stringify({ name: "hello", builders: [{ id: BUILDER, shared: shares, npm: false }] }),
      );
      await write("package.json", readFileSync(join(HELLO, "../package.json"), "utf8"));
      for (const file of readdirSync(HELLO, { recursive: true }) as string[])
        if (/\.\w+$/.test(file))
          await write(`src/${file}`, readFileSync(join(HELLO, file), "utf8"));

      const builds = async (): Promise<BuildInfo> =>
        (await call(Build, { project: "hello" })).builds.find(
          (b: BuildInfo) => b.builder === BUILDER,
        );
      const built = await builds();
      expect((await call(ListProblems, { project: "hello" })).problems).toEqual([]);
      expect(built.state).toBe("ok");

      const first = await archive();
      expect(first.manifest.id).toBe("org.statewalker.hello");
      const out = mkdtempSync(join(tmpdir(), "hello-archive-"));
      const theirs = await buildFragmentArchive(join(HELLO, ".."), { shared: shares, out });
      rmSync(out, { recursive: true });
      // but for the commit and what each bundler wrote
      const shape = ({ source, files, ...m }: FragmentManifest) => ({
        ...m,
        files: files.map(({ sha256, size, ...f }) => f),
      });
      expect(shape(first.manifest as FragmentManifest)).toEqual(shape(theirs.manifest));
      await api("uploadArchive", first);
      await api("install", first.manifest.id);
      expect(await greet()).toEqual({ message: "Hello, Ada!", count: 1 });

      // both halves edited: the upgrade answers with them, over the count the first version kept
      const edit = async (file: string, from: string, to: string) => {
        const text = readFileSync(join(HELLO, file), "utf8");
        expect(text).toContain(from);
        await write(`src/${file}`, text.replace(from, to));
      };
      await edit("server.ts", 'state.get("count") + 1', 'state.get("count") + 10');
      await edit("index.ts", '"greeting")}', '"greeting")} again');
      await builds();
      const second = await archive();
      const { hash } = await api("uploadArchive", second);
      await api("upgradeFragment", second.manifest.id, hash);
      expect(await greet()).toEqual({ message: "Hello again, Ada!", count: 11 });
    });
  },
);
