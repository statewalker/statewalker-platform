// The module READMEs' generated parts (statewalker/statewalker-root#895). Every package, fragment
// and application has a README in one template (docs/module-readme.md); two of its parts are read
// from the code, between markers, so they cannot drift from it:
//
// - `provides` (fragments and applications, in "## Provides"): a fragment's commands, views, menu
//   items and their keys, settings, adapters, default path rules, server and client halves and the
//   tokens it requires, read from its definition without running it (as core.sdk's
//   `providedIds`); an application's fragments, initial layout, brand and hosts.
// - `layer` ("## Layer", every module): its layer, and the modules it builds on and that use it,
//   from the package.json dependencies.
//
// `pnpm run docs` writes them, and the tables of docs/reference/command-tags.md
// (command-words.ts); tests/module-docs.test.ts fails when a README is not current, has no
// part of the template, or has no example under "## Use".

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { tagsPage } from "./command-words.js";

// The shapes it reads, as core.sdk defines them (`@statewalker/core.sdk`'s Fragment,
// Contribution and Application), kept loose: the repository's root does not depend on core.sdk.
interface Token {
  kind: string;
  id: string;
}
// biome-ignore lint/suspicious/noExplicitAny: a contribution of any kind, read field by field
type Contribution = { kind: string } & Record<string, any>;
interface AnyFragment {
  id: string;
  settings?: Record<string, unknown>;
  rules?: readonly { path: string; mode: string; role?: string; agent?: true }[];
  requires?: readonly Token[];
  server?: Record<string, unknown>;
  assets?: readonly string[];
  bindings?: Record<string, unknown>;
  client?: { source: string; components: string[]; entries?: Record<string, string> };
  contributes?: readonly Contribution[];
}
interface Application {
  id: string;
  version: string;
  title?: string;
  fragments: string[];
  features?: string[];
  settings?: Record<string, unknown>;
  layout?: { command: string; zone?: string }[];
}

/** The template's sections, in their order (docs/module-readme.md). */
export const SECTIONS = ["Provides", "Requires", "Use", "Test", "Layer"];

export type Kind = "library" | "fragment" | "sidecar" | "app";
export interface Module {
  /** Its folder's name (`core.sdk`, `org.statewalker.git`, `chat`). */
  folder: string;
  /** Its folder from the repository's root (`fragments/org.statewalker.git`). */
  dir: string;
  kind: Kind;
  /** Its package's name. */
  name: string;
  /** Its package.json dependencies and peer dependencies (not its dev dependencies). */
  deps: string[];
}

const read = (path: string) => readFileSync(path, "utf8");
const json = (path: string) => JSON.parse(read(path));

/** Every package, fragment, translation sidecar and application of the repository. */
export function listModules(root: string): Module[] {
  const found: Module[] = [];
  const add = (parent: string, kindOf: (dir: string) => Kind) => {
    for (const folder of readdirSync(join(root, parent)).sort()) {
      const dir = `${parent}/${folder}`;
      if (!existsSync(join(root, dir, "package.json"))) continue;
      const pkg = json(join(root, dir, "package.json"));
      const deps = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
      found.push({ folder, dir, kind: kindOf(dir), name: pkg.name, deps });
    }
  };
  add("packages", () => "library");
  add("fragments", (dir) => {
    const index = join(root, dir, "src/index.ts");
    return existsSync(index) && read(index).includes("defineSidecar(") ? "sidecar" : "fragment";
  });
  add("apps", () => "app");
  return found;
}

// ---- the layers ---------------------------------------------------------------------------------

