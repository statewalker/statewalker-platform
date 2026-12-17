// `packages-attic/` holds published packages the platform does not use. They are kept for other
// projects that install them from npm, and leave by moving to their users or by deprecation; the
// core folders must not come to depend on them, or the attic could never be emptied.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const CORE = ["packages", "packages-react", "fragments", "apps"];

// The old line's published packages that apps/platform-model replaced, moved here once the old apps
// went (statewalker-root#760, R4 and R5): attic packages and outside projects still depend on them.
const RETIRED_OLD_LINE = ["platform.core", "platform.browser", "workspace.core"];

function manifests(
  parent: string,
): { dir: string; json: Record<string, Record<string, string>> }[] {
  const full = join(ROOT, parent);
  if (!existsSync(full)) return [];
  return readdirSync(full, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(full, e.name, "package.json")))
    .map((e) => ({
      dir: `${parent}/${e.name}`,
      json: JSON.parse(readFileSync(join(full, e.name, "package.json"), "utf8")),
    }));
}

describe("packages-attic", () => {
  it("holds packages", () => {
    expect(manifests("packages-attic").length).toBeGreaterThan(0);
  });

  it("no core package depends on an attic package", () => {
    const attic = new Set(manifests("packages-attic").map((m) => m.json.name as unknown as string));
    const offenders = CORE.flatMap(manifests).flatMap(({ dir, json }) =>
      ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap((f) =>
        Object.keys(json[f] ?? {})
          .filter((name) => attic.has(name))
          .map((name) => `${dir} → ${name}`),
      ),
    );
    expect(offenders).toEqual([]);
  });

  it("holds the old line's published packages", () => {
    const here = new Set(manifests("packages-attic").map((m) => m.dir));
    const missing = RETIRED_OLD_LINE.filter((name) => !here.has(`packages-attic/${name}`));
    expect(missing).toEqual([]);
  });

  it("each attic package's npm metadata points at its folder", () => {
    const wrong = manifests("packages-attic").flatMap(({ dir, json }) => {
      const meta = json as unknown as {
        homepage?: string;
        repository?: { directory?: string };
      };
      const problems: string[] = [];
      if (meta.repository?.directory !== undefined && meta.repository.directory !== dir) {
        problems.push(`${dir}: repository.directory is ${meta.repository.directory}`);
      }
      if (meta.homepage?.includes("/tree/main/") && !meta.homepage.includes(`/tree/main/${dir}`)) {
        problems.push(`${dir}: homepage is ${meta.homepage}`);
      }
      return problems;
    });
    expect(wrong).toEqual([]);
  });
});
