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
  "core.kernel",
  "core.access",
  "core.app-runtime",
  "core.edge",
  "core.host.node",
  "core.host.workerd",
  "core.host.browser",
  "core.page.browser",
  "core.workbench.view-shadcn",
  "ui.view.shadcn",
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
  const libraries = [...packages(root, "packages"), ...packages(root, "packages-react")];
  const core = CORE.map((name) => libraries.find((m) => m.folder === name)).filter(Boolean);
  const other = libraries.filter((m) => m.folder.startsWith("core.") && !CORE.includes(m.folder));
  const tooling = libraries.filter((m) => m.folder.startsWith("devkit."));
  const modelFragments = packages(root, "fragments");
  const sidecar = (m) => /\.l10n(-[a-z]{2,3})?$/.test(m.folder) && m.folder !== "system.l10n";
  const fragments = modelFragments.filter((m) => !sidecar(m));
  const locales = new Map();
  for (const m of modelFragments.filter(sidecar)) {
    // `<host>.l10n-<locale>` gives one language; `<host>.l10n` a `src/<locale>.json` each
    const single = /^(.*)\.l10n-([a-z0-9-]+)$/.exec(m.folder);
    const host = single ? single[1] : m.folder.slice(0, -".l10n".length);
    const src = join(root, m.dir, "src");
    const own = single
      ? [single[2]]
      : existsSync(src)
        ? readdirSync(src)
            .filter((f) => /^[a-z]{2,3}(-[a-z0-9]+)*\.json$/.test(f))
            .map((f) => f.slice(0, -".json".length))
        : [];
    locales.set(host, [...(locales.get(host) ?? []), ...own]);
  }
  return [
    "**The core** (ADR minimal-core: what every application needs and no fragment can provide):",
    "",
    ...core.map(line),
    "",
    "**Other platform libraries** (not core: `core.edge-peers` becomes the library of a `system.peers` fragment once statewalker/statewalker-root#834 decides peer exposure):",
    "",
    ...other.map(line),
    "",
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