/** The platform's layers, the lowest first (docs/module-readme.md). */
export const LAYERS: { name: string; what: string; has: (m: Module) => boolean }[] = [
  {
    name: "Model",
    what: "the fragment format, the registry, the workspace, access and the files registry; no host, no UI",
    has: (m) => m.folder === "core.sdk",
  },
  {
    name: "Runtime",
    what: "what every host shares: the app runtime's cells (Durable Objects), their RPC, jobs, the view hub and the one HTTP entry (./edge)",
    has: (m) => m.folder === "core.host",
  },
  {
    name: "Hosts",
    what: "where the runtime runs: Node in process, workerd, Cloudflare and CellB, the browser",
    has: (m) => m.folder.startsWith("core.host."),
  },
  {
    name: "Page",
    what: "the page's connection to its runtime and the React renderer that draws the view objects",
    has: (m) => ["core.shell.browser", "core.ui.view-shadcn"].includes(m.folder),
  },
  {
    name: "Core fragments",
    what: "the fragments every application runs: files, explorer, workbench, languages, S3, peers",
    has: (m) => m.kind === "fragment" && m.folder.startsWith("system."),
  },
  {
    name: "Feature fragments",
    what: "what an application is made of: editors, viewers, git, search, agents, builders",
    has: (m) => m.kind === "fragment" && m.folder.startsWith("org.statewalker."),
  },
  {
    name: "Applications",
    what: "configurations of fragments, each with its hosts, its page and its tests",
    has: (m) => m.kind === "app",
  },
];

/** Beside the layers: the tooling that builds and runs applications, never loaded by one. */
export const TOOLING = {
  name: "Tooling",
  what: "builds and runs applications on every host; never loaded by one",
  has: (m: Module) => m.folder.startsWith("devkit."),
};

/** Beside the layers too: code that several fragments are built with. It knows nothing of the platform. */
export const SHARED = {
  name: "Shared code",
  what: "a library that several fragments are built with; it knows nothing of the platform",
  has: (m: Module) => m.folder.startsWith("geo."),
};

const layerOf = (m: Module) => {
  const at = LAYERS.findIndex((l) => l.has(m));
  return at >= 0
    ? { ...(LAYERS[at] as (typeof LAYERS)[0]), at }
    : { ...(SHARED.has(m) ? SHARED : TOOLING), at: -1 };
};

/** How a module names another in its README: its folder, or `apps/<name>`. */
const label = (m: Module) => (m.kind === "app" ? `apps/${m.folder}` : m.folder);
const link = (from: Module, to: Module) =>
  `[\`${label(to)}\`](${relative(from.dir, to.dir).split("\\").join("/")})`;

/** The `layer` part of a module's README. */
export function layerPart(m: Module, all: Module[]): string {
  const layer = layerOf(m);
  const byName = new Map(all.filter((x) => x.kind !== "sidecar").map((x) => [x.name, x]));
  const below = m.deps.flatMap((d) => {
    const x = byName.get(d);
    return x && x !== m ? [x] : [];
  });
  const above = all.filter((x) => x.kind !== "sidecar" && x !== m && x.deps.includes(m.name));
  const list = (ms: Module[]) => (ms.length ? ms.map((x) => link(m, x)).join(", ") : "nothing");
  const where =
    layer.at >= 0
      ? `**${layer.name}**, layer ${layer.at + 1} of ${LAYERS.length}: ${layer.what}.`
      : `**${layer.name}**, beside the layers: ${layer.what}.`;
  return [where, "", `- Builds on: ${list(below)}.`, `- Used by: ${list(above)}.`].join("\n");
}

// ---- a fragment's provides ----------------------------------------------------------------------

/** Where core.sdk's `defineServer` keeps a server part's Workflows. */
const WORKFLOWS = Symbol.for("statewalker.core.sdk.workflows");

/** A fragment's contributions, read without running it: they are data (`contributes: [...]`). */
export function contributionsOf(fragment: AnyFragment): Contribution[] {
  return [...(fragment.contributes ?? [])];
}

const code = (s: string) => `\`${s}\``;
const cell = (s: string | undefined) => (s ?? "").replace(/\|/g, "\\|").replace(/\n/g, " ");
const local = (id: string, owner: string) =>
  id.startsWith(`${owner}/`) ? id.slice(owner.length + 1) : id;
const MENUS: Record<string, string> = {
  file: "File",
  edit: "Edit",
  view: "View",
  help: "Help",
  settings: "the settings dialog",
};
const value = (v: unknown) => {
  const s = JSON.stringify(v);
  if (s === undefined) return "";
  if (s.length <= 40) return code(s);
  return Array.isArray(v) ? "a list" : "an object";
};

