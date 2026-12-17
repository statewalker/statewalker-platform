// The import rule between fragments: a fragment imports another fragment's `api` only, and an
// `api.ts` holds types and tokens (it imports only the platform's model and a2ui, other fragments'
// api, and packages for their types). The page (web/), apps/, scripts/ and the tests take a
// fragment package by its root, its `./api` or its `./client` only. Since S10
// (statewalker-root#759) the fragments are the repository's packages `fragments/<id>`.

import { readdirSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

const root = resolve(import.meta.dirname, "..");

const files = (dir: string): string[] =>
  readdirSync(join(root, dir), { recursive: true, encoding: "utf8" })
    .filter((f) => /\.tsx?$/.test(f))
    .map((f) => join(dir, f));

/** A fragment's package name, by ADR fragment-and-key-naming (point 7). */
const packageOf = (id: string) =>
  id.startsWith("system.")
    ? `@statewalker/${id}`
    : `@statewalker/fragment.${id.replace(/^org\.statewalker\./, "")}`;

const ids = [...catalog.fragments.keys()];
const fragmentPackages = new Set(ids.map(packageOf));
/** A fragment package's folders of source, relative to the app. */
const sourcesOf = (id: string) =>
  ["src", "client"].flatMap((d) => {
    try {
      return files(`../../fragments/${id}/${d}`);
    } catch {
      return [];
    }
  });
const apis = ids
  .filter((id) => !catalog.fragments.get(id)?.sidecarOf)
  .map((id) => `../../fragments/${id}/src/api.ts`);

/** Every import of a fragment package in `file`: the package and its subpath ("" for its root). */
const fragmentImportsOf = (file: string) =>
  [
    ...readFileSync(join(root, file), "utf8").matchAll(
      /(?:from |import\(?)\s*"(@statewalker\/[a-z0-9.-]+)(\/[^"]*)?"/g,
    ),
  ]
    .filter((m) => fragmentPackages.has(m[1] ?? ""))
    .map((m) => ({ pkg: m[1] ?? "", sub: m[2] ?? "" }));

