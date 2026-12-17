// The platform's one structure (statewalker/statewalker-root#836, ADR minimal-core): every core
// package, every fragment and every translation sidecar of the platform model follows one layout,
// one set of package.json fields and scripts, one README template, and the core stays a fixed list
// (a subset of the `core` family) that depends on nothing but the core and lower layers. The layouts are in statewalker-root
// subjects/platform/research/platform-review.md §3.
//
// Rules a module does not meet yet are listed in EXCEPTIONS with the review step that removes
// them. An exception that is no longer needed fails the test too, so the list only shrinks.
//
// Packages outside the `core.*` and `devkit.*` families are out of scope (the remaining old
// packages and `ui.view.shadcn`, statewalker-root#760). Every fragment folder is in scope: the
// old line's fragments are deleted (tests/retired.test.ts).

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { CORE as CORE_LIST, repoMap, withMap } from "../scripts/repo-map.mjs";

const ROOT = resolve(import.meta.dirname, "..");

/** The core: what every application needs and no fragment can provide (ADR minimal-core, 1). */
const CORE: string[] = CORE_LIST;

/**
 * `core.*` libraries outside the core (ADR minimal-core, 2): each has users beyond one fragment and
 * that fragment's dependants. Name → that reason.
 */
const FEATURE_LIBRARIES: Record<string, string> = {};

/**
 * The fragment a core package draws and may therefore name (ADR minimal-core, amendment of
 * 2026-12-17): the page's renderer draws the workbench's own surfaces, its chrome and its
 * settings dialog. Every other fragment brings its views through its client half.
 */
const RENDERS: Record<string, string[]> = {
  "core.workbench.view-shadcn": ["@statewalker/system.workbench"],
  // the page's runtime reports what a page item did through the workbench's notifications
  "core.page.browser": ["@statewalker/system.workbench"],
};

type Rule =
  | "layout"
  | "name"
  | "fields"
  | "scripts"
  | "exports"
  | "barrel"
  | "api"
  | "readme"
  | "core-list"
  | "core-deps"
  | "core-imports"
  | "core-keys";

/** An exception: the review step that removes it, and exactly the violations it allows. */
interface Exception {
  step: string;
  expect: string[];
}

const NOT_CORE = "neither in the core list nor a declared feature library (ADR minimal-core, 1-2)";

/** Module (folder name) → rule → the exception: its step and the violations it allows. */
const EXCEPTIONS: Record<string, Partial<Record<Rule, Exception>>> = {
  "core.edge-peers": {
    "core-list": {
      step: "the human (#836): leaves the core, as the library of a system.peers fragment, once #834 decides peer exposure",
      expect: [NOT_CORE],
    },
  },
};

type Kind = "library" | "fragment" | "sidecar";
interface Module {
  folder: string;
  dir: string;
  kind: Kind;
}

const isDir = (path: string) => existsSync(path) && statSync(path).isDirectory();
const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));
/** Every .ts/.tsx file under `dir`. */
const sourcesOf = (dir: string): string[] =>
  isDir(dir)
    ? readdirSync(dir, { recursive: true, encoding: "utf8" })
        .filter((f) => /\.tsx?$/.test(f))
        .map((f) => join(dir, f))
    : [];

function modules(): Module[] {
  const found: Module[] = [];
  for (const parent of ["packages", "packages-react"]) {
    for (const folder of readdirSync(join(ROOT, parent))) {
      const dir = join(ROOT, parent, folder);
      if (!existsSync(join(dir, "package.json"))) continue;
      if (/^(core|devkit)\./.test(folder) || CORE.includes(folder))
        found.push({ folder, dir: `${parent}/${folder}`, kind: "library" });
    }
  }
  for (const folder of readdirSync(join(ROOT, "fragments"))) {
    const dir = join(ROOT, "fragments", folder);
    if (!isDir(dir) || !existsSync(join(dir, "package.json"))) continue;
    const index = join(dir, "src/index.ts");
    const sidecar = existsSync(index) && read(index).includes("defineSidecar(");
    const kind: Kind = sidecar ? "sidecar" : "fragment";
    found.push({ folder, dir: `fragments/${folder}`, kind });
  }
  return found;
}

const ALL = modules();

/** The package name a module's folder maps to (ADRs fragment-and-key-naming 7, library-package-families 4). */
function packageName(m: Module): string {
  if (m.kind === "library" || m.folder.startsWith("system.")) return `@statewalker/${m.folder}`;
  return `@statewalker/fragment.${m.folder.replace(/^org\.statewalker\./, "")}`;
}

