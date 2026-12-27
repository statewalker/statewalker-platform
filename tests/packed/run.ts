// A fragment outside the platform's workspace builds and boots from the packed first-publish set
// only (statewalker/statewalker-root#953, ADR packaging-and-first-publish decisions 1 and 9).
//
// 1. `pnpm pack` every public package of packages/ and fragments/ (their dist/ built first).
// 2. Copy fixture/ (a probe fragment and a probe application) to a folder outside the workspace and
//    install there the tarballs alone: every @statewalker package of the set is overridden to its
//    tarball, so no `workspace:` link and no package from npm stands in for one.
// 3. Build the application with @statewalker/devkit.app.node and boot it on Node (fixture/boot.ts).
// 4. The same, with the probe importing a private package, then a path outside a package's
//    published entries: both must fail.
//
// Usage: `node tests/packed/run.ts` from the repository's root, after `pnpm run build`.

import { execFileSync, spawnSync } from "node:child_process";
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dirname, "../..");
const work = mkdtempSync(join(tmpdir(), "statewalker-packed-"));
const tarballs = join(work, "tarballs");
const appDir = join(work, "app");

/** The public packages: every package of packages/ and fragments/ not marked private. */
const publicPackages = ["packages", "fragments"].flatMap((parent) =>
  readdirSync(join(ROOT, parent), { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(ROOT, parent, e.name, "package.json")))
    .map((e) => join(ROOT, parent, e.name))
    .filter((dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).private !== true),
);

console.log(`1. Packing ${publicPackages.length} public packages into ${tarballs}`);
const packed: Record<string, string> = {};
for (const dir of publicPackages) {
  const { name } = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  const out = execFileSync("pnpm", ["pack", "--json", "--pack-destination", tarballs], {
    cwd: dir,
    encoding: "utf8",
  });
  const filename = JSON.parse(out.slice(out.indexOf("{"))).filename as string;
  packed[name] = filename.startsWith("/") ? filename : join(tarballs, filename);
  console.log(`   ${name}`);
}
for (const need of [
  "@statewalker/core.sdk",
  "@statewalker/devkit.app.node",
  "@statewalker/system.l10n",
]) {
  if (!packed[need]) throw new Error(`${need} is not public: the probe needs it`);
}

console.log(`\n2. Installing the tarballs alone in ${appDir}`);
cpSync(join(import.meta.dirname, "fixture"), appDir, { recursive: true });
const tarball = (name: string) => `file:${packed[name]}`;
writeFileSync(
  join(appDir, "package.json"),
  JSON.stringify(
    {
      name: "packed-probe",
      private: true,
      type: "module",
      dependencies: Object.fromEntries(Object.keys(packed).map((n) => [n, tarball(n)])),
      // a dependency between the set's packages names a version npm may not have yet
      pnpm: { overrides: Object.fromEntries(Object.keys(packed).map((n) => [n, tarball(n)])) },
    },
    null,
    2,
  ),
);
// a folder of its own: never the platform's workspace, its lockfile or its catalogs
writeFileSync(join(appDir, "pnpm-workspace.yaml"), "packages: []\n");
execFileSync("pnpm", ["install", "--no-frozen-lockfile", "--config.confirmModulesPurge=false"], {
  cwd: appDir,
  stdio: "inherit",
});

/** Builds and boots the probe in its folder: whether it succeeded, and what it printed. */
function boot(label: string) {
  console.log(`\n3. ${label}`);
  const run = spawnSync(process.execPath, ["boot.ts"], { cwd: appDir, encoding: "utf8" });
  const output = `${run.stdout}${run.stderr}`;
  console.log(output.trim().replace(/^/gm, "   "));
  return { ok: run.status === 0, output };
}

const failures: string[] = [];

if (!boot("The probe builds and boots on Node").ok)
  failures.push("the probe did not build or boot");

const extra = join(appDir, "fragment/src/extra.ts");
// each: what the probe imports, its source, and what the failure must name (not any failure)
const refused: [string, string, RegExp][] = [
  [
    "a private package (@statewalker/fragment.hello, not in the published set)",
    'export { ID as EXTRA } from "@statewalker/fragment.hello/api";\n',
    /@statewalker\/fragment\.hello/,
  ],
  [
    "a path outside core.sdk's published entries (its src/, which the tarball ships)",
    'export { declare as EXTRA } from "@statewalker/core.sdk/src/index.ts";\n',
    /\.\/src\/index\.ts.*(not defined by "exports"|not exported)|ERR_PACKAGE_PATH_NOT_EXPORTED/,
  ],
];
for (const [what, source, reason] of refused) {
  writeFileSync(extra, source);
  const { ok, output } = boot(`The probe importing ${what} must fail`);
  if (ok) failures.push(`the probe built and booted importing ${what}`);
  else if (!reason.test(output)) failures.push(`importing ${what} failed for another reason`);
}

if (failures.length > 0) {
  console.error(`\nFAILED:\n${failures.map((f) => `- ${f}`).join("\n")}\n(left in ${work})`);
  process.exit(1);
}
console.log("\nThe packed set builds and boots a fragment from outside the workspace.");
