// The platform's one structure (statewalker/statewalker-root#836, ADR minimal-core): every core
// package, every fragment and every translation sidecar of the platform model follows one layout,
// one set of package.json fields and scripts, one README title, and the core stays a fixed list
// (a subset of the `core` family) that depends on nothing but the core and lower layers. The layouts are in statewalker-root
// subjects/platform/research/platform-review.md §3.
//
// Rules a module does not meet yet are listed in EXCEPTIONS with the review step that removes
// them. An exception that is no longer needed fails the test too, so the list only shrinks.
//
// Packages outside the `core.*` and `devkit.*` families are out of scope (the remaining old
// packages and `core.ui.view-shadcn`, statewalker-root#760). Every fragment folder is in scope: the
// old line's fragments are deleted (tests/retired.test.ts).

import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { LOADED_WORKER_MEMORY_MB } from "../packages/core.host.workerd/src/workerd-config.js";
import { CORE as CORE_LIST, repoMap, withMap } from "../scripts/repo-map.mjs";

const ROOT = resolve(import.meta.dirname, "..");

const git = (...args: string[]): string[] =>
  execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).split("\n").filter(Boolean);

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
  // and ./connection reports what a page item did through the workbench's notifications
  "core.shell.browser": ["@statewalker/system.workbench"],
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
  | "l10n"
  | "core-list"
  | "core-deps"
  | "core-imports"
  | "core-keys";

/** An exception: the review step that removes it, and exactly the violations it allows. */
interface Exception {
  step: string;
  expect: string[];
}