/** The `provides` part of a fragment's README. */
export function fragmentPart(fragment: AnyFragment): string {
  const id = fragment.id;
  const cs = contributionsOf(fragment);
  const out: string[] = [];
  const section = (title: string, lines: string[], note = "") => {
    if (lines.length === 0) return;
    out.push(`**${title}**${note}`, "", ...lines, "");
  };

  const commands = cs.flatMap((c) => (c.kind === "command" ? [c] : []));
  // each command's declared errors (`errors` on its token), in a column of their own when any
  // command of the fragment declares one (statewalker/statewalker-root#1010)
  const errorsOf = (c: (typeof commands)[number]) =>
    Object.keys(c.errors ?? {})
      .map(code)
      .join(", ");
  const withErrors = commands.some((c) => errorsOf(c));
  section(
    "Commands",
    commands.length
      ? [
          `| Command | Title | Access | Exposed to |${withErrors ? " Errors |" : ""}`,
          `| --- | --- | --- | --- |${withErrors ? " --- |" : ""}`,
          ...commands.map((c) => {
            const also = [...(c.expose ?? [])];
            if (c.http) also.push(`HTTP ${c.http.method} ${c.http.path}`);
            const errors = withErrors ? ` ${cell(errorsOf(c))} |` : "";
            return `| ${code(local(c.id, id))} | ${cell(c.title)} | ${c.access ?? "write"} | ${cell(also.join(", "))} |${errors}`;
          }),
        ]
      : [],
    ` (${code(`${id}/<name>`)})`,
  );

  const views = cs.flatMap((c) => (c.kind === "viewType" ? [c] : []));
  section("View types", views.length ? [views.map((v) => code(v.type)).join(", ")] : []);

  // a command's own items come in its declaration (`command(Token, run, { menu })`)
  const menus = cs.flatMap((c) =>
    c.kind === "menu" ? [c] : c.kind === "command" ? [...(c.menus ?? [])] : [],
  );
  const menuNames = [...new Set(menus.map((m) => m.menu))];
  section(
    "Menu items and keys",
    menuNames.map((name) => {
      const items = menus
        .filter((m) => m.menu === name)
        .map((m) => {
          const extra = [code(local(m.command, id))];
          if (m.key) extra.push(`key ${code(m.key)}`);
          return `${m.title} (${extra.join(", ")})`;
        });
      return `- ${MENUS[name] ?? code(name)}: ${items.join("; ")}`;
    }),
  );

  const adapters = cs.flatMap((c) => (c.kind === "adapter" ? [c] : []));
  section(
    "Adapters and resource views",
    adapters.length
      ? [
          "| Adapter | On | For | View |",
          "| --- | --- | --- | --- |",
          ...adapters.map((a) => {
            const forWhat = [
              ...(a.mime ?? []),
              ...(a.extensions ?? []).map((e: string) => `.${e}`),
            ];
            return `| ${code(a.id)} | ${a.level} | ${cell(forWhat.join(", ") || "any")} | ${a.view ? code(a.view) : ""} |`;
          }),
        ]
      : [],
  );

  const specs = new Map(cs.flatMap((c) => (c.kind === "setting" ? [[c.key, c] as const] : [])));
  const settings = Object.entries(fragment.settings ?? {});
  section(
    "Settings",
    settings.length
      ? [
          "| Setting | Default | In the settings dialog |",
          "| --- | --- | --- |",
          ...settings.map(([key, v]) => {
            const spec = specs.get(key);
            const shown = spec
              ? `${cell(spec.title)} (${spec.type}, group ${code(spec.group)})`
              : "no";
            return `| ${code(`${id}/${key}`)} | ${value(v)} | ${shown} |`;
          }),
        ]
      : [],
  );

  section(
    "Default path rules",
    (fragment.rules ?? []).map(
      (r) =>
        `- ${code(r.path)}: ${r.mode}${r.role ? ` for ${r.role}s` : ""}${r.agent ? " for agents" : ""}`,
    ),
  );

  const halves: string[] = [];
  const methods = Object.keys(fragment.server ?? {});
  if (methods.length)
    halves.push(`- Server part (its fragment instance): ${methods.map(code).join(", ")}.`);
  if (fragment.client) {
    const comps = fragment.client.components;
    const entries = Object.keys(fragment.client.entries ?? {});
    halves.push(
      `- Client half (${code(fragment.client.source)}): ${comps.length ? `the components ${comps.map(code).join(", ")}` : "no components of its own"}${entries.length ? `; pages ${entries.map(code).join(", ")}` : ""}.`,
    );
  }
  const bindings = Object.entries(fragment.bindings ?? {}).filter(([, v]) => v);
  if (bindings.length)
    halves.push(
      `- Host bindings (its server part's context): ${bindings.map(([k]) => code(`ctx.${k}`)).join(", ")}.`,
    );
  if (fragment.assets?.length) halves.push(`- Assets: ${fragment.assets.map(code).join(", ")}.`);
  section("Halves", halves);

  const requires = fragment.requires ?? [];
  section(
    "Requires",
    requires.length ? [requires.map((t) => `${code(t.id)} (${t.kind})`).join(", ")] : [],
  );

  if (out.length === 0) return "Nothing it contributes is read from its definition.";
  return out.join("\n").trimEnd();
}

