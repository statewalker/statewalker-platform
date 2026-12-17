// The workbench client types a view uses (`ViewPanel` and friends) come from one shared module,
// `@statewalker/client.core`, the platform client API the shell's import map shares (statewalker-root
// ADR 2026-11-18-react-only-shell-with-shared-modules, statewalker-root#624): no fragment of any
// app declares its own copy, the built client bundles leave the module external, and its types
// stay those system.workbench gives a view (checked by the compiler, below).
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import type {
  ContextValue,
  ListViewsResult,
  OpenView,
  ViewPanel,
  ViewProps,
} from "@statewalker/client.core";
import type {
  ContextValue as WorkbenchContextValue,
  OpenView as WorkbenchOpenView,
  ViewPanel as WorkbenchViewPanel,
} from "@statewalker/system-legacy.workbench";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const APPS = resolve(ROOT, "..");
const SHARED = "@statewalker/client.core";

/** The workbench client types fragments used to copy by shape. */
const TYPES = ["ViewPanel", "ViewProps", "ListViewsResult", "OpenView", "ContextValue"];

function filesUnder(dir: string, accept: (path: string) => boolean): string[] {
  const found: string[] = [];
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name === "dist") continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) found.push(...filesUnder(path, accept));
    else if (accept(path)) found.push(path);
  }
  return found;
}

const fragmentSources = (): string[] =>
  readdirSync(APPS)
    .map((app) => join(APPS, app, "fragments"))
    .filter((dir) => existsSync(dir))
    .flatMap((dir) => filesUnder(dir, (path) => /\.(ts|tsx|mts)$/.test(path)));

describe("the workbench client types", () => {
  it("are declared by no fragment of any app", () => {
    const sources = fragmentSources();
    expect(sources.length).toBeGreaterThan(0);
    const copies: string[] = [];
    const declaration = new RegExp(
      `\\b(?:interface|type|class)\\s+(${TYPES.join("|")})\\b(?!\\s*,)`,
      "g",
    );
    for (const path of sources) {
      const text = readFileSync(path, "utf8");
      for (const match of text.matchAll(declaration)) {
        // `import { type ViewPanel }` names a type; a declaration is `interface X` / `type X =`.
        const after = text.slice(match.index + match[0].length).trimStart();
        if (match[0].startsWith("type") && !after.startsWith("=") && !after.startsWith("<"))
          continue;
        copies.push(`${relative(APPS, path)}: ${match[1]}`);
      }
    }
    expect(copies).toEqual([]);
  });

  it("are imported only from the shared module", () => {
    const strays: string[] = [];
    const imports = /import\s+(?:type\s+)?\{([^}]*)\}\s+from\s+"([^"]+)"/g;
    for (const path of fragmentSources()) {
      for (const [, names = "", from] of readFileSync(path, "utf8").matchAll(imports)) {
        const named = names
          .split(",")
          .map(
            (name) =>
              name
                .trim()
                .replace(/^type\s+/, "")
                .split(/\s+as\s+/)[0],
          )
          .filter((name): name is string => !!name && TYPES.includes(name));
        if (named.length > 0 && from !== SHARED) {
          strays.push(`${relative(APPS, path)}: ${named.join(", ")} from ${from}`);
        }
      }
    }
    expect(strays).toEqual([]);
  });

  it("come from a module every app shares through its import map", () => {
    for (const app of ["files", "notes", "assistant"]) {
      const platform = JSON.parse(readFileSync(join(APPS, app, "platform.json"), "utf8"));
      expect(Object.keys(platform.shared), app).toContain(SHARED);
    }
  });
});

describe("the built fragment bundles", () => {
  const ARCHIVES = join(ROOT, "dist", "archives");

  it("leave the shared client API external", () => {
    if (!existsSync(ARCHIVES)) {
      throw new Error(`no build at ${ARCHIVES}: run \`pnpm run build\` in apps/files first`);
    }
    const bundles = filesUnder(ARCHIVES, (path) => /[\\/]client[\\/].*\.js$/.test(path));
    expect(bundles.length).toBeGreaterThan(0);
    let importing = 0;
    for (const path of bundles) {
      const code = readFileSync(path, "utf8");
      if (/from\s*["']@statewalker\/client\.core["']/.test(code)) importing++;
      // The module's own code (its error class and its not-installed refusal) is never bundled.
      expect(code, relative(ROOT, path)).not.toMatch(/class ClientApiError\b/);
      expect(code, relative(ROOT, path)).not.toMatch(
        /the platform.s client API \(or the part asked for\) is not installed/,
      );
      // Nor is the workbench, which a fragment reaches only through the bus and the shared types.
      expect(code, relative(ROOT, path)).not.toMatch(/["']@statewalker\/system\.workbench/);
    }
    expect(importing).toBeGreaterThan(0);
  });
});

// The shared types are the workbench's own, both ways: a drift fails the type check
// (`tsc --noEmit -p .`). system.workbench cannot import client.core yet (no dependency), so the
// app, which has both, holds the check.
type Same<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2 ? true : false;
const sameTypes: [
  Same<ViewPanel, WorkbenchViewPanel>,
  Same<OpenView, WorkbenchOpenView>,
  Same<ContextValue, WorkbenchContextValue>,
  Same<ViewProps, { readonly panel: WorkbenchViewPanel }>,
  Same<ListViewsResult["views"][number], WorkbenchOpenView>,
] = [true, true, true, true, true];
void sameTypes;
