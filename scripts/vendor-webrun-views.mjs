#!/usr/bin/env node
// Vendors the views layer, @statewalker/webrun-views and @statewalker/webrun-views-react, packed at
// one commit of webrun-views (vendor/webrun-views/README.md), until their next releases are on
// npm (releases are postponed; statewalker/webrun-views#25, statewalker/statewalker-root#906):
//
//   node scripts/vendor-webrun-views.mjs <commit>     # a full commit id of webrun-views
//
// It clones webrun-views at the commit into a temporary folder, installs what the two packages
// need, builds them (tsdown) and packs them (`pnpm pack`, which writes their workspace: and
// catalog: dependencies as npm ranges), then replaces the tarballs in vendor/webrun-views/ by
// `<name>-<version>-<commit, 7>.tgz`, points the root package.json's `pnpm.overrides` at them,
// writes the commit into the folder's README and runs `pnpm install`. Nothing is published.

import { execFileSync } from "node:child_process";
import { mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "..");
const VENDOR = join(ROOT, "vendor", "webrun-views");
const REPOSITORY = "https://github.com/statewalker/webrun-views";
/** The packages, by their folder in webrun-views' packages/. */
const PACKAGES = {
  "webrun-views": "@statewalker/webrun-views",
  "webrun-views-react": "@statewalker/webrun-views-react",
};

const commit = process.argv[2] ?? "";
if (!/^[0-9a-f]{40}$/.test(commit)) {
  console.error("usage: node scripts/vendor-webrun-views.mjs <full commit id of webrun-views>");
  process.exit(1);
}

const run = (cmd, args, cwd) =>
  execFileSync(cmd, args, {
    cwd,
    stdio: "inherit",
    env: { ...process.env, CI: "1", PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1" },
  });

const work = mkdtempSync(join(tmpdir(), "vendor-webrun-views-"));
try {
  const repo = join(work, "webrun-views");
  run("git", ["init", "-q", repo]);
  run("git", ["fetch", "-q", "--depth", "1", REPOSITORY, commit], repo);
  run("git", ["checkout", "-q", "FETCH_HEAD"], repo);
  run(
    "pnpm",
    [
      "install",
      "--frozen-lockfile",
      ...Object.values(PACKAGES).flatMap((p) => ["--filter", `${p}...`]),
    ],
    repo,
  );
  const out = join(work, "packed");
  const names = {};
  // the core first: the renderer's build reads its types
  for (const [folder, pkgName] of Object.entries(PACKAGES)) {
    const pkg = join(repo, "packages", folder);
    run("pnpm", ["exec", "tsdown"], pkg);
    run("pnpm", ["pack", "--pack-destination", out], pkg);
    const { version } = JSON.parse(readFileSync(join(pkg, "package.json"), "utf8"));
    const packed = readdirSync(out).find((f) => f.startsWith(`statewalker-${folder}-${version}`));
    if (!packed) throw new Error(`pnpm pack wrote no tarball for ${pkgName}`);
    names[pkgName] = `${folder}-${version}-${commit.slice(0, 7)}.tgz`;
    renameSync(join(out, packed), join(work, names[pkgName]));
  }
  for (const old of readdirSync(VENDOR).filter((f) => f.endsWith(".tgz")))
    rmSync(join(VENDOR, old));
  for (const name of Object.values(names)) renameSync(join(work, name), join(VENDOR, name));

  // the root's overrides install them in the catalog entries' place
  const manifestPath = join(ROOT, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const [pkgName, name] of Object.entries(names))
    manifest.pnpm.overrides[pkgName] = `file:vendor/webrun-views/${name}`;
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);

  // the README names the tarballs and the commit
  const readmePath = join(VENDOR, "README.md");
  let readme = readFileSync(readmePath, "utf8").replace(
    /at commit\s+`[0-9a-f]{40}`/,
    `at commit\n\`${commit}\``,
  );
  for (const [folder, pkgName] of Object.entries(PACKAGES))
    readme = readme.replace(new RegExp(`\`${folder}-\\d[^\`]*\\.tgz\``), `\`${names[pkgName]}\``);
  writeFileSync(readmePath, readme);

  run("pnpm", ["install", "--no-frozen-lockfile"], ROOT);
  console.log(`vendored webrun-views at ${commit}: ${Object.values(names).join(", ")}`);
} finally {
  rmSync(work, { recursive: true, force: true });
}