// ---- an application's provides ------------------------------------------------------------------

/** The `provides` part of an application's README. */
export function appPart(app: Application, m: Module, all: Module[], hosts: string[]): string {
  const byFolder = new Map(all.map((x) => [x.folder, x]));
  const frag = (fid: string) => {
    const x = byFolder.get(fid);
    return x ? link(m, x) : code(fid);
  };
  const out = [
    `**Application** ${code(app.id)}${app.title ? `, "${app.title}"` : ""}, version ${app.version}.`,
    "",
    `**Fragments:** ${app.fragments.map(frag).join(", ")}.`,
  ];
  if (app.features?.length) out.push("", `**Features:** ${app.features.map(code).join(", ")}.`);
  if (app.layout?.length)
    out.push(
      "",
      `**Opens on:** ${app.layout.map((v) => code(v.command) + (v.zone ? ` (${v.zone})` : "")).join(", ")}.`,
    );
  const settings = Object.entries(app.settings ?? {});
  if (settings.length)
    out.push(
      "",
      `**Setting defaults:** ${settings.map(([k, v]) => `${code(k)} ${value(v)}`).join(", ")}.`,
    );
  if (hosts.length) out.push("", `**Hosts:** ${hosts.map(code).join(", ")}.`);
  return out.join("\n");
}

/** An application's definitions: the exports of its `application.ts` that are an `Application`,
 * the one named after its folder (`org.statewalker.app.<folder>`) first, then by id. */
async function applicationsOf(root: string, m: Module): Promise<Application[]> {
  const file = join(root, m.dir, "application.ts");
  if (!existsSync(file)) return [];
  const mod = (await import(pathToFileURL(file).href)) as Record<string, unknown>;
  const rank = (a: Application) => (a.id.endsWith(`.${m.folder}`) ? 0 : 1);
  return Object.values(mod)
    .filter(
      (v): v is Application =>
        typeof v === "object" && v !== null && Array.isArray((v as Application).fragments),
    )
    .sort((a, b) => rank(a) - rank(b) || a.id.localeCompare(b.id));
}

/** The hosts an application's scenario runs on, as its `scripts/run.ts` takes them: every host when
 * it passes the name on to `runOnHost`, else the ones it names itself. */
const hostsOf = (root: string, m: Module) => {
  const file = join(root, m.dir, "scripts/run.ts");
  if (!existsSync(file)) return [];
  const run = readFileSync(file, "utf8");
  if (run.includes("node|workerd|cloudflare|cellb|bun|browser"))
    return ["node", "workerd", "cloudflare", "cellb", "bun", "browser"];
  return ["node", "browser"].filter((host) => run.includes(`command === "${host}"`));
};

// ---- the markers --------------------------------------------------------------------------------

export const begin = (part: string) => `<!-- ${part}:begin (pnpm run docs) -->`;
export const end = (part: string) => `<!-- ${part}:end -->`;

