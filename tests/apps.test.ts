// Every application is its own folder under apps/, a configuration of fragments with its hosts and
// its tests (statewalker-platform#338, decided on statewalker-root#706 Q4); no application keeps
// code that belongs in a fragment or a package. Moved and generalised from apps/platform-model's
// architecture and dependencies tests, with the import rules between fragments
// (statewalker-root#759; ADR fragment-and-key-naming), now over every fragment of fragments/.

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { describe, expect, test } from "vitest";

const ROOT = resolve(import.meta.dirname, "..");
const APPS = join(ROOT, "apps");
const FRAGMENTS = join(ROOT, "fragments");

/** What a build or a run leaves in an application's folder (its .gitignore), from its root. */
const GENERATED = new Set([
  "data",
  "shipped",
  "workerd",
  "cloudflare",
  "web/build",
  "tests/installs/data",
  "tests/installs/workerd",
]);

const apps = readdirSync(APPS).filter((d) => existsSync(join(APPS, d, "package.json")));

/** The files of a folder, recursively, but what a build or a run leaves in its root (and
 * node_modules anywhere). */
function filesOf(dir: string, base = dir): string[] {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const path = join(dir, e.name);
    if (e.name === "node_modules" || GENERATED.has(relative(base, path))) return [];
    return e.isDirectory() ? filesOf(path, base) : [relative(base, path)];
  });
}
const sourcesOf = (dir: string) => filesOf(dir).filter((f) => /\.tsx?$/.test(f));

/** A fragment's package name, by ADR fragment-and-key-naming (point 7). */
const packageOf = (id: string) =>
  id.startsWith("system.")
    ? `@statewalker/${id}`
    : `@statewalker/fragment.${id.replace(/^org\.statewalker\./, "")}`;

const fragmentIds = readdirSync(FRAGMENTS).filter((d) =>
  existsSync(join(FRAGMENTS, d, "package.json")),
);
const manifests = new Map(
  fragmentIds.map((id) => [
    id,
    JSON.parse(readFileSync(join(FRAGMENTS, id, "package.json"), "utf8")) as {
      name: string;
      exports?: Record<string, unknown>;
      dependencies?: Record<string, string>;
    },
  ]),
);
const idOfPackage = new Map(fragmentIds.map((id) => [manifests.get(id)?.name ?? "", id]));

/** The subpaths a fragment package exports ("" for its root). */
const exportsOf = (pkg: string) =>
  Object.keys(manifests.get(idOfPackage.get(pkg) ?? "")?.exports ?? {}).map((k) => k.slice(1));

/** Every import of a fragment package in `file`: the package and its subpath ("" for its root). */
const fragmentImportsOf = (file: string) =>
  [
    ...readFileSync(file, "utf8").matchAll(
      /(?:from |import\(?)\s*"(@statewalker\/[a-z0-9.-]+)(\/[^"]*)?"/g,
    ),
  ]
    .filter((m) => idOfPackage.has(m[1] ?? ""))
    .map((m) => ({ pkg: m[1] ?? "", sub: m[2] ?? "" }));

/** The files of a new project, as text: what they import is the project's, not the fragment's. */
const PROJECT_TEMPLATES = new Set([
  join(FRAGMENTS, "org.statewalker.build-fragment", "src", "new-fragment.ts"),
]);

/** A fragment's sources: its src/ and its client half's client/. */
const fragmentSources = (id: string) =>
  ["src", "client"]
    .flatMap((d) => sourcesOf(join(FRAGMENTS, id, d)).map((f) => join(FRAGMENTS, id, d, f)))
    .filter((file) => !PROJECT_TEMPLATES.has(file));

