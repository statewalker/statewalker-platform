#!/usr/bin/env node
// Vendors a package of another StateWalker repository that is not on npm yet, packed at a commit
// (vendor/<repository>/README.md says why each one is there):
//
//   node scripts/vendor.mjs <package> <commit>     # @statewalker/fsm.process, a full commit id
//
// It clones the repository at the commit into a temporary folder, installs what the package needs,
// builds it (tsdown) and packs it (`pnpm pack`, which writes its workspace: and catalog:
// dependencies as npm ranges), then replaces the package's tarball in vendor/<repository>/ by
// `<package>-<version>-<commit, 7>.tgz`, points the root package.json's `pnpm.overrides` at it,
// writes the commit into the folder's README and runs `pnpm install`. Nothing is published.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
/** The packages vendored, and the repository each comes from. */
const PACKAGES = {
  "@statewalker/fsm.process": "statewalker-fsm",
  "@statewalker/indexer-model2vec": "statewalker-search",
};

const [name = "", commit = ""] = process.argv.slice(2);
const repository = PACKAGES[name];
if (!repository || !/^[0-9a-f]{40}$/.test(commit)) {
  console.error(
    `usage: node scripts/vendor.mjs <package> <full commit id>\npackages: ${Object.keys(PACKAGES).join(", ")}`,
  );
  process.exit(1);
}
const vendor = join(ROOT, "vendor", repository);
const folder = name.slice("@statewalker/".length);

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "1", PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });

const work = mkdtempSync(join(tmpdir(), "vendor-"));
try {
  const clone = join(work, repository);
  run("git", ["init", "-q", clone]);
  const url = `https://github.com/statewalker/${repository}`;
  run("git", ["fetch", "-q", "--depth", "1", url, commit], clone);
  run("git", ["checkout", "-q", "FETCH_HEAD"], clone);
  run("pnpm", ["install", "--frozen-lockfile", "--filter", `${name}...`], clone);
  // its dependencies in that repository first: their types are read from what they build
  run("pnpm", ["--filter", `${name}...`, "exec", "tsdown"], clone);
  const pkg = join(clone, "packages", folder);
  run("pnpm", ["pack", "--pack-destination", work], pkg);

  const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  const packed = readdirSync(work).find((f) => f.endsWith(".tgz"));
  if (!packed) throw new Error("pnpm pack wrote no tarball");
  const tarball = `${folder}-${version}-${commit.slice(0, 7)}.tgz`;
  for (const old of readdirSync(vendor))
    if (old.startsWith(`${folder}-`) && old.endsWith(".tgz")) rmSync(join(vendor, old));
  renameSync(join(work, packed), join(vendor, tarball));

  // the root's override installs it in the catalog entry's place
  const manifestPath = join(ROOT, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.pnpm.overrides[name] = `file:vendor/${repository}/${tarball}`;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // the README names the tarball and the commit
  const readmePath = join(vendor, "README.md");
  const old = new RegExp(`\`${folder.replace(".", "\\.")}-[^\`]+\\.tgz\``);
  const readme = readFileSync(readmePath, "utf8")
    .replace(old, `\`${tarball}\``)
    .replace(/at commit\s+`[0-9a-f]{40}`/, `at commit\n\`${commit}\``);
  writeFileSync(readmePath, readme);

  run("pnpm", ["install", "--no-frozen-lockfile"], ROOT);
  console.log(`vendored ${name} ${version} at ${repository} ${commit}: ${tarball}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