/** The README with `part` between its markers; unchanged when it has no markers. */
export function withPart(readme: string, part: string, content: string): string {
  const b = readme.indexOf(begin(part));
  const e = readme.indexOf(end(part));
  if (b < 0 || e < b) return readme;
  return `${readme.slice(0, b)}${begin(part)}\n${content}\n${readme.slice(e)}`;
}

/** What a module's README must hold between which markers: part -> content. */
export async function partsOf(
  root: string,
  m: Module,
  all: Module[],
): Promise<Map<string, string>> {
  const parts = new Map<string, string>();
  if (m.kind === "sidecar") return parts;
  if (m.kind === "fragment") {
    // a fragment whose sources import what its build generates (build-astro's loaded builder)
    // generates it in its tests' global setup, `tests/setup.ts`: run it first, as its tests do
    const setup = join(root, m.dir, "tests/setup.ts");
    if (existsSync(setup)) await (await import(pathToFileURL(setup).href)).default?.();
    const mod = await import(pathToFileURL(join(root, m.dir, "src/index.ts")).href);
    parts.set("provides", fragmentPart(await withServerPart(root, m, mod.default as AnyFragment)));
  }
  if (m.kind === "app") {
    const apps = await applicationsOf(root, m);
    const hosts = hostsOf(root, m);
    if (apps.length)
      parts.set(
        "provides",
        apps.map((app, i) => appPart(app, m, all, i === 0 ? hosts : [])).join("\n\n"),
      );
  }
  parts.set("layer", layerPart(m, all));
  return parts;
}

/** A runtime half built apart from its server part (its package's `./server` entry, which the
 * runtime half never imports) paired with it, as core.sdk's `withServer` pairs them: its server
 * methods and the Workflows they declare. */
async function withServerPart(root: string, m: Module, fragment: AnyFragment) {
  const pkg = json(join(root, m.dir, "package.json"));
  const source = pkg.exports?.["./server"]?.source;
  if (fragment.server || !source) return fragment;
  const server = (await import(pathToFileURL(join(root, m.dir, source)).href)).server as
    | Record<string | symbol, unknown>
    | undefined;
  if (!server) return fragment;
  const flows = Object.keys((server[WORKFLOWS] as Record<string, unknown> | undefined) ?? {});
  const named = (fragment.bindings?.workflows as { name: string }[] | undefined) ?? [];
  const workflows = [
    ...named,
    ...flows.filter((name) => !named.some((w) => w.name === name)).map((name) => ({ name })),
  ];
  return {
    ...fragment,
    server: server as Record<string, unknown>,
    ...(workflows.length ? { bindings: { ...fragment.bindings, workflows } } : {}),
  };
}

/** Every module's README as it should be: path -> { now, want }. */
export async function readmes(root: string): Promise<Map<string, { now: string; want: string }>> {
  const all = listModules(root);
  const out = new Map<string, { now: string; want: string }>();
  for (const m of all) {
    const path = join(root, m.dir, "README.md");
    if (!existsSync(path)) continue;
    const now = read(path);
    let want = now;
    for (const [part, content] of await partsOf(root, m, all)) want = withPart(want, part, content);
    out.set(path, { now, want });
  }
  return out;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const root = resolve(import.meta.dirname, "..");
  const at = process.argv.indexOf("--print");
  if (at >= 0) {
    // `--print <folder>`: a module's parts, written nowhere
    const all = listModules(root);
    const name = process.argv[at + 1] ?? "";
    const m = all.find((x) => x.folder === name || x.dir === name);
    if (!m) throw new Error(`no module "${name}"`);
    for (const [part, content] of await partsOf(root, m, all))
      console.log(`${begin(part)}\n${content}\n${end(part)}\n`);
  } else {
    let changed = 0;
    for (const [path, { now, want }] of await readmes(root))
      if (now !== want) {
        writeFileSync(path, want);
        changed++;
        console.log(`wrote ${relative(root, path)}`);
      }
    const { path, now, want } = await tagsPage(root);
    if (now !== want) {
      writeFileSync(path, want);
      console.log(`wrote ${relative(root, path)}`);
    }
    console.log(changed ? `${changed} README(s) updated` : "every README is current");
  }
}
