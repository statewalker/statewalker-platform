#!/usr/bin/env node
// Vendors CellB, @statewalker/cellb, packed at a commit of cellb.dev (vendor/cellb/README.md),
// until its next release is on npm (releases are postponed; statewalker/statewalker-root#879 needs
// cellb.dev#494, workerd's Workflows engine in CellB):
//
//   node scripts/vendor-cellb.mjs <commit>     # a full commit id of cellb.dev
//
// It clones cellb.dev at the commit into a temporary folder, installs what the package needs,
// builds it (its scripts/build.mjs) and packs it (`pnpm pack`, which writes its catalog:
// dependencies as npm ranges and its publishConfig exports), then replaces the tarball in
// vendor/cellb/ by `cellb-<version>-<commit, 7>.tgz`, points the root package.json's
// `pnpm.overrides` at it, writes the commit into the folder's README and runs `pnpm install`.
// Nothing is published.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const VENDOR = join(ROOT, "vendor", "cellb");
const REPOSITORY = "https://github.com/statewalker/cellb.dev";
const PACKAGE = "@statewalker/cellb";

const commit = process.argv[2] ?? "";
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error("usage: node scripts/vendor-cellb.mjs <full commit id of cellb.dev>");
  process.exit(1);
}

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "1", PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });

const work = mkdtempSync(join(tmpdir(), "vendor-cellb-"));
try {
  const repo = join(work, "cellb.dev");
  run("git", ["init", "-q", repo]);
  run("git", ["fetch", "-q", "--depth", "1", REPOSITORY, commit], repo);
  run("git", ["checkout", "-q", "FETCH_HEAD"], repo);
  run("pnpm", ["install", "--frozen-lockfile", "--filter", `${PACKAGE}...`], repo);
  const pkg = join(repo, "packages", "cellb");
  run("pnpm", ["run", "build"], pkg);
  run("pnpm", ["pack", "--pack-destination", work], pkg);

  const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  const packed = readdirSync(work).find((f) => f.endsWith(".tgz"));
  if (!packed) throw new Error("pnpm pack wrote no tarball");
  const name = `cellb-${version}-${commit.slice(0, 7)}.tgz`;
  for (const old of readdirSync(VENDOR).filter((f) => f.endsWith(".tgz")))
    rmSync(join(VENDOR, old));
  renameSync(join(work, packed), join(VENDOR, name));

  // the root's override installs it in the catalog entry's place
  const manifestPath = join(ROOT, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.pnpm.overrides[PACKAGE] = `file:vendor/cellb/${name}`;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // the README names the tarball and the commit
  const readmePath = join(VENDOR, "README.md");
  const readme = readFileSync(readmePath, "utf8")
    .replace(/`cellb-[^`]+\.tgz`/, `\`${name}\``)
    .replace(/at commit\s+`[0-9a-f]{40}`/, `at commit\n\`${commit}\``);
  writeFileSync(readmePath, readme);

  run("pnpm", ["install", "--no-frozen-lockfile"], ROOT);
  console.log(`vendored ${PACKAGE} ${version} at cellb.dev ${commit}: ${name}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
