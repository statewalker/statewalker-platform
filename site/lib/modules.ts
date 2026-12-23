// The Modules section's sidebar. The pages themselves are the modules' own READMEs, rendered in
// place by site.json `sources` (/modules/core/<folder>/, /modules/fragments/<folder>/,
// /modules/apps/<folder>/), so a README and its page never drift. This generator only lists them,
// read from the repository's folders, so a new module gets its sidebar entry without an edit here.
import { existsSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { GenerateContext, GenerateResult } from "@statewalker/site-astro";

type Item = { page: string; label: string };

/** The folders of `base` that hold a README, sorted, as sidebar items under `prefix`. */
function modules(repoRoot: string, base: string, prefix: string): Item[] {
  const dir = join(repoRoot, base);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(dir, e.name, "README.md")))
    .map((e) => ({ page: `${prefix}/${e.name}`, label: e.name }))
    .sort((a, b) => a.label.localeCompare(b.label));
}

export default function generate({ repoRoot }: GenerateContext): GenerateResult {
  const packages = modules(repoRoot, "packages", "modules/core");
  const all = modules(repoRoot, "fragments", "modules/fragments");
  const system = all.filter((m) => m.label.startsWith("system."));
  const features = all
    .filter((m) => !m.label.startsWith("system."))
    .map((m) => ({ ...m, label: m.label.replace(/^org\.statewalker\./, "") }));
  const apps = modules(repoRoot, "apps", "modules/apps");
  return {
    nav: {
      modules: [
        { label: "Packages", collapsed: true, items: packages },
        {
          label: "Fragments",
          collapsed: true,
          items: [
            { page: "modules/fragments", label: "All fragments" },
            { label: "System", collapsed: true, items: system },
            { label: "Features", collapsed: true, items: features },
          ],
        },
        {
          label: "Applications",
          collapsed: true,
          items: [{ page: "modules/apps", label: "All applications" }, ...apps],
        },
      ],
    },
  };
}
