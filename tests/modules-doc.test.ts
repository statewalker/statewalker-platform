// docs/modules.md is the map of the platform's modules (statewalker-root#851): it names every
// package, fragment and application of the repository, and no module that does not exist, so a
// module added, merged or deleted changes it in the same pull request.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const DOC = join(ROOT, "docs", "modules.md");

/** Names the page may use for modules that are planned, not built. */
const PLANNED = new Set([
  "core.ui.view-shadcn", // ui.view.shadcn at its next release (ADR library-package-families)
]);

const folders = (parent: string) =>
  existsSync(join(ROOT, parent))
    ? readdirSync(join(ROOT, parent), { withFileTypes: true })
        .filter((e) => e.isDirectory() && existsSync(join(ROOT, parent, e.name, "package.json")))
        .map((e) => e.name)
    : [];

const libraries = [...folders("packages"), ...folders("packages-react")];
/** Fragments, without the translation sidecar packages (`<host>.l10n-<locale>`), which §5 lists by host. */
const fragments = folders("fragments").filter((f) => !/\.l10n-[a-z]+$/.test(f));
/** The default sidecars (`<host>.l10n`): their hosts' `./l10n` entries, `src/l10n/` (statewalker-root#951). */
const sidecars = fragments
  .filter((f) => existsSync(join(ROOT, "fragments", f, "src", "l10n")))
  .map((f) => `${f}.l10n`);
const apps = folders("apps");

describe("docs/modules.md", () => {
  const text = existsSync(DOC) ? readFileSync(DOC, "utf8") : "";

  it("names every library, fragment and application", () => {
    const missing = [
      ...libraries.filter((m) => !text.includes(`\`${m}\``) && !text.includes(`### ${m}`)),
      ...fragments.filter((m) => !text.includes(`\`${m}\``)),
      ...apps.filter((m) => !text.includes(`apps/${m}`)),
    ];
    expect({ exists: existsSync(DOC), missing }).toEqual({ exists: true, missing: [] });
  });

  it("names no module that does not exist", () => {
    const known = new Set([...libraries, ...folders("fragments"), ...sidecars, ...PLANNED]);
    const named = new Set(
      [...text.matchAll(/`((?:core|devkit|ui|system|org\.statewalker)\.[a-z0-9.-]+)`/g)].map(
        (m) => m[1] as string,
      ),
    );
    for (const m of text.matchAll(/^### ((?:core|devkit|ui)\.[a-z0-9.-]+)$/gm))
      named.add(m[1] as string);
    expect([...named].filter((name) => !known.has(name))).toEqual([]);
  });
});
