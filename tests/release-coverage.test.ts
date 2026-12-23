// Every public package must reach npm: it has to be a workspace package (pnpm-workspace.yaml's
// `packages` globs) and be packed by the `pack` job of .github/workflows/ci.yml, whose loop walks
// directory globs (`for dir in packages/*/ ...`). A package in a directory neither names is built
// and tested but never released. These tests read both files and check every package directory.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

/** Directory globs of the form `<dir>/*` (the only form this repository uses), as `<dir>`. */
function parents(globs: string[]): string[] {
  return globs.map((glob) => {
    const match = /^([\w.-]+)\/\*\/?$/.exec(glob);
    if (!match?.[1]) throw new Error(`unexpected glob ${glob}`);
    return match[1];
  });
}

function workspaceGlobs(): string[] {
  const yaml = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
  const block = /^packages:\n((?:\s+-.*\n)+)/m.exec(yaml)?.[1] ?? "";
  return [...block.matchAll(/-\s*"?([^"\n]+)"?/g)].map((m) => (m[1] ?? "").trim());
}

function packGlobs(): string[] {
  const ci = readFileSync(join(ROOT, ".github", "workflows", "ci.yml"), "utf8");
  const loop = /for dir in ([^;]+); do/.exec(ci)?.[1];
  if (!loop) throw new Error("no `for dir in ...; do` loop in ci.yml");
  return loop.trim().split(/\s+/);
}

/** The core packages and the application shell: one version (a changesets `fixed` group). */
const CORE_SET = [
  "packages/core.host",
  "packages/core.host.browser",
  "packages/core.host.node",
  "packages/core.host.workerd",
  "packages/core.sdk",
  "packages/core.shell.browser",
  "packages/core.ui.view-shadcn",
  "packages/devkit.app.node",
];

/** The published fragments, each on its own version. */
const FRAGMENTS = [
  "fragments/system.agents",
  "fragments/system.explorer",
  "fragments/system.files",
  "fragments/system.jobs",
  "fragments/system.l10n",
  "fragments/system.s3",
  "fragments/system.workbench",
];

type Manifest = {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

const manifest = (dir: string): Manifest =>
  JSON.parse(readFileSync(join(ROOT, dir, "package.json"), "utf8"));

/** The packages in the directories that may hold publishable ones. */
function packageDirs(): string[] {
  const dirs: string[] = [];
  for (const parent of ["packages", "fragments"]) {
    const full = join(ROOT, parent);
    if (!existsSync(full)) continue;
    for (const entry of readdirSync(full, { withFileTypes: true })) {
      if (!entry.isDirectory() || !existsSync(join(full, entry.name, "package.json"))) continue;
      dirs.push(`${parent}/${entry.name}`);
    }
  }
  return dirs;
}

const publicPackageDirs = () => packageDirs().filter((dir) => manifest(dir).private !== true);

describe("release coverage", () => {
  // The decided set (ADR packaging-and-first-publish 6, statewalker/statewalker-root#952). A package
  // joins it by a decision, so publishing one by mistake fails here. core.ui.view-shadcn was
  // published as ui.view.shadcn up to 0.1.5.
  it("the public packages are the decided set", () => {
    expect(publicPackageDirs().sort()).toEqual([...CORE_SET, ...FRAGMENTS].sort());
  });

  it("the core set is one changesets fixed group", () => {
    const { fixed } = JSON.parse(readFileSync(join(ROOT, ".changeset", "config.json"), "utf8")) as {
      fixed: string[][];
    };
    expect(fixed.map((group) => [...group].sort())).toEqual([
      CORE_SET.map((dir) => manifest(dir).name).sort(),
    ]);
  });

  // A private package is never on npm, so a public one that needs it cannot be installed.
  it("no public package depends on a private one", () => {
    const workspace = new Map(packageDirs().map((dir) => [manifest(dir).name, manifest(dir)]));
    const wrong = publicPackageDirs().flatMap((dir) => {
      const m = manifest(dir);
      const deps = { ...m.dependencies, ...m.peerDependencies, ...m.optionalDependencies };
      return Object.keys(deps)
        .filter((dep) => workspace.get(dep)?.private === true)
        .map((dep) => `${m.name} -> ${dep}`);
    });
    expect(wrong).toEqual([]);
  });

  // A wider range than webrun-views-react's own lets npm accept a React it then refuses to install
  // the package with (statewalker/statewalker-platform#626).
  it("the React peer range is the one webrun-views-react accepts", () => {
    const yaml = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
    const peers = /^ {2}peers:\n((?: {4}.*\n)+)/m.exec(yaml)?.[1] ?? "";
    const range = (name: string) =>
      new RegExp(`^ {4}"${name}": "?([^"\\n]+)"?$`, "m").exec(peers)?.[1];
    const viewsReact = manifest(
      "packages/core.shell.browser/node_modules/@statewalker/webrun-views-react",
    );
    const accepted = viewsReact.peerDependencies?.react;
    expect(accepted).toBeDefined();
    expect({ react: range("react"), "react-dom": range("react-dom") }).toEqual({
      react: accepted,
      "react-dom": accepted,
    });
  });

  // `changeset version` refuses a changeset that names both kinds, and never consumes one that names
  // private packages only (`privatePackages.version` is false): it would stay pending, and ci.yml
  // publishes only when no changeset is (statewalker/statewalker-platform#574).
  it("no changeset names a private package, or one that does not exist", () => {
    const isPublic = new Set(publicPackageDirs().map((dir) => manifest(dir).name));
    const wrong = readdirSync(join(ROOT, ".changeset"))
      .filter((file) => file.endsWith(".md") && file !== "README.md")
      .flatMap((file) => {
        const text = readFileSync(join(ROOT, ".changeset", file), "utf8");
        const front = /^---\n([\s\S]*?)---/.exec(text)?.[1] ?? "";
        return [...front.matchAll(/^["']?(@[^"':]+)["']?:/gm)]
          .filter((m) => !isPublic.has(m[1] ?? ""))
          .map((m) => `${file}: ${m[1]}`);
      });
    expect(wrong).toEqual([]);
  });

  it("every public package is a workspace package", () => {
    const covered = parents(workspaceGlobs());
    const missing = publicPackageDirs().filter((d) => !covered.includes(d.split("/")[0] ?? ""));
    expect(missing).toEqual([]);
  });

  it("every public package is packed by ci.yml's pack job", () => {
    const covered = parents(packGlobs());
    const missing = publicPackageDirs().filter((d) => !covered.includes(d.split("/")[0] ?? ""));
    expect(missing).toEqual([]);
  });
});
