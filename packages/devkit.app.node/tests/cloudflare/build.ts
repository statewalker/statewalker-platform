// The measured application's build (statewalker/statewalker-root#984): its archives, and the one
// Worker in cloudflare/<name>/.
//   node tests/cloudflare/build.ts <Worker name>

import { createHash } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { StoredArchive } from "@statewalker/core.host";
import { FACET_SPECIFIER } from "@statewalker/core.host.workerd";
import {
  appBuilder,
  buildFragmentArchive,
  buildSharedModules,
  RELEASE_SPECIFIERS,
} from "@statewalker/devkit.app.node";
import type { HostApp } from "@statewalker/devkit.app.node/hosts";
import { catalog } from "./catalog.ts";

export const root = new URL("./", import.meta.url).pathname;
export const PROBE = "org.example.probe";

const builder = appBuilder({
  root,
  catalog,
  fragmentFolder: () => root,
  runtimeRelease: { catalog: join(root, "catalog.ts") },
});

/** Writes the facets' shared modules, which the Worker's entry imports. */
async function writeShared(): Promise<void> {
  const shared = await buildSharedModules(
    [FACET_SPECIFIER, "@statewalker/core.sdk", "@statewalker/core.sdk/schema"],
    { from: root },
  );
  mkdirSync(join(root, "workerd"), { recursive: true });
  writeFileSync(join(root, "workerd", "shared-modules.json"), JSON.stringify(shared));
}

export const app: HostApp = {
  root,
  name: "sw-one-worker",
  catalog,
  ...builder,
  buildWorkerd: async (options) => {
    await writeShared();
    return builder.buildWorkerd(options);
  },
  buildCloudflare: async (prefix, options) => {
    await writeShared();
    return builder.buildCloudflare(prefix, options);
  },
};

const hash16 = (code: string) => createHash("sha256").update(code).digest("hex").slice(0, 16);

/** `archive` as the fragment `id`: another code, with every half's hash anew. */
export function renamed(archive: StoredArchive, id: string): StoredArchive {
  const { manifest } = archive;
  const files: StoredArchive["files"] = {};
  const halves = Object.fromEntries(
    Object.entries(manifest.halves).map(([name, half]) => {
      // the server half holds no id: a mark makes it a code of its own
      const code = `${String(archive.files[half.file]).replaceAll(manifest.id, id)}\n// ${id}\n`;
      const hash = hash16(code);
      const file = `${name}.${hash}.js`;
      files[file] = code;
      return [name, { ...half, file, hash }];
    }),
  ) as StoredArchive["manifest"]["halves"];
  return { manifest: { ...manifest, id, halves }, files };
}

/** The probe with its runtime half alone, as the fragment `id`. */
export function runtimeOnly(archive: StoredArchive, id: string): StoredArchive {
  const { server: _, ...halves } = archive.manifest.halves;
  const { bindings: __, ...manifest } = archive.manifest;
  return renamed({ manifest: { ...manifest, halves }, files: archive.files }, id);
}

/** The probe built alone as `version`. */
export async function buildProbe(version: "v1" | "v2"): Promise<StoredArchive> {
  const dir = join(root, "workerd", `probe-${version}`);
  rmSync(dir, { recursive: true, force: true });
  cpSync(join(root, "probe"), dir, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ ...pkg, version: `${version.slice(1)}.0.0` }),
  );
  const server = join(dir, "src", "server.ts");
  writeFileSync(
    server,
    readFileSync(server, "utf8").replace(
      'const VERSION = "compiled"',
      `const VERSION = "${version}"`,
    ),
  );
  const { manifest, dir: out } = await buildFragmentArchive(dir, { shared: RELEASE_SPECIFIERS });
  const files: StoredArchive["files"] = {};
  for (const half of Object.values(manifest.halves))
    files[half.file] = readFileSync(join(out, half.file), "utf8");
  return { manifest, files };
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const { folders } = await app.buildCloudflare(process.argv[2] ?? app.name, { devLogin: true });
  console.log(folders[0]);
}
