// The API reference of the core packages, from their TypeScript exports: /api/<package>/..., one
// page per package (its README) and per exported symbol, under { "generated": "api" } in the
// sidebar. The list is the platform's core, as the repository's README names it; the React
// renderer and the shadcn kit (the `view-*` packages) are left to their READMEs.
//
// This is the kit's `apiReference()` with one change: TypeDoc maps a package's `exports` (which
// point at dist/) back to its sources through the tsconfig's rootDir and outDir, and the
// platform's packages type-check src/ and tests/ together without either. So each package gets
// a tsconfig of its own here, outside the repository's folders: the package's, narrowed to src/
// with rootDir src and outDir dist. TypeDoc reads the types that `pnpm run build` wrote, so
// the packages are built before the site (the workflow's `setup`). A README's diagrams go into its
// page.
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import type { GenerateContext, GenerateResult } from "@statewalker/site-astro";
import { oneLineHtml } from "@statewalker/site-astro/api";
import { inlineImages } from "./inline-images.ts";

export const CORE = [
  "packages/core.sdk",
  "packages/core.host",
  "packages/core.host.node",
  "packages/core.host.workerd",
  "packages/core.host.browser",
  "packages/core.shell.browser",
];

type Page = { slug: string; title: string; description?: string; html: string };
type ApiReference = {
  apiPages(
    json: unknown,
    options: { base: string; fileLink: (file: string, page: string) => string },
  ): Page[];
};
type Typedoc = { runTypedoc(dir: string, options?: { tsconfig?: string }): Promise<unknown> };

/** A module of the kit's own @statewalker/site-api-reference (a site cannot name it directly). */
async function kitModule<T>(entry: "." | "./typedoc"): Promise<T> {
  const kit = createRequire(import.meta.resolve("@statewalker/site-astro"));
  const pkgFile = kit.resolve("@statewalker/site-api-reference/package.json");
  const exports = JSON.parse(readFileSync(pkgFile, "utf8")).exports;
  return import(pathToFileURL(join(dirname(pkgFile), exports[entry].import)).href);
}

const frontMatter = (data: Record<string, string | undefined>) =>
  [
    "---",
    ...Object.entries(data)
      .filter(([, v]) => v !== undefined)
      .map(([k, v]) => `${k}: ${JSON.stringify(v)}`),
    "---",
  ].join("\n");

export default async function api({
  repoRoot,
  contentDir,
}: GenerateContext): Promise<GenerateResult> {
  const { apiPages } = await kitModule<ApiReference>(".");
  const { runTypedoc } = await kitModule<Typedoc>("./typedoc");
  const configs = mkdtempSync(join(tmpdir(), "platform-api-"));
  const folderOf = (page: string) => join(contentDir, ...page.split("/"));
  let count = 0;
  const items: { page: string; label: string }[] = [];
  for (const path of CORE) {
    const dir = resolve(repoRoot, path);
    const name: string = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")).name;
    const short = name.replace(/^@[^/]+\//, "");
    const tsconfig = join(configs, `${short}.json`);
    writeFileSync(
      tsconfig,
      JSON.stringify({
        extends: join(dir, "tsconfig.json"),
        compilerOptions: {
          rootDir: join(dir, "src"),
          outDir: join(dir, "dist"),
          typeRoots: [join(dir, "node_modules/@types"), join(repoRoot, "node_modules/@types")],
        },
        include: [join(dir, "src")],
      }),
    );
    const slug = `api/${short}`;
    const pages = apiPages(await runTypedoc(dir, { tsconfig: relative(dir, tsconfig) }), {
      base: slug,
      fileLink: (file, page) =>
        relative(folderOf(page), resolve(dir, file)).split(sep).map(encodeURIComponent).join("/"),
    });
    for (const page of pages) {
      const folder = folderOf(page.slug);
      mkdirSync(folder, { recursive: true });
      // the package's page is its README, whose own title would repeat the page's; a symbol's page
      // leads back to its package
      const html =
        page.slug === slug
          ? page.html.replace(/<h1[^>]*>[\s\S]*?<\/h1>/, "")
          : `<p><a href="/${slug}/">← ${short}</a></p>${page.html}`;
      writeFileSync(
        join(folder, "index.md"),
        `${frontMatter({ title: page.title, description: page.description })}\n\n${inlineImages(oneLineHtml(html), folder)}\n`,
      );
    }
    count += pages.length;
    items.push({ page: slug, label: short });
  }
  return {
    pages: count,
    nav: { api: [{ label: "API reference", collapsed: true, items }] },
  };
}
