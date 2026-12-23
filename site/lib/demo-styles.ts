// A generator (site.json `generators`): the live demos' stylesheet, `/demos.css`. The demos draw
// the platform's views with its own renderer (@statewalker/core.shell.browser on
// @statewalker/webrun-views-react and @statewalker/core.ui.view-shadcn: shadcn/ui on Tailwind CSS v4).
// The kit compiles Tailwind over its own components only, so this compiles the utilities those
// packages, the demos' fragments and the demos themselves use, with the Tailwind CLI. The colours
// are the site's own tokens (design/tokens.css): the stylesheet maps shadcn's names onto them and
// sets no values, and has no Preflight, so it changes nothing outside a demo.
import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import type { GenerateContext, GenerateResult } from "@statewalker/site-astro";

/** The folders whose sources use the utilities the demos need. */
const SOURCES = [
  "packages/core.shell.browser/src",
  "packages/core.ui.view-shadcn/src",
  "fragments/org.statewalker.hello/src",
  "fragments/org.statewalker.tally/src",
  "fragments/org.statewalker.todos/src",
  "site/lib/demos",
];

const TOKENS = [
  "background",
  "foreground",
  "card",
  "card-foreground",
  "popover",
  "popover-foreground",
  "primary",
  "primary-foreground",
  "secondary",
  "secondary-foreground",
  "muted",
  "muted-foreground",
  "accent",
  "accent-foreground",
  "destructive",
  "border",
  "input",
  "ring",
];

export default function demoStyles({
  siteDir,
  repoRoot,
  publicDir,
}: GenerateContext): GenerateResult {
  const site = createRequire(join(siteDir, "package.json"));
  const find = (name: string) => {
    try {
      return dirname(site.resolve(`${name}/package.json`));
    } catch {
      // the kit installs site/package.json only when site/node_modules is missing
      throw new Error(
        `demos.css: ${name} is not installed: run \`npm install --prefix site\` first`,
      );
    }
  };
  const tailwind = find("tailwindcss");
  const cli = join(find("@tailwindcss/cli"), "dist/index.mjs");
  const viewsReact = realpathSync(
    join(repoRoot, "packages/core.shell.browser/node_modules/@statewalker/webrun-views-react/src"),
  );
  const input = [
    "@layer theme, base, utilities;",
    `@import "${tailwind}/theme.css" layer(theme);`,
    `@import "${tailwind}/utilities.css" layer(utilities) source(none);`,
    ...SOURCES.map((s) => `@source "${join(repoRoot, s)}";`),
    `@source "${viewsReact}";`,
    "@custom-variant dark (&:is(.dark *));",
    "@theme inline {",
    "  --radius-sm: calc(var(--radius) - 4px);",
    "  --radius-md: calc(var(--radius) - 2px);",
    "  --radius-lg: var(--radius);",
    "  --radius-xl: calc(var(--radius) + 4px);",
    ...TOKENS.map((t) => `  --color-${t}: var(--${t});`),
    "}",
    // What Preflight would give a demo's elements, inside a demo only.
    "@layer base {",
    "  .swp-demo, .swp-demo *, .swp-demo ::before, .swp-demo ::after {",
    "    box-sizing: border-box; border: 0 solid var(--border);",
    "  }",
    "  .swp-demo button, .swp-demo input, .swp-demo textarea, .swp-demo select {",
    "    font: inherit; color: inherit; background: transparent;",
    "  }",
    "  .swp-demo button, .swp-demo summary { cursor: pointer; }",
    "  .swp-demo [aria-disabled=true] { opacity: 0.6; }",
    "  .swp-demo :is(p, dl, dd, ul, fieldset, pre) { margin: 0; padding: 0; }",
    "  .swp-demo ul { list-style: none; }",
    "  .swp-demo fieldset { min-width: 0; }",
    "  @media (pointer: coarse) {",
    "    .swp-demo :is(button, input, summary) { min-height: 2.75rem; }",
    "    .swp-demo summary { align-content: center; }",
    "  }",
    "}",
  ].join("\n");
  const work = join(siteDir, ".cache", "demo-styles");
  mkdirSync(work, { recursive: true });
  writeFileSync(join(work, "input.css"), input);
  mkdirSync(publicDir, { recursive: true });
  const out = join(publicDir, "demos.css");
  const run = spawnSync(
    process.execPath,
    [cli, "-i", join(work, "input.css"), "-o", out, "--minify"],
    {
      encoding: "utf8",
    },
  );
  if (run.status !== 0) throw new Error(`demos.css: tailwindcss failed\n${run.stderr}`);
  return { pages: 0 };
}