/** Module (folder name) → rule → the exception: its step and the violations it allows. */
const EXCEPTIONS: Record<string, Partial<Record<Rule, Exception>>> = {};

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
  for (const parent of ["packages"]) {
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

/** The violations of one rule by one module; empty when it holds. */
const CHECKS: Record<Rule, (m: Module) => string[]> = {
  layout(m) {
    const base = ["README.md", "package.json", "src/index.ts", "tsconfig.json", "tsdown.config.ts"];
    const need = m.kind === "sidecar" ? base : [...base, "vitest.config.ts", "tests"];
    const missing = need.filter((f) => !existsSync(join(ROOT, m.dir, f)));
    // a fragment's default translations are one sidecar, `<id>.l10n`, a `<locale>.json` per
    // language (the human, statewalker-root#851), shipped as its package's ./l10n entry (rule
    // "l10n", statewalker-root#951): a sidecar package gives one more language, `<id>.l10n-<locale>`
    if (m.kind === "sidecar") {
      if (!/\.l10n-[a-z0-9-]+$/.test(m.folder))
        missing.push("the folder <host id>.l10n-<locale> (a default sidecar is its host's ./l10n)");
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
      // A stylesheet, a JSON Schema or a WASM module is exported as its path.
      if (typeof entry === "string" && /\.(css|schema\.json|wasm)$/.test(entry)) {
        if (!existsSync(join(ROOT, m.dir, entry))) errors.push(`${subpath}: ${entry} is missing`);
        continue;
      }
      // A fragment's manifest, read where its halves are paired for its version (prototype P1).
      if (subpath === "./package.json" && entry === "./package.json") continue;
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
    // a sidecar's README is its title and one line; every other module's sections, their order
    // and their generated parts are tests/module-docs.test.ts's (docs/module-readme.md)
    if (m.kind === "sidecar" && headings.length > 0)
      errors.push("a sidecar's README is its title and one line");
    return errors;
  },
  l10n(m) {
    // A fragment's default sidecar (`<id>.l10n`) is its package's ./l10n entry, src/l10n/: its
    // sidecar's index.ts and a `<locale>.json` per language (ADR packaging-and-first-publish 7,
    // statewalker-root#951). It is still installed and removed on its own, so nothing else of
    // the fragment imports it.
    if (m.kind !== "fragment") return [];
    const dir = join(ROOT, m.dir, "src/l10n");
    const entry = json(join(ROOT, m.dir, "package.json")).exports?.["./l10n"];
    if (!isDir(dir)) return entry ? ["a ./l10n export without src/l10n/"] : [];
    const errors: string[] = [];
    if (entry?.source !== "./src/l10n/index.ts")
      errors.push("no ./l10n export of src/l10n/index.ts");
    const index = join(dir, "index.ts");
    if (!existsSync(index) || !read(index).includes("defineSidecar("))
      errors.push("src/l10n/index.ts defines no sidecar");
    if (!readdirSync(dir).some((f) => /^[a-z]{2,3}(-[a-z0-9]+)*\.json$/.test(f)))
      errors.push("no src/l10n/<locale>.json");
    for (const file of sourcesOf(join(ROOT, m.dir, "src")).filter((f) => !f.startsWith(dir)))
      if (/(?:from|import)\s*\(?\s*["']\.\/l10n\//.test(read(file)))
        errors.push(`${file.slice(join(ROOT, m.dir).length + 1)} imports the sidecar`);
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
    expect(
      ALL.filter((m) => m.kind === "fragment" && isDir(join(ROOT, m.dir, "src/l10n"))).length,
    ).toBeGreaterThan(5);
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
    const translated = ALL.filter(
      (m) => m.kind === "fragment" && isDir(join(ROOT, m.dir, "src/l10n")),
    );
    const wrong = translated.flatMap((m) => {
      const host = m.folder;
      const want = readdirSync(join(ROOT, m.dir, "src/l10n"))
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
    const missing = CORE.filter((name) => !existsSync(join(ROOT, "packages", name)));
    expect(missing).toEqual(TO_CREATE);
  });
});

/** Core packages the review's steps still have to create. */
const TO_CREATE: string[] = [];

// Logical CSS (statewalker/statewalker-root#914, ADR rtl-and-white-labelling decision 4): the
// kit, the page's renderer (its styles.css too) and our fragments' client halves use logical
// utilities and properties (`ms-`, `ps-`, `inset-s-`, `text-start`, `border-s`, `rounded-s`,
// `paddingInlineStart`, `margin-inline-start`), never physical ones (`ml-`, `pl-`, `left-`,
// `text-left`, `border-l`, `paddingLeft`, `margin-left`), so they follow the page's direction.
// PHYSICAL_CSS_EXCEPTIONS lists exactly what stays physical and why; an entry no longer needed
// fails too, so the list only shrinks.

/** A physical Tailwind utility in a class string (`ml-2`, `hover:pl-4`, `-ml-3`, `text-left`,
 * `border-l`, `rounded-tr-md`); a bare `left` or `right` (a value, not a class) is not one. */
const PHYSICAL_UTILITY =
  /(?<![\w./-])(?:[\w[\]&:>*@=()/.-]+:)?!?-?(?:(?:m[lr]|p[lr]|left|right|scroll-[mp][lr])-[\w./[\]%()-]+|(?:border-[lr]|rounded-(?:[lr]|[tb][lr]))(?:-[\w./[\]%()-]+)?|text-(?:left|right)|float-(?:left|right))(?![\w-])/g;
/** A physical inline style in JSX (`paddingLeft:`, `style={{ left: … }}`). */
const PHYSICAL_STYLE =
  /\b(?:margin|padding|border)(?:Left|Right)\w*\s*:|style=\{\{[^}]*?\b(?:left|right)\s*:/g;
/** A physical property in a stylesheet. */
const PHYSICAL_PROPERTY =
  /\b(?:margin|padding|border|scroll-margin|scroll-padding)-(?:left|right)\b|(?<![\w-])(?:left|right)\s*:|text-align\s*:\s*(?:left|right)\b|float\s*:\s*(?:left|right)\b/g;

/** The physical CSS in a source (`.css` or `.ts(x)`), as `<line>: <match>`; comments skipped. */
function physicalCss(text: string, css: boolean): string[] {
  const found: string[] = [];
  text.split("\n").forEach((line, i) => {
    if (/^\s*(\/\/|\*|\/\*)/.test(line)) return;
    const hits = css
      ? [...line.matchAll(PHYSICAL_PROPERTY)]
      : [...line.matchAll(PHYSICAL_UTILITY), ...line.matchAll(PHYSICAL_STYLE)];
    for (const m of hits) found.push(`${i + 1}: ${m[0]}`);
  });
  return found;
}

/** Where the rule holds: the kit, the page's renderer and every fragment's client half. */
function logicalCssSources(): string[] {
  const walk = (dir: string): string[] =>
    isDir(dir)
      ? readdirSync(dir, { recursive: true, encoding: "utf8" })
          .filter((f) => /\.(tsx?|css)$/.test(f) && !/\.test\./.test(f))
          .filter((f) => !/(^|\/)(node_modules|dist|build)\//.test(f))
          .map((f) => join(dir, f))
      : [];
  const fragments = readdirSync(join(ROOT, "fragments")).map((f) =>
    join(ROOT, "fragments", f, "client"),
  );
  return [
    join(ROOT, "packages/core.ui.view-shadcn/src"),
    join(ROOT, "packages/core.shell.browser/src"),
    ...fragments,
  ].flatMap(walk);
}

/** File (from the repository's root) → the physical CSS it keeps, exactly (the matches, without
 * their lines), and why. */
const PHYSICAL_CSS_EXCEPTIONS: Record<string, { why: string; expect: string[] }> = {
  "fragments/org.statewalker.maps/client/places.ts": {
    why: "MapLibre moves a marker from the map's left upper corner; its name is centred with left-1/2 and -translate-x-1/2",
    expect: ["left-0", "left-1/2"],
  },
  "fragments/org.statewalker.maps/client/note.tsx": {
    why: "places on a picture of a map, whose x runs from the left in every language",
    expect: ["style={{ left:"],
  },
  "packages/core.shell.browser/src/shell/chart-plot.ts": {
    why: "Observable Plot's options for a drawing that runs from the left in every language",
    expect: ["marginLeft:", "marginRight:"],
  },
  "packages/core.ui.view-shadcn/src/internal/components/alert-dialog.tsx": {
    why: "centred with left-[50%] and translate-x-[-50%]: the same in either direction",
    expect: ["left-[50%]"],
  },
  "packages/core.ui.view-shadcn/src/internal/components/dialog.tsx": {
    why: "centred with left-[50%] and translate-x-[-50%]: the same in either direction",
    expect: ["left-[50%]"],
  },
  "packages/core.ui.view-shadcn/src/internal/components/radio-group.tsx": {
    why: "the dot centred with left-1/2 and -translate-x-1/2",
    expect: ["left-1/2"],
  },
  "fragments/org.statewalker.fsm-process/client/debug/flame-tracks.tsx": {
    why: "the debugger's time axis, drawn left to right (dir=ltr): x from the time and the pointer's clientX",
    expect: Array(8).fill("style={{ left:"),
  },
  "packages/core.ui.view-shadcn/src/internal/components/point-menu.tsx": {
    why: "opens at the pointer's clientX, a physical coordinate",
    expect: ["style={{ left:"],
  },
};

/** The applications whose loaded Workers need more than the platform's limit, and why. */
const MORE_MEMORY: Record<string, number> = {
  // the speech model of org.statewalker.transcripts takes about 600 MB
  "apps/kitchen-sink/wrangler.jsonc": 1024,
};

describe("the memory limit of loaded Workers", () => {
  it("is the platform's in every wrangler.jsonc that binds a Worker Loader, but where a model needs more", () => {
    const configs = git("ls-files", "*wrangler.jsonc").filter(
      // Cloudflare fixes the memory of a Worker, and its configuration has no such field
      (file) => file !== "packages/devkit.app.node/tests/cloudflare/wrangler.jsonc",
    );
    const limits = configs.flatMap((file) =>
      [...readFileSync(join(ROOT, file), "utf8").matchAll(/"worker_loaders": (\[.*\])/g)].map(
        ([, loaders]) => [file, JSON.parse(loaders as string)],
      ),
    );
    expect(limits.length).toBeGreaterThan(0);
    for (const [file, loaders] of limits)
      expect(loaders, file).toEqual([
        {
          binding: "LOADER",
          limits: { memory_mb: MORE_MEMORY[file as string] ?? LOADED_WORKER_MEMORY_MB },
        },
      ]);
  });
});

describe("logical CSS (statewalker/statewalker-root#914)", () => {
  it("refuses a planted physical utility, style or property, and passes their logical forms", () => {
    expect(
      physicalCss('<div className="ml-2 hover:pl-4 -mr-1 text-left border-l" />', false),
    ).toEqual(["1: ml-2", "1: hover:pl-4", "1: -mr-1", "1: text-left", "1: border-l"]);
    expect(physicalCss("<a className={cn('absolute right-0', x)} />", false)).toEqual([
      "1: right-0",
    ]);
    expect(physicalCss("<div style={{ paddingLeft: 4 }} />", false)).toEqual(["1: paddingLeft:"]);
    expect(physicalCss(".a {\n  margin-left: 1em;\n  text-align: right;\n}", true)).toEqual([
      "2: margin-left",
      "3: text-align: right",
    ]);
    expect(
      physicalCss(
        '<div className="ms-2 ps-4 -me-1 text-start border-s inset-e-0" style={{ paddingInlineStart: 4 }} />',
        false,
      ),
    ).toEqual([]);
    // a value that is no class: DockView's "left", a key name, a status
    expect(physicalCss('const d = "left"; if (k === "ArrowRight") act("right");', false)).toEqual(
      [],
    );
  });

  it("finds no physical CSS in the kit, the page's renderer or a fragment's client half", () => {
    const found: Record<string, string[]> = {};
    for (const file of logicalCssSources()) {
      const hits = physicalCss(read(file), file.endsWith(".css"));
      if (hits.length) found[file.slice(ROOT.length + 1)] = hits;
    }
    // an exception names what it keeps, not where: the lines move
    const kept = (file: string) => (found[file] ?? []).map((h) => h.replace(/^\d+: /, ""));
    const allowed = Object.fromEntries(
      Object.entries(PHYSICAL_CSS_EXCEPTIONS).map(([file, e]) => [file, e.expect]),
    );
    const unexcused = Object.fromEntries(
      Object.entries(found).filter(([file]) => !(file in PHYSICAL_CSS_EXCEPTIONS)),
    );
    expect(unexcused).toEqual({});
    expect(Object.fromEntries(Object.keys(allowed).map((f) => [f, kept(f)]))).toEqual(allowed);
  });
});