const SCRIPTS: Record<Kind, string[]> = {
  library: ["build", "dev", "test", "test:watch", "typecheck", "clean", "lint", "format"],
  fragment: ["build", "dev", "test", "test:watch", "typecheck", "clean", "lint", "format"],
  sidecar: ["build", "dev", "typecheck", "clean", "lint", "format"],
};

const SECTIONS = ["Provides", "Requires", "Use", "Test"];

/** The violations of one rule by one module; empty when it holds. */
const CHECKS: Record<Rule, (m: Module) => string[]> = {
  layout(m) {
    const base = ["README.md", "package.json", "src/index.ts", "tsconfig.json", "tsdown.config.ts"];
    const need = m.kind === "sidecar" ? base : [...base, "vitest.config.ts", "tests"];
    const missing = need.filter((f) => !existsSync(join(ROOT, m.dir, f)));
    // a fragment's translations are one sidecar, `<id>.l10n`, a `<locale>.json` per language (the
    // human, statewalker-root#851)
    if (m.kind === "sidecar") {
      if (!m.folder.endsWith(".l10n")) missing.push("the folder <host id>.l10n");
      const src = join(ROOT, m.dir, "src");
      if (!isDir(src) || !readdirSync(src).some((f) => /^[a-z]{2,3}(-[a-z0-9]+)*\.json$/.test(f)))
        missing.push("src/<locale>.json");
    }
    if (m.kind !== "sidecar" && isDir(join(ROOT, m.dir, "tests"))) {
      const tests = readdirSync(join(ROOT, m.dir, "tests")).filter((f) => /\.test\.tsx?$/.test(f));
      if (tests.length === 0) missing.push("tests/*.test.ts");
    }
    if (m.kind === "sidecar" && isDir(join(ROOT, m.dir, "tests"))) missing.push("(no tests/)");
    return missing.map((f) => `needs ${f}`);
  },
  name(m) {
    const name = json(join(ROOT, m.dir, "package.json")).name;
    return name === packageName(m) ? [] : [`is ${name}, should be ${packageName(m)}`];
  },
  fields(m) {
    const pkg = json(join(ROOT, m.dir, "package.json"));
    const errors: string[] = [];
    for (const key of ["version", "description", "license", "exports", "sideEffects"])
      if (pkg[key] === undefined || pkg[key] === "") errors.push(`no ${key}`);
    if (pkg.type !== "module") errors.push(`type is ${pkg.type}`);
    if (pkg.license !== undefined && pkg.license !== "MIT") errors.push(`license ${pkg.license}`);
    if (!pkg.author || typeof pkg.author !== "object" || !pkg.author.name) errors.push("no author");
    if (pkg.repository?.directory !== m.dir)
      errors.push(`repository.directory ${pkg.repository?.directory}`);
    if (!pkg.bugs?.url) errors.push("no bugs.url");
    if (
      pkg.homepage !==
      `https://github.com/statewalker/statewalker-platform/tree/main/${m.dir}#readme`
    )
      errors.push(`homepage ${pkg.homepage}`);
    // A React client half sits in client/ (fragment-and-key-naming, amendment 2026-12-17).
    const files = isDir(join(ROOT, m.dir, "client")) ? ["dist", "src", "client"] : ["dist", "src"];
    if (JSON.stringify(pkg.files) !== JSON.stringify(files))
      errors.push(`files ${JSON.stringify(pkg.files)}`);
    if (pkg.dependencies && Object.keys(pkg.dependencies).length === 0)
      errors.push("empty dependencies");
    return errors;
  },
  scripts(m) {
    const scripts = Object.keys(json(join(ROOT, m.dir, "package.json")).scripts ?? {});
    const want = SCRIPTS[m.kind];
    const missing = want.filter((s) => !scripts.includes(s)).map((s) => `no ${s}`);
    const extra = scripts.filter((s) => !want.includes(s)).map((s) => `extra ${s}`);
    return [...missing, ...extra];
  },
  exports(m) {
    const pkg = json(join(ROOT, m.dir, "package.json"));
    const tsdown = existsSync(join(ROOT, m.dir, "tsdown.config.ts"))
      ? read(join(ROOT, m.dir, "tsdown.config.ts"))
      : "";
    const errors: string[] = [];
    for (const [subpath, entry] of Object.entries<unknown>(pkg.exports ?? {})) {
      // A stylesheet is exported as its path.
      if (typeof entry === "string" && entry.endsWith(".css")) {
        if (!existsSync(join(ROOT, m.dir, entry))) errors.push(`${subpath}: ${entry} is missing`);
        continue;
      }
      if (typeof entry !== "object" || entry === null) {
        errors.push(`${subpath} is not {source, types, import, default}`);
        continue;
      }
      const e = entry as Record<string, string>;
      for (const c of ["source", "types", "import", "default"])
        if (!e[c]) errors.push(`${subpath} has no ${c}`);
      const source = e.source?.replace(/^\.\//, "");
      if (!source) continue;
      if (!existsSync(join(ROOT, m.dir, source))) errors.push(`${subpath}: ${source} is missing`);
      if (!tsdown.includes(`"${source}"`))
        errors.push(`${subpath}: ${source} is not a tsdown entry`);
    }
    if (m.kind !== "sidecar" && pkg.exports?.["."] === undefined) errors.push("no . export");
    if (m.kind === "sidecar" && Object.keys(pkg.exports ?? {}).join() !== ".")
      errors.push("a sidecar exports . only");
    return errors;
  },
  barrel(m) {
    if (m.kind !== "library") return [];
    const index = join(ROOT, m.dir, "src/index.ts");
    if (!existsSync(index)) return [];
    const code = read(index)
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/.*$/gm, "")
      .replace(/export\s+(type\s+)?(\*|\{[^}]*\})(\s+as\s+\w+)?\s+from\s+["'][^"']+["'];?/g, "")
      .replace(/import\s+["'][^"']+["'];?/g, "")
      .trim();
    return code === "" ? [] : ["src/index.ts holds code, not only re-exports"];
  },
  api(m) {
    if (m.kind !== "fragment") return [];
    const api = join(ROOT, m.dir, "src/api.ts");
    const errors: string[] = [];
    if (!existsSync(api)) return ["no src/api.ts"];
    const id = /export const ID\s*=\s*"([^"]+)"/.exec(read(api))?.[1];
    if (id !== m.folder) errors.push(`api.ts ID is ${id}, should be ${m.folder}`);
    const pkg = json(join(ROOT, m.dir, "package.json"));
    if (pkg.exports?.["./api"]?.source !== "./src/api.ts")
      errors.push("no ./api export of src/api.ts");
    return errors;
  },
  readme(m) {
    const path = join(ROOT, m.dir, "README.md");
    if (!existsSync(path)) return ["no README.md"];
    const lines = read(path).split("\n");
    const errors: string[] = [];
    if (lines[0] !== `# ${packageName(m)}`) errors.push(`title is "${lines[0]}"`);
    const firstText = lines.slice(1).find((l) => l.trim() !== "");
    if (!firstText || firstText.startsWith("#")) errors.push("no sentence under the title");
    const headings = lines.filter((l) => l.startsWith("## ")).map((l) => l.slice(3).trim());
    if (m.kind === "sidecar") {
      if (headings.length > 0) errors.push("a sidecar's README is its title and one line");
      return errors;
    }
    const order = SECTIONS.map((s) => headings.indexOf(s));
    for (const [i, s] of SECTIONS.entries()) if (order[i] === -1) errors.push(`no "## ${s}"`);
    const present = order.filter((i) => i !== -1);
    if (present.some((v, i) => i > 0 && v < (present[i - 1] ?? 0)))
      errors.push("sections out of order");
    return errors;
  },
  "core-list"(m) {
    // devkit.* is the platform's tooling family (library-package-families, amended for #836)
    if (m.kind !== "library" || m.folder.startsWith("devkit.")) return [];
    if (CORE.includes(m.folder) || FEATURE_LIBRARIES[m.folder]) return [];
    return ["neither in the core list nor a declared feature library (ADR minimal-core, 1-2)"];
  },
  "core-deps"(m) {
    if (m.kind !== "library") return [];
    const pkg = json(join(ROOT, m.dir, "package.json"));
    const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
    if (!CORE.includes(m.folder)) return [];
    return deps.flatMap((d) => {
      if (/^@statewalker\/(system|fragment)\./.test(d))
        return RENDERS[m.folder]?.includes(d) ? [] : [`depends on the fragment ${d}`];
      const name = d.replace(/^@statewalker\//, "");
      if (/^(core|devkit)\./.test(name) && !CORE.includes(name))
        return [`depends on ${d}, which is not core`];
      return [];
    });
  },
  "core-imports"(m) {
    // A core package's sources import no fragment, and a host no other host: a host enables only
    // its own runtime's backends (ADR minimal-core, 2-3).
    if (!CORE.includes(m.folder)) return [];
    const host = /^core\.host\.(.+)$/.exec(m.folder)?.[1];
    return sourcesOf(join(ROOT, m.dir, "src")).flatMap((file) =>
      [...read(file).matchAll(/(?:from|import)\s*\(?\s*["'](@statewalker\/[^"']+)["']/g)]
        .map((x) => x[1] ?? "")
        .filter(
          (spec) =>
            (/^@statewalker\/(system|fragment)\./.test(spec) &&
              !RENDERS[m.folder]?.some((r) => spec === r || spec.startsWith(`${r}/`))) ||
            (host !== undefined &&
              /^@statewalker\/core\.host\./.test(spec) &&
              !spec.startsWith(`@statewalker/core.host.${host}`)),
        )
        .map((spec) => `${file.slice(join(ROOT, m.dir).length + 1)} imports ${spec}`),
    );
  },
  "core-keys"(m) {
    // A core package's sources name no fragment's key in a string ("system.files/delete"): the
    // fragment says it (a menu item's `destructive`), or its client half does (ADR minimal-core, 3).
    if (!CORE.includes(m.folder)) return [];
    const allowed = (RENDERS[m.folder] ?? []).map((r) => r.replace("@statewalker/", ""));
    const code = (file: string) =>
      read(file)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/(^|[^:"'`])\/\/.*$/gm, "$1");
    return sourcesOf(join(ROOT, m.dir, "src")).flatMap((file) =>
      [...code(file).matchAll(/["'`]((?:system|org\.statewalker)\.[a-z0-9.-]+)\/[a-z0-9.-]+["'`]/g)]
        .filter((x) => !allowed.includes(x[1] ?? ""))
        .map((x) => `${file.slice(join(ROOT, m.dir).length + 1)} names ${x[0]}`),
    );
  },
};

const RULES = Object.keys(CHECKS) as Rule[];

describe("the platform's one structure", () => {
  it("finds the modules", () => {
    expect(ALL.filter((m) => m.kind === "library").length).toBeGreaterThan(5);
    expect(ALL.filter((m) => m.kind === "fragment").length).toBeGreaterThan(5);
    expect(ALL.filter((m) => m.kind === "sidecar").length).toBeGreaterThan(5);
  });

  for (const rule of RULES) {
    it(`rule ${rule}: every module meets it, but for exactly the violations its exception lists`, () => {
      const failures: string[] = [];
      for (const m of ALL) {
        const violations = CHECKS[rule](m);
        const excepted = EXCEPTIONS[m.folder]?.[rule];
        const allowed = new Set(excepted?.expect ?? []);
        const unexpected = violations.filter((v) => !allowed.has(v));
        if (unexpected.length > 0) failures.push(`${m.dir}: ${unexpected.join("; ")}`);
        const gone = [...allowed].filter((v) => !violations.includes(v));
        if (gone.length > 0)
          failures.push(
            `${m.dir}: no longer "${gone.join("; ")}"; shrink its exception (${excepted?.step})`,
          );
        if (excepted && excepted.expect.length === 0)
          failures.push(`${m.dir}: an exception of "${rule}" must list what it allows`);
      }
      expect(failures).toEqual([]);
    });
  }

  it("the README's map lists every module as its package.json describes it (pnpm run map)", () => {
    const readme = read(join(ROOT, "README.md"));
    expect(readme).toBe(withMap(readme, repoMap(ROOT)));
  });

  it("the map lists each translated fragment's languages, from its sidecar's <locale>.json files", () => {
    const map = repoMap(ROOT);
    const wrong = ALL.filter((m) => m.kind === "sidecar").flatMap((m) => {
      const host = m.folder.replace(/\.l10n$/, "");
      const want = readdirSync(join(ROOT, m.dir, "src"))
        .filter((f) => f.endsWith(".json"))
        .map((f) => f.replace(/\.json$/, ""))
        .sort()
        .join(", ");
      const entry = map.split("\n").find((l) => l.includes(`](fragments/${host})`));
      return entry?.includes(`Translations: ${want}.`) ? [] : [`${host}: ${want}`];
    });
    expect(wrong).toEqual([]);
  });

  it("every exception names a module and a rule that exist", () => {
    const folders = new Set(ALL.map((m) => m.folder));
    const unknown = Object.entries(EXCEPTIONS).flatMap(([folder, rules]) => [
      ...(folders.has(folder) ? [] : [`${folder}: no such module`]),
      ...Object.keys(rules)
        .filter((r) => !RULES.includes(r as Rule))
        .map((r) => `${folder}: no rule ${r}`),
    ]);
    expect(unknown).toEqual([]);
  });

  it("every core package exists, apart from those listed as still to be created", () => {
    const missing = CORE.filter(
      (name) =>
        !existsSync(join(ROOT, "packages", name)) &&
        !existsSync(join(ROOT, "packages-react", name)),
    );
    expect(missing).toEqual(TO_CREATE);
  });
});

/** Core packages the review's steps still have to create. */
const TO_CREATE: string[] = [];