test("every fragment of the catalog is the package fragments/<id>, named by its id", () => {
  const offences: string[] = [];
  for (const id of ids) {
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
  // nothing is left of the app's own fragments
  expect(() => readdirSync(join(root, "fragments"))).toThrow();
});

/** The subpaths a fragment package exports ("" for its root): `.`, `./api`, `./client` and its
 * library entries (`./backend`; ADR fragment-and-key-naming, amendment of 2026-12-17). */
const exportsOf = (pkg: string) => {
  const id = ids.find((i) => packageOf(i) === pkg) ?? "";
  const manifest = JSON.parse(
    readFileSync(join(root, "../../fragments", id, "package.json"), "utf8"),
  );
  return Object.keys(manifest.exports ?? {}).map((k: string) => k.slice(1));
};

test("a fragment imports another fragment's api or library entries only; the app takes a fragment's declared entries", () => {
  const offences: string[] = [];
  for (const id of ids)
    for (const file of sourcesOf(id))
      for (const { pkg, sub } of fragmentImportsOf(file))
        if (
          pkg !== packageOf(id) &&
          (["", "/client"].includes(sub) || !exportsOf(pkg).includes(sub))
        )
          offences.push(`${file} -> ${pkg}${sub}`);
  for (const file of [
    ...files("web"),
    ...files("apps"),
    ...files("scripts"),
    ...files("test"),
    ...files("src"),
  ])
    for (const { pkg, sub } of fragmentImportsOf(file))
      if (!exportsOf(pkg).includes(sub)) offences.push(`${file} -> ${pkg}${sub}`);
  expect(offences).toEqual([]);
});

/** Every relative import in `file` that resolves outside `home`. */
const relativeEscapesOf = (file: string, home: string) =>
  [...readFileSync(join(root, file), "utf8").matchAll(/(?:from |import\(?)\s*"(\.{1,2}\/[^"]*)"/g)]
    .map((m) => m[1] ?? "")
    .filter((spec) => {
      const target = relative(home, resolve(root, dirname(file), spec));
      return target.startsWith("..") || isAbsolute(target);
    });

test("a fragment's relative imports stay inside its own package", () => {
  const offences: string[] = [];
  for (const id of ids) {
    const home = resolve(root, "../../fragments", id);
    for (const file of sourcesOf(id))
      for (const spec of relativeEscapesOf(file, home)) offences.push(`${file} -> ${spec}`);
  }
  expect(offences).toEqual([]);
});

test("an api.ts imports only the platform's types and tokens and other fragments' api", () => {
  const allowed = /^@statewalker\/(core\.kernel|core\.a2ui|core\.runtime-storage)$|\/api$/;
  const offences: string[] = [];
  // any package for its types; for values, only the model, a2ui and other fragments' api
  for (const file of apis)
    for (const m of readFileSync(join(root, file), "utf8").matchAll(
      /^(?:import|export) (type )?[^"]*?from "([^"]+)"/gms,
    ))
      if (!m[1] && !allowed.test(m[2] ?? "")) offences.push(`${file} -> ${m[2]}`);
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

test("an api.ts takes only tokens, schema and storage types from @statewalker/core.kernel", () => {
  const allowed = new Set([
    ...exportedNames("tokens.ts"),
    ...exportedNames("json-schema.ts"),
    ...exportedNames("storage.ts"),
  ]);
  expect(allowed.has("commandToken")).toBe(true);
  expect(apis.length).toBeGreaterThan(5);
  const offences = apis.flatMap((file) =>
    kernelImportsOf(file)
      .filter((name) => !allowed.has(name))
      .map((name) => `${file} -> ${name}`),
  );
  expect(offences).toEqual([]);
});

test("an api.ts never imports the app runtime", () => {
  // a contract names a project's storage spec (core.kernel's FilesSpec), it never opens one
  // (statewalker-root#759, S5; the runtime's storage is core.app-runtime's since #836)
  const offences = apis.flatMap((file) =>
    [
      ...readFileSync(join(root, file), "utf8").matchAll(
        /^(?:import|export) [^"]*?from "@statewalker\/core\.app-runtime[^"]*"/gms,
      ),
    ].map((m) => `${file}: ${m[0]}`),
  );
  expect(offences).toEqual([]);
});

// The module split (statewalker-root#759, step S0): fragments' contracts form no cycle. Now that
// they are packages, by their dependencies on each other.
test("fragments' dependencies on each other form no cycle", () => {
  const edges = new Map<string, Set<string>>();
  for (const id of ids) {
    const pkg = JSON.parse(readFileSync(join(root, "../../fragments", id, "package.json"), "utf8"));
    edges.set(
      pkg.name,
      new Set(Object.keys(pkg.dependencies ?? {}).filter((d) => fragmentPackages.has(d))),
    );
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
});

// S7 (statewalker-root#759): the edge (with MCP) is `@statewalker/core.edge`, the HTTPeers glue
// `@statewalker/core.edge-peers` (since statewalker-root#834 the library of `system.peers`, whose
// `./host` the app imports).
test("the edge and its peers glue are packages, not app code", () => {
  const left = ["src/hosts/edge.ts", "src/hosts/mcp.ts", "src/hosts/peers.ts"].filter((f) =>
    files("src/hosts").includes(f),
  );
  expect(left).toEqual([]);
});

// S9 (statewalker-root#759): the "s3" files backend is a package, `@statewalker/system.s3/backend`
// since statewalker-root#836.
test("the s3 backend is a package, not app code", () => {
  expect(files("src").filter((f) => f.startsWith("src/storage/"))).toEqual([]);
});

// S8 (statewalker-root#759): the hosts are packages (`@statewalker/core.host.node`, `.workerd`,
// `.browser`); the app keeps only its entries, which bind its catalog to a host, and the storage
// backends every host enables (backends.ts, statewalker-root#836).
test("src/hosts holds only the app's entries and backends", () => {
  expect(
    files("src/hosts").filter((f) => !/^src\/hosts\/(entry-[a-z]+|backends)\.ts$/.test(f)),
  ).toEqual([]);
});

// S10 groundwork (statewalker-root#759): the code editor the client halves share is
// `@statewalker/system.files/code-editor` (statewalker-root#836); the page's point menu is ui.view.shadcn's `PointMenu`.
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

// S11 (statewalker-root#759): the page is `@statewalker/core.workbench.view-shadcn`; the app's
// web/ holds its entry (main.tsx), its stylesheet and HTML, CellB's worker entry, and the Files
// application's own start (files-app-data.ts: apps/files' data carried over).
test("web/ holds only the page's entry, stylesheet, HTML and CellB's worker", () => {
  const own = readdirSync(join(root, "web")).filter((f) => f !== "build");
  expect(own.sort()).toEqual([
    "cellb-host.ts",
    "files-app-data.ts",
    "index.html",
    "main.tsx",
    "styles.css",
  ]);
});

// S12 (statewalker-root#759): the build and the hosts' plumbing are `@statewalker/devkit.app-shell.node`;
// the app's scripts/ keep its own: the runner of its hosts and its scenario, the page checks (the
// phone's, the sandbox application's: statewalker-root#848), the test S3, the CellB project it runs
// and its server process, and its build's paths.
test("scripts/ holds only the application's runner, scenario and build paths", () => {
  expect(readdirSync(join(root, "scripts")).sort()).toEqual([
    "build.ts",
    "cellb-project.ts",
    "cellb-server.ts",
    "peershare.ts",
    "phone.ts",
    "processes.ts",
    "run.ts",
    "s3-target.ts",
    "sandbox.ts",
    "scenario.ts",
  ]);
});
