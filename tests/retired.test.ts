// Packages and apps the platform model replaced and that were deleted (statewalker-root#760;
// subjects/platform/research/platform-package-inventory.md §3): their folders stay gone and no
// package of the workspace names them again. A published one keeps its versions on npm, where
// it is deprecated by hand (statewalker-root#837); its name is never reused.

import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const PARENTS = ["packages", "packages-react", "packages-attic", "fragments", "apps"];

/** The packages only the old apps/files used (statewalker-root#827). The old app itself was
 * replaced by apps/platform-model's filesApp, which is apps/files again since every application has
 * a folder of its own (statewalker-platform#338): a private app, never published. */
const DELETED: Record<string, string> = {
  "packages/files.core": "@statewalker/files.core",
  "packages-react/files.view.react": "@statewalker/files.view.react",
  "packages-react/file-editor.view.react": "@statewalker/file-editor.view.react",
  // R1: the backbone, published (0.4.3) and used by nothing (statewalker-root#760).
  "packages-attic/backbone.core": "@statewalker/backbone.core",
  "packages-attic/backbone.browser": "@statewalker/backbone.browser",
  "packages-attic/backbone.node": "@statewalker/backbone.node",
  // The old line's app shell, which only the old apps booted on (statewalker-root#760).
  "packages/app-shell.browser": "@statewalker/app-shell.browser",
  "packages/app-shell.node": "@statewalker/app-shell.node",
  // R9: host jobs, which only app-shell.node ran (statewalker-root#760).
  "packages/host-jobs.node": "@statewalker/host-jobs.node",
  // R6, the old line's build tooling and Cloudflare host: used by nothing since the old apps went (statewalker-root#760).
  "packages/fragment-build.core": "@statewalker/fragment-build.core",
  "packages/fragment-build.node": "@statewalker/fragment-build.node",
  "packages/host-cloudflare.core": "@statewalker/host-cloudflare.core",
  // R8: the old line's core fragments (with a fragment.jsonc), which only the old apps loaded (statewalker-root#760).
  "fragments/system.a2ui": "@statewalker/system.a2ui",
  // ("fragments/system.agents" was one too, private and never published: its name is reused by the
  // agents core fragment on statewalker-ai, statewalker/statewalker-root#940.)
  "fragments/system.appearance": "@statewalker/system.appearance",
  "fragments/system.commands": "@statewalker/system.commands",
  // ("fragments/system.fragments" was one too, private and never published: its name is reused by the
  // fragment that installs others from git repositories, statewalker/statewalker-root#966.)
  "fragments/system.host": "@statewalker/system.host",
  "fragments/system.profile": "@statewalker/system.profile",
  "fragments/system.security": "@statewalker/system.security",
  "fragments/system.settings": "@statewalker/system.settings",
  "fragments/system.tasks": "@statewalker/system.tasks",
  "fragments/system-legacy.l10n": "@statewalker/system-legacy.l10n",
  "fragments/system-legacy.workbench": "@statewalker/system-legacy.workbench",
  // R6: the old kernel and its client API, which only the old line used (statewalker-root#760).
  "packages/kernel-legacy.core": "@statewalker/kernel-legacy.core",
  "packages/client.core": "@statewalker/client.core",
  // R3: attic packages nothing here used; outside users (shell-react, sandclaw) keep the npm
  // versions (statewalker-root#760, "#760 R2/R3: go", 2026-12-17).
  "packages-attic/explorer.core": "@statewalker/explorer.core",
  "packages-attic/platform.node": "@statewalker/platform.node",
  "packages-attic/webapp.core": "@statewalker/webapp.core",
  "packages-attic/webapp.browser": "@statewalker/webapp.browser",
  "packages-attic/workspace-vcs.core": "@statewalker/workspace-vcs.core",
  // R2: the 0.9 shell line, one cluster since its packages depend on each other; outside users
  // keep the npm versions (statewalker-root#760).
  "packages-attic/render.core": "@statewalker/render.core",
  "packages-attic/shell.core": "@statewalker/shell.core",
  "packages-attic/settings.core": "@statewalker/settings.core",
  "packages-attic/mime.core": "@statewalker/mime.core",
  "packages-attic/inline.core": "@statewalker/inline.core",
  "packages-attic/workspace.browser": "@statewalker/workspace.browser",
  "packages-attic/render.view.react": "@statewalker/render.view.react",
  "packages-attic/shell.view.react": "@statewalker/shell.view.react",
  "packages-attic/settings.view.react": "@statewalker/settings.view.react",
  "packages-attic/ui.view.react": "@statewalker/ui.view.react",
  "packages-attic/inline.view.react": "@statewalker/inline.view.react",
  // R4 and R5: kept in the attic only for R2 and R3; outside users keep the npm versions
  // (statewalker-root#760).
  "packages-attic/platform.core": "@statewalker/platform.core",
  "packages-attic/platform.browser": "@statewalker/platform.browser",
  "packages-attic/workspace.core": "@statewalker/workspace.core",
  // Merged into core.kernel as its ./a2ui and ./client entries (statewalker-root#851): private,
  // never published.
  "packages/core.a2ui": "@statewalker/core.a2ui",
  // Merged into core.app-runtime as its ./access and ./edge entries (statewalker-root#948, ADR
  // packaging-and-first-publish 4): private, never published.
  "packages/core.access": "@statewalker/core.access",
  "packages/core.edge": "@statewalker/core.edge",
  // Renamed to core.ui.view-shadcn (statewalker-root#950, ADR packaging-and-first-publish 5):
  // its versions up to 0.1.5 stay on npm, deprecated by the human (statewalker-root#837).
  "packages/ui.view.shadcn": "@statewalker/ui.view.shadcn",
  // Renamed or merged before the first publish (ADR package-names-and-boundaries,
  // statewalker/statewalker-root#952), all never published: core.kernel is core.sdk,
  // core.app-runtime is core.host (its ./access and files registry are core.sdk's),
  // core.page.browser and core.workbench.view-shadcn are core.shell.browser, core.edge-peers is
  // system.peers' ./mesh, devkit.app-shell.node is devkit.app.node.
  "packages/core.kernel": "@statewalker/core.kernel",
  "packages/core.app-runtime": "@statewalker/core.app-runtime",
  "packages/core.page.browser": "@statewalker/core.page.browser",
  "packages/core.workbench.view-shadcn": "@statewalker/core.workbench.view-shadcn",
  "packages/core.edge-peers": "@statewalker/core.edge-peers",
  "packages/devkit.app-shell.node": "@statewalker/devkit.app-shell.node",
  // One translation sidecar per fragment, with every locale (the human, statewalker-root#851):
  // the single-locale sidecars were private and never published.
  "fragments/org.statewalker.image.l10n-de": "@statewalker/fragment.image.l10n-de",
  "fragments/org.statewalker.image.l10n-fr": "@statewalker/fragment.image.l10n-fr",
  "fragments/org.statewalker.image.l10n-ru": "@statewalker/fragment.image.l10n-ru",
  "fragments/org.statewalker.markdown.l10n-de": "@statewalker/fragment.markdown.l10n-de",
  "fragments/org.statewalker.markdown.l10n-fr": "@statewalker/fragment.markdown.l10n-fr",
  "fragments/org.statewalker.markdown.l10n-ru": "@statewalker/fragment.markdown.l10n-ru",
  "fragments/system.explorer.l10n-de": "@statewalker/system.explorer.l10n-de",
  "fragments/system.explorer.l10n-fr": "@statewalker/system.explorer.l10n-fr",
  "fragments/system.explorer.l10n-ru": "@statewalker/system.explorer.l10n-ru",
  "fragments/system.files.l10n-de": "@statewalker/system.files.l10n-de",
  "fragments/system.files.l10n-fr": "@statewalker/system.files.l10n-fr",
  "fragments/system.files.l10n-ru": "@statewalker/system.files.l10n-ru",
  "fragments/system.l10n.l10n-de": "@statewalker/system.l10n.l10n-de",
  "fragments/system.l10n.l10n-fr": "@statewalker/system.l10n.l10n-fr",
  "fragments/system.l10n.l10n-ru": "@statewalker/system.l10n.l10n-ru",
  "fragments/system.s3.l10n-de": "@statewalker/system.s3.l10n-de",
  "fragments/system.s3.l10n-fr": "@statewalker/system.s3.l10n-fr",
  "fragments/system.s3.l10n-ru": "@statewalker/system.s3.l10n-ru",
  "fragments/system.workbench.l10n-de": "@statewalker/system.workbench.l10n-de",
  "fragments/system.workbench.l10n-fr": "@statewalker/system.workbench.l10n-fr",
  "fragments/system.workbench.l10n-ru": "@statewalker/system.workbench.l10n-ru",
  "fragments/org.statewalker.notes.l10n-fr": "@statewalker/fragment.notes.l10n-fr",
  // Each fragment's default sidecar became its package's ./l10n entry (ADR
  // packaging-and-first-publish 7, statewalker/statewalker-root#951): private, never published.
  "fragments/org.statewalker.build-astro.l10n": "@statewalker/fragment.build-astro.l10n",
  "fragments/org.statewalker.build-bundle.l10n": "@statewalker/fragment.build-bundle.l10n",
  "fragments/org.statewalker.build-modules.l10n": "@statewalker/fragment.build-modules.l10n",
  "fragments/org.statewalker.build-notebooks.l10n": "@statewalker/fragment.build-notebooks.l10n",
  "fragments/org.statewalker.build.l10n": "@statewalker/fragment.build.l10n",
  "fragments/org.statewalker.chat.l10n": "@statewalker/fragment.chat.l10n",
  "fragments/org.statewalker.doc-versions.l10n": "@statewalker/fragment.doc-versions.l10n",
  "fragments/org.statewalker.file-sync.l10n": "@statewalker/fragment.file-sync.l10n",
  "fragments/org.statewalker.fsm-process.l10n": "@statewalker/fragment.fsm-process.l10n",
  "fragments/org.statewalker.git.l10n": "@statewalker/fragment.git.l10n",
  "fragments/org.statewalker.image.l10n": "@statewalker/fragment.image.l10n",
  "fragments/org.statewalker.markdown.l10n": "@statewalker/fragment.markdown.l10n",
  "fragments/org.statewalker.notes-export.l10n": "@statewalker/fragment.notes-export.l10n",
  "fragments/org.statewalker.notes.l10n": "@statewalker/fragment.notes.l10n",
  "fragments/org.statewalker.peershare.l10n": "@statewalker/fragment.peershare.l10n",
  "fragments/org.statewalker.preview.l10n": "@statewalker/fragment.preview.l10n",
  "fragments/org.statewalker.search.l10n": "@statewalker/fragment.search.l10n",
  "fragments/org.statewalker.typescript.l10n": "@statewalker/fragment.typescript.l10n",
  "fragments/org.statewalker.wiki.l10n": "@statewalker/fragment.wiki.l10n",
  "fragments/system.explorer.l10n": "@statewalker/system.explorer.l10n",
  "fragments/system.files.l10n": "@statewalker/system.files.l10n",
  "fragments/system.jobs.l10n": "@statewalker/system.jobs.l10n",
  "fragments/system.l10n.l10n": "@statewalker/system.l10n.l10n",
  "fragments/system.s3.l10n": "@statewalker/system.s3.l10n",
  "fragments/system.workbench.l10n": "@statewalker/system.workbench.l10n",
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

describe("the attic", () => {
  // Emptied by statewalker-root#760: a published package the platform stops using is deleted, and
  // its npm versions stay for outside users (deprecated by the human, statewalker-root#837).
  it("is gone, with its workspace glob and its place in the release job", () => {
    const named = ["pnpm-workspace.yaml", ".github/workflows/ci.yml"].filter((f) =>
      readFileSync(join(ROOT, f), "utf8").includes("packages-attic"),
    );
    // a clone that had it may keep its packages' ignored node_modules/ and dist/: no source is left
    const attic = join(ROOT, "packages-attic");
    const left = existsSync(attic)
      ? readdirSync(attic, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory()
            ? readdirSync(join(attic, e.name))
                .filter((f) => !["node_modules", "dist"].includes(f))
                .map((f) => `${e.name}/${f}`)
            : [e.name],
        )
      : [];
    expect({ left, named }).toEqual({ left: [], named: [] });
  });
});

describe("the catalog", () => {
  // A retired package's dependencies leave the default catalog with it, or the catalog keeps
  // pinning what nothing installs (statewalker-root#760).
  it("names only what some package takes from it", () => {
    const yaml = readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8");
    const section = yaml.split(/^catalog:\n/m)[1]?.split(/^\S/m)[0] ?? "";
    const entries = [...section.matchAll(/^ {2}"?([^":#\s][^":]*?)"?:\s/gm)].map((m) => m[1]);
    const used = new Set(
      manifests().flatMap(({ json }) =>
        ["dependencies", "devDependencies", "peerDependencies", "optionalDependencies"].flatMap(
          (field) =>
            Object.entries(json[field] ?? {})
              .filter(([, range]) => String(range) === "catalog:")
              .map(([name]) => name),
        ),
      ),
    );
    const root = JSON.parse(readFileSync(join(ROOT, "package.json"), "utf8"));
    for (const name of Object.keys(root.devDependencies ?? {})) used.add(name);
    expect(entries.filter((name) => !used.has(name))).toEqual([]);
  });
});

describe("packages-react/", () => {
  // Folded into packages/ by statewalker-root#949 (ADR packaging-and-first-publish 2): a package's
  // name, not its folder, says whether it may use React (scripts/check-no-react.mjs).
  it("is gone, with its workspace glob, its place in the release job and its site source", () => {
    const named = [
      "pnpm-workspace.yaml",
      ".github/workflows/ci.yml",
      ".github/workflows/site.yml",
      "site/site.json",
    ].filter((f) => readFileSync(join(ROOT, f), "utf8").includes("packages-react"));
    // a clone that had it may keep its packages' ignored node_modules/ and dist/: no source is left
    const dir = join(ROOT, "packages-react");
    const left = existsSync(dir)
      ? readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
          e.isDirectory()
            ? readdirSync(join(dir, e.name))
                .filter((f) => !["node_modules", "dist", ".turbo"].includes(f))
                .map((f) => `${e.name}/${f}`)
            : [e.name],
        )
      : [];
    expect({ left, named }).toEqual({ left: [], named: [] });
  });
});