describe("every application is a folder of configuration, hosts and tests", () => {
  test("the applications", () => {
    expect(apps).toEqual(
      expect.arrayContaining([
        "assistant",
        "chat",
        "files",
        "notes",
        "peershare",
        "processes",
        "sandbox",
        "template",
      ]),
    );
    expect(apps).not.toContain("platform-model");
  });

  test.each(apps)("apps/%s holds only its definition, hosts, page, scripts and tests", (app) => {
    const dir = join(APPS, app);
    const allowed = [
      // its definition: the applications, the catalog, the package and its tools' configuration
      /^(application|catalog)\.ts$/,
      /^(package\.json|tsconfig\.json|vitest\.config\.ts|wrangler\.jsonc|README\.md|\.gitignore)$/,
      // the Worker per host, the storage backends it enables, and what a fragment's server part
      // needs of its host, by the fragment's id (statewalker-root#1147)
      /^src\/hosts\/(entry-[a-z]+|backends|(system|org\.statewalker)\.[a-z0-9-]+)\.ts$/,
      // the page: its entry, styles, HTML and CellB's worker host
      /^web\/(index\.html|main\.tsx|styles\.css|cellb-host\.ts)$/,
      // the page's own assets: its brand's logo, favicon and fonts (statewalker-root#915)
      /^web\/assets\/[\w.-]+\.(svg|png|ico|webp|css|woff2?)$/,
      // the files its page writes into a new workspace
      /^web\/assets\/samples\/.+$/,
      // its build, its hosts' runner and its part of the scenario
      /^scripts\/[a-z-]+\.ts$/,
      // how it is installed on a server: the guide, and the files a server is given
      /^server\/(README\.md|Caddyfile|Dockerfile(\.dockerignore)?|compose\.yaml|[a-z-]+(\.service)?)$/,
      // its tests
      /^tests\/[a-z0-9-]+(\.test)?\.tsx?$/,
      // a test's own host, that takes installs when the application's does not
      // (statewalker-root#1102)
      /^tests\/installs\/(catalog\.ts|wrangler\.jsonc|\.gitignore|src\/hosts\/entry-[a-z]+\.ts)$/,
      // the questions its answers are measured by, and the files they are about
      // (statewalker-root#1188)
      /^tests\/questions\/([a-z]+\.ts|files\/.+)$/,
      // what a check finds wrong today, and lets pass (statewalker-root#1204)
      /^tests\/[a-z0-9-]+\.known\.json$/,
      // its views' screenshots (statewalker-platform#338: `node scripts/run.ts screenshots`)
      /^tests\/screenshots\/[a-z0-9-]+\.png$/,
    ];
    const offences = filesOf(dir).filter((f) => !allowed.some((re) => re.test(f)));
    expect(offences).toEqual([]);
    for (const f of ["application.ts", "catalog.ts", "scripts/build.ts", "scripts/run.ts"])
      expect(existsSync(join(dir, f)), `apps/${app}/${f}`).toBe(true);
  });

  test.each(apps)("apps/%s's catalog names fragments of fragments/, by their package", (app) => {
    const catalog = readFileSync(join(APPS, app, "catalog.ts"), "utf8");
    // a fragment's default sidecar is its package's ./l10n entry (statewalker-root#951)
    const named = [...catalog.matchAll(/from "(@statewalker\/(?:fragment|system)\.[^"]+)"/g)].map(
      // its server part, `./server`, and its manifest, `./package.json` (prototype P1)
      (m) => (m[1] ?? "").replace(/\/(l10n|server|package\.json)$/, ""),
    );
    expect(named.length).toBeGreaterThan(1);
    expect(named.filter((pkg) => !idOfPackage.has(pkg))).toEqual([]);
  });

  test.each(apps)("apps/%s takes a fragment by its declared entries only", (app) => {
    const dir = join(APPS, app);
    const offences: string[] = [];
    for (const f of sourcesOf(dir))
      for (const { pkg, sub } of fragmentImportsOf(join(dir, f)))
        if (!exportsOf(pkg).includes(sub)) offences.push(`${f} -> ${pkg}${sub}`);
    expect(offences).toEqual([]);
  });

  test.each(apps)("apps/%s lists only what it uses", (app) => {
    // its code, page, scripts and tests name each dependency, or it is a tool run by its binary
    const TOOLS = new Set([
      "@biomejs/biome",
      "jsdom",
      "@tailwindcss/cli",
      "tailwindcss",
      "@types/node",
      "@types/react",
      "@types/react-dom",
      "@types/ws",
      "typescript",
      "vitest",
      "workerd",
      "wrangler",
      "playwright-core",
      // vendored for the page by scripts/build.ts
      "@sqlite.org/sqlite-wasm",
      "@embedpdf/pdfium",
    ]);
    const dir = join(APPS, app);
    const text = filesOf(dir)
      .filter((f) => /\.(tsx?|css|html)$/.test(f))
      .map((f) => readFileSync(join(dir, f), "utf8"))
      .join("\n");
    const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
    const unused = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies }).filter(
      (name) =>
        !TOOLS.has(name) &&
        !new RegExp(`["'\`]${name.replace(/[.]/g, "\\.")}(/|["'\`])`).test(text),
    );
    expect(unused).toEqual([]);
  });

  test.each(apps)("every folder apps/%s's page styles scan exists", (app) => {
    // Tailwind skips a missing `@source` silently, and the page loses that folder's classes (the
    // gate of statewalker-platform#280)
    const file = join(APPS, app, "web", "styles.css");
    const css = readFileSync(file, "utf8");
    expect(css).toContain('@import "@statewalker/core.shell.browser/styles.css";');
    const sources = [...css.matchAll(/^@source "([^"*]+)[^"]*";/gm)].map((m) => m[1] ?? "");
    expect(sources.length).toBeGreaterThan(1);
    expect(sources.filter((s) => !existsSync(resolve(dirname(file), s)))).toEqual([]);
  });

  test.each(apps)(
    "apps/%s's page styles scan every fragment it takes with a client half",
    (app) => {
      // a fragment's `client/` (its React components) and `src/` are the page's sources: an
      // application whose styles miss them draws that fragment without the classes only it uses
      // (its container queries on a phone; statewalker/statewalker-root#880)
      const css = readFileSync(join(APPS, app, "web", "styles.css"), "utf8");
      const scanned = new Set(
        [...css.matchAll(/^@source "\.\.\/\.\.\/\.\.\/fragments\/([^"*]+?)\/?";/gm)].map(
          (m) => m[1],
        ),
      );
      const catalog = readFileSync(join(APPS, app, "catalog.ts"), "utf8");
      const missing = [...catalog.matchAll(/from "(@statewalker\/(?:fragment|system)\.[^"/]+)"/g)]
        .map((m) => idOfPackage.get(m[1] ?? ""))
        .filter((id): id is string => !!id && existsSync(join(ROOT, "fragments", id, "client")))
        .flatMap((id) => [`${id}/src`, `${id}/client`])
        .filter((folder) => !scanned.has(folder));
      expect(missing).toEqual([]);
    },
  );
});

