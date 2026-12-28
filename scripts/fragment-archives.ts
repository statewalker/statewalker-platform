// Builds every fragment of fragments/ alone into an archive, against one shared-modules map
// (statewalker/statewalker-root#979; @statewalker/devkit.app.node `buildRepositoryArchives`):
// each archive in its fragment's dist/archive/, the map in dist/archives/shared.json. Prints each
// archive's halves and sizes; exits 1 if any fragment fails. Translation sidecars (`*.l10n`) are
// not archives of their own.
//
//   pnpm run archives
import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { buildRepositoryArchives } from "../packages/devkit.app.node/src/archive.js";

const root = resolve(import.meta.dirname, "..");
/** The fragment folders that are archives: every fragment but the translation sidecars. */
export const archiveFolders = () =>
  readdirSync(join(root, "fragments"))
    .filter((d) => !d.endsWith(".l10n") && existsSync(join(root, "fragments", d, "src/index.ts")))
    .map((d) => join(root, "fragments", d));

if (import.meta.main) await main();

async function main() {
  const { shared, archives, failures } = await buildRepositoryArchives(archiveFolders());
  mkdirSync(join(root, "dist", "archives"), { recursive: true });
  writeFileSync(join(root, "dist", "archives", "shared.json"), JSON.stringify(shared));
  const kib = (n: number) => `${(n / 1024).toFixed(0)} KiB`;
  console.log(
    `shared modules: ${shared.specifiers.length} specifiers, ${kib(shared.bytes)}, hash ${shared.hash}`,
  );
  for (const a of archives) {
    const size = (f?: string) => (f ? kib(statSync(join(a.dir, f)).size) : "–");
    const { runtime, server, client } = a.manifest.halves;
    const own = server && server.file !== runtime.file;
    console.log(
      `${a.manifest.id}@${a.manifest.version}: runtime ${size(runtime.file)}, server ${own ? size(server.file) : server ? "in runtime" : "–"}, client ${size(client?.file)}`,
    );
  }
  for (const f of failures) console.error(`FAILED ${f.folder}: ${f.error}`);
  process.exit(failures.length ? 1 : 0);
}
