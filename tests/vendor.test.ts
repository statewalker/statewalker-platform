// The vendored packages (vendor/): statewalker-fsm's engine, packed at a commit until its first
// release (vendor/statewalker-fsm/README.md, statewalker/statewalker-root#785), CellB and the views
// layer (vendor/cellb/, vendor/webrun-views/), each packed at a commit until its next release. A package takes it
// through the catalog, and the root's `pnpm.overrides` points it at the tarball. Only private
// packages may depend on it, directly or through a workspace package: a published package would
// name a version that is not on npm.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");

type Manifest = {
  name: string;
  private?: boolean;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
};

/** Every workspace package's manifest, by name. */
function manifests(): Map<string, Manifest> {
  const all = new Map<string, Manifest>();
  for (const parent of ["packages", "packages-react", "fragments", "apps"]) {
    for (const entry of readdirSync(join(ROOT, parent), { withFileTypes: true })) {
      const file = join(ROOT, parent, entry.name, "package.json");
      if (!entry.isDirectory() || !existsSync(file)) continue;
      const m = JSON.parse(readFileSync(file, "utf8")) as Manifest;
      all.set(m.name, m);
    }
  }
  return all;
}

const runtimeDeps = (m: Manifest) => ({
  ...m.dependencies,
  ...m.peerDependencies,
  ...m.optionalDependencies,
});

/** The root's overrides: package -> what pnpm installs in its place. */
const overrides = (): Record<string, string> =>
  JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8")).pnpm?.overrides ?? {};

/** The packages the root's overrides take from vendor/. */
const vendored = () =>
  Object.entries(overrides())
    .filter(([, spec]) => spec.startsWith("file:vendor/"))
    .map(([name]) => name);

/** The packages depending on a vendored package, and every workspace package depending on them. */
function reachingVendor(all: Map<string, Manifest>): Set<string> {
  const reached = new Set<string>();
  const names = vendored();
  for (const m of all.values())
    if (Object.keys(runtimeDeps(m)).some((dep) => names.includes(dep))) reached.add(m.name);
  let grew = true;
  while (grew) {
    grew = false;
    for (const m of all.values())
      if (!reached.has(m.name) && Object.keys(runtimeDeps(m)).some((d) => reached.has(d))) {
        reached.add(m.name);
        grew = true;
      }
  }
  return reached;
}

describe("vendored packages", () => {
  it("the FSM process fragment takes statewalker-fsm's engine from the vendored tarball", () => {
    const fragment = manifests().get("@statewalker/fragment.fsm-process");
    expect(fragment?.dependencies?.["@statewalker/fsm.process"]).toBe("catalog:");
    const spec = overrides()["@statewalker/fsm.process"] ?? "";
    expect(spec).toMatch(/^file:vendor\/statewalker-fsm\/.+\.tgz$/);
    expect(existsSync(join(ROOT, spec.slice("file:".length)))).toBe(true);
  });

  it("the README names the commit the tarball's name carries", () => {
    const spec = overrides()["@statewalker/fsm.process"] ?? "";
    const short = /-([0-9a-f]{7})\.tgz$/.exec(spec)?.[1];
    const readme = readFileSync(join(ROOT, "vendor/statewalker-fsm/README.md"), "utf8");
    const commit = /at commit\s+`([0-9a-f]{40})`/.exec(readme)?.[1];
    expect(short).toBeDefined();
    expect(commit?.slice(0, 7)).toBe(short);
    expect(readme).toContain(`\`${spec.split("/").pop()}\``);
  });

  it("the views layer takes both its packages from tarballs packed at one webrun-views commit", () => {
    const readme = readFileSync(join(ROOT, "vendor/webrun-views/README.md"), "utf8");
    const commit = /at commit\s+`([0-9a-f]{40})`/.exec(readme)?.[1];
    expect(commit).toBeDefined();
    for (const name of ["webrun-views", "webrun-views-react"]) {
      const spec = overrides()[`@statewalker/${name}`] ?? "";
      expect(spec).toMatch(new RegExp(`^file:vendor/webrun-views/${name}-\\d[^/]*\\.tgz$`));
      expect(existsSync(join(ROOT, spec.slice("file:".length)))).toBe(true);
      expect(spec.endsWith(`-${commit?.slice(0, 7)}.tgz`)).toBe(true);
      expect(readme).toContain(`\`${spec.split("/").pop()}\``);
    }
  });

  it("no published package depends on one, directly or through another package", () => {
    const all = manifests();
    const reached = [...reachingVendor(all)];
    expect(reached).toContain("@statewalker/fragment.fsm-process");
    expect(reached.filter((name) => all.get(name)?.private !== true)).toEqual([]);
  });
});