describe("the import rules between fragments", () => {
  test("every fragment is the package fragments/<id>, named by its id", () => {
    const offences = fragmentIds
      .filter((id) => !/\.l10n-[a-z0-9-]+$/.test(id))
      .filter((id) => manifests.get(id)?.name !== packageOf(id))
      .map((id) => `${id}: package ${manifests.get(id)?.name}, not ${packageOf(id)}`);
    expect(offences).toEqual([]);
  });

  test("a fragment imports another fragment's api or library entries only", () => {
    const offences: string[] = [];
    for (const id of fragmentIds)
      for (const file of fragmentSources(id))
        for (const { pkg, sub } of fragmentImportsOf(file))
          if (
            pkg !== manifests.get(id)?.name &&
            (["", "/client"].includes(sub) || !exportsOf(pkg).includes(sub))
          )
            offences.push(`${relative(ROOT, file)} -> ${pkg}${sub}`);
    expect(offences).toEqual([]);
  });

  test("a fragment's relative imports stay inside its own package", () => {
    const offences: string[] = [];
    for (const id of fragmentIds) {
      const home = join(FRAGMENTS, id);
      for (const file of fragmentSources(id))
        for (const m of readFileSync(file, "utf8").matchAll(
          /(?:from |import\(?)\s*"(\.{1,2}\/[^"]*)"/g,
        )) {
          const target = relative(home, resolve(dirname(file), m[1] ?? ""));
          if (target.startsWith("..") || isAbsolute(target))
            offences.push(`${relative(ROOT, file)} -> ${m[1]}`);
        }
    }
    expect(offences).toEqual([]);
  });

  const apis = fragmentIds
    .map((id) => join(FRAGMENTS, id, "src", "api.ts"))
    .filter((f) => existsSync(f) && statSync(f).isFile());

  test("an api.ts imports only the platform's types and tokens and other fragments' api", () => {
    // and the schema library its contracts are written in (ADR fragment-declaration-api, 11)
    const allowed =
      /^@statewalker\/(core\.sdk|core\.sdk\/schema|core\.a2ui|core\.runtime-storage)$|\/api$|^valibot$|^@valibot\/to-json-schema$/;
    const offences: string[] = [];
    // any package for its types; for values, only the model and other fragments' api
    for (const file of apis)
      for (const m of readFileSync(file, "utf8").matchAll(
        /^(?:import|export) (type )?[^"]*?from "([^"]+)"/gms,
      ))
        if (!m[1] && !allowed.test(m[2] ?? "")) offences.push(`${relative(ROOT, file)} -> ${m[2]}`);
    expect(offences).toEqual([]);
  });

  test("an api.ts takes only tokens, schema and storage types from @statewalker/core.sdk", () => {
    const sdk = join(ROOT, "packages", "core.sdk", "src");
    const exported = (file: string) =>
      [
        ...readFileSync(join(sdk, file), "utf8").matchAll(
          /^export (?:declare )?(?:const|function|interface|type|class|enum) ([A-Za-z0-9_]+)/gm,
        ),
      ].map((m) => m[1] ?? "");
    const allowed = new Set([
      ...exported("tokens.ts"),
      ...exported("json-schema.ts"),
      ...exported("storage.ts"),
      // the jobs' data types (JobInfo, JobDetail, …: statewalker/statewalker-root#880)
      ...exported("jobs.ts"),
      // what a visitor asks and is answered (statewalker/statewalker-root#1166)
      ...exported("visits.ts"),
      // core.sdk's own schema API (research 08), its builders `s` included
      ...exported("schema.ts"),
      // a server method's declared error across RPC (failed(), research 09; the ADR's amendment)
      "Failed",
    ]);
    expect(allowed.has("commandToken")).toBe(true);
    expect(apis.length).toBeGreaterThan(5);
    const offences = apis.flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(
          /^(?:import|export) (?:type )?\{([^}]*)\} from "@statewalker\/core\.sdk(\/[^"]*)?"/gms,
        ),
      ]
        .flatMap((m) =>
          // the archive's data types, as types alone (statewalker/statewalker-root#1102)
          m[2] === "/archive" && m[0].startsWith("import type ")
            ? []
            : m[2] && m[2] !== "/schema"
              ? [`@statewalker/core.sdk${m[2]}`]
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
        )
        .filter((name) => !allowed.has(name))
        .map((name) => `${relative(ROOT, file)} -> ${name}`),
    );
    expect(offences).toEqual([]);
  });

  test("an api.ts never imports the app runtime", () => {
    const offences = apis.flatMap((file) =>
      [
        ...readFileSync(file, "utf8").matchAll(
          /^(?:import|export) [^"]*?from "@statewalker\/core\.host[^"]*"/gms,
        ),
      ].map((m) => `${relative(ROOT, file)}: ${m[0]}`),
    );
    expect(offences).toEqual([]);
  });

  test("fragments' dependencies on each other form no cycle", () => {
    const edges = new Map<string, Set<string>>();
    for (const [, pkg] of manifests)
      edges.set(
        pkg.name,
        new Set(Object.keys(pkg.dependencies ?? {}).filter((d) => idOfPackage.has(d))),
      );
    const reach = (from: string, to: string, seen = new Set<string>()): boolean => {
      for (const n of edges.get(from) ?? []) {
        if (n === to) return true;
        if (seen.has(n)) continue;
        seen.add(n);
        if (reach(n, to, seen)) return true;
      }
      return false;
    };
    const cycles: string[] = [];
    for (const [a, outs] of edges)
      for (const b of outs) if (reach(b, a)) cycles.push(`${a} <-> ${b}`);
    expect(cycles).toEqual([]);
  });
});
