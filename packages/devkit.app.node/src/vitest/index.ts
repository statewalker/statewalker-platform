// The Vitest preset of a fragment (statewalker/statewalker-root#1103): the same test files on Node
// and inside workerd, from one line in the fragment's `vitest.config.ts`:
//
//   export default fragmentConfig(import.meta.url, { workerd: ["tests/app.test.ts"] });
//
// Three Vitest projects. `node` runs every test file on the in-process host, from the sources: the
// loop while editing. `workerd` runs the files it is given inside workerd, started by Miniflare (@cloudflare/vitest-plugin): there
// `@statewalker/core.host.node` and its `./testing` are this folder's `workerd/` modules, whose
// `localHost` and `testApplication` have the same API over the platform's real Worker
// (`runtimeWorker`) and its Durable Objects, so a test file does not know which one it runs on. `archive`
// runs the same files there on the fragment's built archive, installed from the host's store and
// loaded by the Worker Loader: the full check, of the code that is published.

import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import type { ViteUserConfig } from "vitest/config";
import { archivedFragment } from "./archived.js";
import { watchedFragment, workspaceSources } from "./workspace-sources.js";

export interface FragmentTestOptions {
  /** The test files that run inside workerd too, as globs from the fragment's folder; `true` for
   * all. A test that reads files or starts processes stays on Node. None by default. */
  workerd?: boolean | string[];
  /** `false`: those files do not run on the built archive too, for a fragment that needs what an
   * instance loaded from one has not (`ctx.facets`). */
  archive?: boolean;
  /** More options of the `node` project's tests. */
  node?: NonNullable<ViteUserConfig["test"]>;
  /** How long a test may take, in milliseconds. */
  testTimeout?: number;
}

const TESTS = ["tests/**/*.test.ts", "tests/**/*.test.tsx"];
const OUTSIDE = ["node_modules", "dist", "coverage"];

/** A module of `workerd/`, as this package runs: its source, or built. */
function moduleOf(name: string): string {
  const source = fileURLToPath(new URL(`./workerd/${name}.ts`, import.meta.url));
  return existsSync(source)
    ? source
    : fileURLToPath(new URL(`./workerd/${name}.js`, import.meta.url));
}

/** The packages Vitest runs itself on Node: `fragmentPackage` is one's, and imports the fragment's
 * TypeScript, which Node alone cannot when that package is installed rather than linked. */
function inlined(node: NonNullable<ViteUserConfig["test"]>): true | (string | RegExp)[] {
  const own = node.server?.deps?.inline ?? [];
  return own === true ? true : [/@statewalker\/core\.host\.node/, ...own];
}

/** The Vitest configuration of the fragment whose `vitest.config.ts` is at `url`. */
export async function fragmentConfig(
  url: string,
  { workerd = false, archive = true, node = {}, testTimeout = 30_000 }: FragmentTestOptions = {},
): Promise<ViteUserConfig> {
  const root = fileURLToPath(new URL(".", url));
  const projects: NonNullable<NonNullable<ViteUserConfig["test"]>["projects"]> = [
    {
      root,
      plugins: [workspaceSources(), watchedFragment(root)],
      test: {
        name: "node",
        environment: "node",
        include: TESTS,
        exclude: OUTSIDE,
        testTimeout,
        ...node,
        server: { ...node.server, deps: { ...node.server?.deps, inline: inlined(node) } },
      },
    },
  ];
  const files = workerd === true ? TESTS : workerd || [];
  if (files.length)
    projects.push(
      await workerdProject(root, files, testTimeout, false),
      ...(archive ? [await workerdProject(root, files, testTimeout, true)] : []),
    );
  return { root, test: { projects } };
}

async function workerdProject(
  root: string,
  include: string[],
  testTimeout: number,
  archived: boolean,
) {
  // loaded only where it is used: it brings workerd
  const { cloudflareTest } = await import("@cloudflare/vitest-plugin");
  return {
    root,
    resolve: {
      alias: [
        { find: /^@statewalker\/core\.host\.node$/, replacement: moduleOf("host") },
        { find: /^@statewalker\/core\.host\.node\/testing$/, replacement: moduleOf("testing") },
      ],
    },
    plugins: [
      archivedFragment(root, archived),
      workspaceSources(),
      watchedFragment(root),
      cloudflareTest({
        main: moduleOf("main"),
        miniflare: {
          compatibilityDate: "2026-11-01",
          compatibilityFlags: ["nodejs_compat"],
          durableObjects: Object.fromEntries(
            [
              ["RUNTIME", "AppRuntimeDO"],
              ["FRAGMENT", "FragmentDO"],
              ["PROFILE", "ProfileDO"],
              ["STORE", "ArchiveStoreDO"],
              ["ADDRESSES", "AddressesDO"],
            ].map(([binding, className]) => [binding, { className, useSQLite: true }]),
          ),
          workflows: { WORKFLOW: { name: "test-workflow", className: "TestWorkflow" } },
          workerLoaders: { LOADER: {} },
          r2Buckets: { BIG_FILES: "big-files" },
          // a test imports a WebAssembly file as a Worker does, compiled, also as `x.wasm?module`
          modulesRules: [{ type: "CompiledWasm", include: ["**/*.wasm", "**/*.wasm?module"] }],
        },
      } as Parameters<typeof cloudflareTest>[0]),
    ],
    test: { name: archived ? "archive" : "workerd", include, exclude: OUTSIDE, testTimeout },
  };
}
