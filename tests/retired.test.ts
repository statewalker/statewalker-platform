// Packages and apps the platform model replaced and that were deleted, never published
// (statewalker-root#760; R7 of subjects/platform/research/platform-package-inventory.md): their
// folders stay gone and no package of the workspace names them again.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const PARENTS = ["packages", "packages-react", "packages-attic", "fragments", "apps"];

/** apps/files, replaced by apps/platform-model's filesApp, and the packages only it used
 * (statewalker-root#827). */
const DELETED: Record<string, string> = {
  "apps/files": "@statewalker/files.app",
  "packages/files.core": "@statewalker/files.core",
  "packages-react/files.view.react": "@statewalker/files.view.react",
  "packages-react/file-editor.view.react": "@statewalker/file-editor.view.react",
};

const manifests = () =>
  PARENTS.flatMap((parent) =>
    existsSync(join(ROOT, parent))
      ? readdirSync(join(ROOT, parent), { withFileTypes: true })
          .filter((e) => e.isDirectory() && existsSync(join(ROOT, parent, e.name, "package.json")))
          .map((e) => ({
            dir: `${parent}/${e.name}`,
            json: JSON.parse(readFileSync(join(ROOT, parent, e.name, "package.json"), "utf8")),
          }))
      : [],
  );

describe("deleted packages and apps", () => {
  // a clone that had them may keep their ignored node_modules/ and dist/: no source is left
  it.each(Object.keys(DELETED))("%s is gone", (dir) => {
    const left = existsSync(join(ROOT, dir))
      ? readdirSync(join(ROOT, dir)).filter((e) => !["node_modules", "dist"].includes(e))
      : [];
    expect(left).toEqual([]);
  });

  it("no package is named as one of them or depends on one", () => {
    const names = new Set(Object.values(DELETED));
    const offenders = manifests().flatMap(({ dir, json }) => [
      ...(names.has(json.name) ? [`${dir} is ${json.name}`] : []),
      ...["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap(
        (field) =>
          Object.keys(json[field] ?? {})
            .filter((name) => names.has(name))
            .map((name) => `${dir} ${field}: ${name}`),
      ),
    ]);
    expect(offenders).toEqual([]);
  });

  it("no changeset names one of them", () => {
    const names = Object.values(DELETED);
    const offenders = readdirSync(join(ROOT, ".changeset"))
      .filter((f) => f.endsWith(".md"))
      .filter((f) =>
        names.some((n) => readFileSync(join(ROOT, ".changeset", f), "utf8").includes(`"${n}"`)),
      );
    expect(offenders).toEqual([]);
  });
});
