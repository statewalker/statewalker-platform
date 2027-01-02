// The repository's map of the platform's modules (statewalker/statewalker-root#836): one line per
// core package, platform library and fragment, from each package.json's name and description, in
// README.md between the map's markers. `node scripts/repo-map.mjs` writes it;
// tests/architecture.test.ts checks it is current.

import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

export const BEGIN = "<!-- repo-map:begin (node scripts/repo-map.mjs) -->";
export const END = "<!-- repo-map:end -->";

/** The core (ADR minimal-core, 1), in its order. */
export const CORE = [
  "core.sdk",
  "core.host",
  "core.host.node",
  "core.host.workerd",
  "core.host.browser",
  "core.shell.browser",
  "core.ui.view-shadcn",
];

const json = (path) => JSON.parse(readFileSync(path, "utf8"));
/** A description's first sentence, ending with its period. */
const firstSentence = (text = "") => {
  const at = text.search(/\.(\s|$)/);
  return `${(at < 0 ? text : text.slice(0, at)).trim()}.`;
};

function packages(root, parent) {
  const dir = join(root, parent);
  return readdirSync(dir)
    .filter((f) => existsSync(join(dir, f, "package.json")))
    .map((f) => ({ folder: f, dir: `${parent}/${f}`, pkg: json(join(dir, f, "package.json")) }));
}

const line = (m) => `- [\`${m.pkg.name}\`](${m.dir}): ${firstSentence(m.pkg.description)}`;

/** The map's markdown, without its markers. */
export function repoMap(root) {
  const libraries = packages(root, "packages");
  const core = CORE.map((name) => libraries.find((m) => m.folder === name)).filter(Boolean);
  const other = libraries.filter((m) => m.folder.startsWith("core.") && !CORE.includes(m.folder));
  const shared = libraries.filter((m) => m.folder.startsWith("geo."));
  const tooling = libraries.filter((m) => m.folder.startsWith("devkit."));
  const modelFragments = packages(root, "fragments");
  const sidecar = (m) => /\.l10n(-[a-z]{2,3})?$/.test(m.folder) && m.folder !== "system.l10n";
  const fragments = modelFragments.filter((m) => !sidecar(m));
  const locales = new Map();
  const add = (host, own) => locales.set(host, [...(locales.get(host) ?? []), ...own]);
  // a fragment's default sidecar `<host>.l10n` is its package's ./l10n entry, a
  // `src/l10n/<locale>.json` each (statewalker/statewalker-root#951)
  for (const m of fragments) {
    const dir = join(root, m.dir, "src", "l10n");
    if (!existsSync(dir)) continue;
    const own = readdirSync(dir)
      .filter((f) => /^[a-z]{2,3}(-[a-z0-9]+)*\.json$/.test(f))
      .map((f) => f.slice(0, -".json".length));
    add(m.folder, own);
  }
  // a sidecar package `<host>.l10n-<locale>` gives one more language
  for (const m of modelFragments.filter(sidecar)) {
    const single = /^(.*)\.l10n-([a-z0-9-]+)$/.exec(m.folder);
    if (single) add(single[1], [single[2]]);
  }
  return [
    "**The core** (what every application needs and no fragment can provide):",
    "",
    ...core.map(line),
    "",
    ...(other.length > 0
      ? ["**Other platform libraries** (not core):", "", ...other.map(line), ""]
      : []),
    ...(shared.length > 0
      ? ["**Shared code** (family `geo`: what several fragments are built with):", ""]
      : []),
    ...shared.map(line),
    ...(shared.length > 0 ? [""] : []),
    "**Tooling** (family `devkit`: building and running applications, never loaded by one):",
    "",
    ...tooling.map(line),
    "",
    "**Fragments** (`system.*` ship with the platform; `org.statewalker.*` are ours):",
    "",
    ...fragments.map((m) => {
      const l = locales.get(m.folder);
      return `${line(m)}${l ? ` Translations: ${l.sort().join(", ")}.` : ""}`;
    }),
  ].join("\n");
}

/** README.md with its map section replaced by the current one. */
export function withMap(readme, map) {
  const a = readme.indexOf(BEGIN);
  const b = readme.indexOf(END);
  if (a < 0 || b < a) throw new Error(`README.md has no ${BEGIN} … ${END} section`);
  return `${readme.slice(0, a + BEGIN.length)}\n${map}\n${readme.slice(b)}`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const root = resolve(import.meta.dirname, "..");
  const path = join(root, "README.md");
  writeFileSync(path, withMap(readFileSync(path, "utf8"), repoMap(root)));
}
