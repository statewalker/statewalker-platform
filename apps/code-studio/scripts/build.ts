// The code studio's build: its folder, its catalog and its fragments' folders, on
// @statewalker/devkit.app-shell.node's builder (the conventions and the bundles are described there).
//
// `node scripts/build.ts` builds workerd/ and web/build/; `node scripts/build.ts cloudflare` the
// Cloudflare deployment in cloudflare/.

import { existsSync } from "node:fs";
import { appBuilder } from "@statewalker/devkit.app-shell.node";
import type { HostApp } from "@statewalker/devkit.app-shell.node/hosts";
import { catalog } from "../catalog.ts";

export const root = new URL("..", import.meta.url).pathname;

/** The folder holding a fragment's index.ts: its package's `fragments/<id>/src` in the repository;
 * for a fragment's default translation sidecar (`<host>.l10n`), its host package's `./l10n` entry,
 * `fragments/<host>/src/l10n` (statewalker/statewalker-root#951). */
export const fragmentFolder = (id: string): string => {
  const own = new URL(`../../../fragments/${id}/src`, import.meta.url).pathname;
  const host = /^(.+)\.l10n$/.exec(id)?.[1];
  return host && !existsSync(own)
    ? new URL(`../../../fragments/${host}/src/l10n`, import.meta.url).pathname
    : own;
};

export const { buildWorkerd, buildWeb, buildCloudflare, catalogFragments } = appBuilder({
  root,
  catalog,
  fragmentFolder,
  vendor: [
    // SQLite for CellB in a tab
    { from: "@sqlite.org/sqlite-wasm", files: /^sqlite3\.wasm$/, to: "." },
    // esbuild for the server bundles a tab builds (org.statewalker.build-bundle)
    { from: "esbuild-wasm/package.json", files: /^esbuild\.wasm$/, to: "." },
    // TypeScript's libraries for the language service in a tab (org.statewalker.typescript)
    { from: "typescript-js/lib/lib.es5.d.ts", files: /^lib\.[a-z0-9.]+\.d\.ts$/, to: "typescript" },
  ],
});

/** This application, as @statewalker/devkit.app-shell.node/hosts runs it. */
export const app: HostApp = {
  root,
  name: "code-studio",
  catalog,
  buildWorkerd,
  buildWeb,
  buildCloudflare,
  // the runtime in this process (the node host, `serve node`): TypeScript's libraries from the
  // package; esbuild-wasm runs as it is on Node
  backends: async () => {
    const { useTypeScriptLibs } = await import("@statewalker/fragment.typescript/libs");
    const { nodeLibs } = await import("@statewalker/fragment.typescript/node");
    useTypeScriptLibs(nodeLibs);
  },
  // the session origins on the loopback, `ps-<name>.localhost` (PeerShare's and the preview's
  // `pv-<hash>` names): PeerShare's session shell, from
  // the build (statewalker/statewalker-platform#326), where the preview frames a project's output
  hosts: [
    {
      match: /^ps-[a-z0-9-]+\.localhost$/,
      root: `${root}web/build/fragments/org.statewalker.peershare/assets/shell`,
    },
  ],
};

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === "cloudflare") {
  const { folders } = await buildCloudflare("code-studio");
  console.log(`built: ${folders.map((f) => f.slice(root.length)).join(", ")}`);
} else if (import.meta.url === `file://${process.argv[1]}`) {
  await buildWorkerd();
  await buildWeb();
  console.log("built: workerd/, web/build/");
}
