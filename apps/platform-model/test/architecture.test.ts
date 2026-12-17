// The import rule between fragments: a fragment imports another fragment's `api.ts` only, and an
// `api.ts` holds types and tokens (it imports only the platform's model and a2ui, other api.ts
// files, and packages for their types). The page (web/) and apps/ follow the same rule.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";

const root = resolve(import.meta.dirname, "..");

const files = (dir: string): string[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => f.endsWith(".ts"))
    .map((f) => join(dir, f));

/** Every relative import of a file, as a path from the root, with whether it is type-only. */
const importsOf = (file: string) =>
  [
    // `import … from`, `export … from` and side-effect `import "…"`, over several lines too
    ...readFileSync(join(root, file), "utf8").matchAll(
      /^(?:import|export) (type )?(?:[^"]*?from )?"(\.[^"]+)"/gms,
    ),
  ].map((m) => ({
    typeOnly: !!m[1],
    path: relative(root, resolve(root, dirname(file), m[2])),
  }));

const fragmentOf = (path: string) => path.match(/^fragments\/([^/]+)\//)?.[1];

test("fragments, apps and the page import other fragments through their api.ts only", () => {
  const offences: string[] = [];
  for (const file of [...files("fragments"), ...files("web"), ...files("apps")]) {
    const own = fragmentOf(file);
    for (const { path } of importsOf(file)) {
      const other = fragmentOf(path);
      if (other && other !== own && !path.endsWith("/api.ts") && !file.startsWith("apps/catalog"))
        offences.push(`${file} -> ${path}`);
    }
  }
  expect(offences).toEqual([]);
});

test("an api.ts imports only the platform's types and tokens and other api.ts files", () => {
  const allowed = /^(src\/a2ui\/|fragments\/[^/]+\/api\.ts)/;
  const offences: string[] = [];
  for (const file of files("fragments").filter((f) => f.endsWith("/api.ts")))
    for (const { path } of importsOf(file))
      if (!allowed.test(path)) offences.push(`${file} -> ${path}`);
  expect(offences).toEqual([]);
});

// What an api.ts may take from the model (`@statewalker/core.kernel`): only what its `tokens.ts`
// and `json-schema.ts` export, as when they were `src/model/` files (statewalker-root#759, S2).
const kernelSrc = resolve(root, "../../packages/core.kernel/src");
const exportedNames = (file: string) =>
  new Set(
    [
      ...readFileSync(join(kernelSrc, file), "utf8").matchAll(
        /^export (?:declare )?(?:const|function|interface|type|class|enum) ([A-Za-z0-9_]+)/gm,
      ),
    ].map((m) => m[1]),
  );
const kernelImportsOf = (file: string) =>
  [
    ...readFileSync(join(root, file), "utf8").matchAll(
      /^(?:import|export) (?:type )?\{([^}]*)\} from "@statewalker\/core\.kernel(\/[^"]*)?"/gms,
    ),
  ].flatMap((m) =>
    m[2]
      ? [`@statewalker/core.kernel${m[2]}`]
      : (m[1] ?? "")
          .split(",")
          .map(
            (n) =>
              n
                .trim()
                .replace(/^type /, "")
                .split(/\s+as\s+/)[0] ?? "",
          )
          .filter(Boolean),
  );

test("an api.ts takes only tokens and schema types from @statewalker/core.kernel", () => {
  const allowed = new Set([...exportedNames("tokens.ts"), ...exportedNames("json-schema.ts")]);
  expect(allowed.has("commandToken")).toBe(true);
  const offences = files("fragments")
    .filter((f) => f.endsWith("/api.ts"))
    .flatMap((file) =>
      kernelImportsOf(file)
        .filter((name) => !allowed.has(name))
        .map((name) => `${file} -> ${name}`),
    );
  expect(offences).toEqual([]);
});

test("an api.ts takes only types from @statewalker/core.runtime-storage", () => {
  // as when it was src/storage/files-backends.ts: a contract names a project's storage spec, it
  // never opens one (statewalker-root#759, S5)
  const offences = files("fragments")
    .filter((f) => f.endsWith("/api.ts"))
    .flatMap((file) =>
      [
        ...readFileSync(join(root, file), "utf8").matchAll(
          /^(?:import|export) (type )?[^"]*?from "@statewalker\/core\.runtime-storage"/gms,
        ),
      ]
        .filter((m) => !m[1])
        .map((m) => `${file}: ${m[0]}`),
    );
  expect(offences).toEqual([]);
});

// The module split (statewalker-root#759, step S0): packages cannot import each other in a cycle,
// so fragments' contracts form no cycle. The model is now the package `@statewalker/core.kernel`
// (S2), whose own dependencies keep it from importing the runtime.

test("fragments' imports of each other form no cycle", () => {
  const edges = new Map<string, Set<string>>();
  for (const file of files("fragments")) {
    const own = fragmentOf(file);
    if (!own) continue;
    for (const { path } of importsOf(file)) {
      const other = fragmentOf(path);
      if (other && other !== own) edges.set(own, (edges.get(own) ?? new Set()).add(other));
    }
  }
  const cycles: string[] = [];
  const reach = (from: string, to: string, seen = new Set<string>()): boolean => {
    for (const n of edges.get(from) ?? []) {
      if (n === to) return true;
      if (seen.has(n)) continue;
      seen.add(n);
      if (reach(n, to, seen)) return true;
    }
    return false;
  };
  for (const [a, outs] of edges)
    for (const b of outs) if (reach(b, a)) cycles.push(`${a} <-> ${b}`);
  expect(cycles).toEqual([]);
});

// S6 (statewalker-root#759): the cells and the view hub are the package
// `@statewalker/core.app-runtime`; the app keeps no copy and imports them by name.
test("the app runtime is @statewalker/core.app-runtime, not app code", () => {
  const left = ["src/cells", "src/views"].filter((d) => {
    try {
      return files(d).length > 0;
    } catch {
      return false;
    }
  });
  expect(left).toEqual([]);
  const offences = [
    ...files("src"),
    ...files("fragments"),
    ...files("web"),
    ...files("scripts"),
    ...files("test"),
  ]
    .flatMap((file) => importsOf(file).map(({ path }) => `${file} -> ${path}`))
    .filter((edge) => /-> src\/(cells|views)\//.test(edge));
  expect(offences).toEqual([]);
});

// S7 (statewalker-root#759): the edge (with MCP) is `@statewalker/core.edge`, the HTTPeers glue
// `@statewalker/core.edge-peers`.
test("the edge and its peers glue are packages, not app code", () => {
  const left = ["src/hosts/edge.ts", "src/hosts/mcp.ts", "src/hosts/peers.ts"].filter((f) =>
    files("src/hosts").includes(f),
  );
  expect(left).toEqual([]);
});

// S9 (statewalker-root#759): the "s3" files backend is `@statewalker/core.storage-s3`.
test("the s3 backend is a package, not app code", () => {
  expect(files("src").filter((f) => f.startsWith("src/storage/"))).toEqual([]);
});

// S8 (statewalker-root#759): the hosts are packages (`@statewalker/core.host.node`, `.workerd`,
// `.browser`); the app keeps only its entries, which bind its catalog to a host.
test("src/hosts holds only the app's entries", () => {
  expect(files("src/hosts").filter((f) => !/^src\/hosts\/entry-[a-z]+\.ts$/.test(f))).toEqual([]);
});

// S10 groundwork (statewalker-root#759): the code editor the client halves share is
// `@statewalker/core.code-editor.browser`; the page's point menu is ui.view.shadcn's `PointMenu`.
test("the shared code editor and menu are packages, not app code", () => {
  const left = ["src/a2ui/code-editor.ts", "web/menu.tsx"].filter((f) => {
    try {
      readFileSync(join(root, f));
      return true;
    } catch {
      return false;
    }
  });
  expect(left).toEqual([]);
});

// S10 (statewalker-root#759): the fragments become packages `fragments/<id>` of the repository,
// one pull request each with their sidecars, named by the ADR fragment-and-key-naming (point 7).
const PACKAGED = [
  "system.l10n",
  "system.l10n.l10n-de",
  "system.l10n.l10n-fr",
  "system.l10n.l10n-ru",
  "system.workbench",
  "system.workbench.l10n-de",
  "system.workbench.l10n-fr",
  "system.workbench.l10n-ru",
  "system.files",
  "system.files.l10n-de",
  "system.files.l10n-fr",
  "system.files.l10n-ru",
  "system.explorer",
  "system.explorer.l10n-de",
  "system.explorer.l10n-fr",
  "system.explorer.l10n-ru",
  "org.statewalker.markdown",
  "org.statewalker.markdown.l10n-de",
  "org.statewalker.markdown.l10n-fr",
  "org.statewalker.markdown.l10n-ru",
  "org.statewalker.image",
  "org.statewalker.image.l10n-de",
  "org.statewalker.image.l10n-fr",
  "org.statewalker.image.l10n-ru",
  "org.statewalker.pdf",
  "system.s3",
  "system.s3.l10n-de",
  "system.s3.l10n-fr",
  "system.s3.l10n-ru",
  "org.statewalker.javascript",
  "org.statewalker.fsm-process",
];
const packageOf = (id: string) =>
  id.startsWith("system.")
    ? `@statewalker/${id}`
    : `@statewalker/fragment.${id.replace(/^org\.statewalker\./, "")}`;

test("the packaged fragments are packages fragments/<id>, named by their id, not app code", () => {
  const offences: string[] = [];
  for (const id of PACKAGED) {
    try {
      readdirSync(join(root, "fragments", id));
      offences.push(`apps/platform-model/fragments/${id} still exists`);
    } catch {}
    try {
      const pkg = JSON.parse(
        readFileSync(join(root, "../../fragments", id, "package.json"), "utf8"),
      );
      if (pkg.name !== packageOf(id))
        offences.push(`${id}: package ${pkg.name}, not ${packageOf(id)}`);
    } catch {
      offences.push(`fragments/${id}/package.json is missing`);
    }
  }
  expect(offences).toEqual([]);
});
