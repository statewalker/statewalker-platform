#!/usr/bin/env node
// Vendors statewalker-fsm's engine, @statewalker/fsm.process, packed at a commit of statewalker-fsm
// (statewalker/statewalker-root#785; vendor/statewalker-fsm/README.md), until its first release
// is on npm (statewalker/statewalker-root#669):
//
//   node scripts/vendor-fsm-engine.mjs <commit>     # a full commit id of statewalker-fsm
//
// It clones statewalker-fsm at the commit into a temporary folder, installs what fsm.process needs,
// builds it (tsdown) and packs it (`pnpm pack`, which writes its workspace: and catalog:
// dependencies as npm ranges), then replaces the tarball in vendor/statewalker-fsm/ by
// `fsm.process-<version>-<commit, 7>.tgz`, points the root package.json's `pnpm.overrides` at it,
// writes the commit into the folder's README and runs `pnpm install`. Nothing is published.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const VENDOR = join(ROOT, "vendor", "statewalker-fsm");
const REPOSITORY = "https://github.com/statewalker/statewalker-fsm";
const PACKAGE = "@statewalker/fsm.process";

const commit = process.argv[2] ?? "";
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error("usage: node scripts/vendor-fsm-engine.mjs <full commit id of statewalker-fsm>");
  process.exit(1);
}

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "1", PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });

const work = mkdtempSync(join(tmpdir(), "vendor-fsm-"));
try {
  const fsm = join(work, "statewalker-fsm");
  run("git", ["init", "-q", fsm]);
  run("git", ["fetch", "-q", "--depth", "1", REPOSITORY, commit], fsm);
  run("git", ["checkout", "-q", "FETCH_HEAD"], fsm);
  run("pnpm", ["install", "--frozen-lockfile", "--filter", `${PACKAGE}...`], fsm);
  const pkg = join(fsm, "packages", "fsm.process");
  run("pnpm", ["exec", "tsdown"], pkg);
  run("pnpm", ["pack", "--pack-destination", work], pkg);

  const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
  const packed = readdirSync(work).find((f) => f.endsWith(".tgz"));
  if (!packed) throw new Error("pnpm pack wrote no tarball");
  const name = `fsm.process-${version}-${commit.slice(0, 7)}.tgz`;
  for (const old of readdirSync(VENDOR).filter((f) => f.endsWith(".tgz")))
    rmSync(join(VENDOR, old));
  renameSync(join(work, packed), join(VENDOR, name));

  // the root's override installs it in the catalog entry's place
  const manifestPath = join(ROOT, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  manifest.pnpm.overrides[PACKAGE] = `file:vendor/statewalker-fsm/${name}`;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // the README names the tarball and the commit
  const readmePath = join(VENDOR, "README.md");
  const readme = readFileSync(readmePath, "utf8")
    .replace(/`fsm\.process-[^`]+\.tgz`/, `\`${name}\``)
    .replace(/at commit\s+`[0-9a-f]{40}`/, `at commit\n\`${commit}\``);
  writeFileSync(readmePath, readme);

  run("pnpm", ["install", "--no-frozen-lockfile"], ROOT);
  console.log(`vendored ${PACKAGE} ${version} at statewalker-fsm ${commit}: ${name}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
