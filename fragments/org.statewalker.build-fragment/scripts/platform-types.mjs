// The declarations a fragment's project compiles against: those of the modules a host provides, with
// all they reach in the platform's own packages, each package with a package.json of the version
// there is. What they take of others (React, CodeMirror) is the npm registry's.

import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, join, relative } from "node:path";

const IMPORT = /(?:\bfrom\s*|\bimport\s*\(?\s*)["']([^"']+)["']/g;
const OWN = /^@statewalker\/[^/]+/;

/** The folder of the package `name` as `from` sees it. */
function folderOf(name, from) {
  for (let at = from; ; at = dirname(at)) {
    const folder = join(at, "node_modules", name);
    if (existsSync(join(folder, "package.json"))) return realpathSync(folder);
    if (at === dirname(at)) return undefined;
  }
}

/** The declarations an entry of `exports` names, in any of its conditions. */
const typesIn = (target) => {
  if (!target || typeof target !== "object") return undefined;
  if (typeof target.types === "string") return target.types;
  return Object.values(target).map(typesIn).find(Boolean);
};

/** The packages of `specifiers`, by their names: the texts of their files, by their paths. */
export function platformTypes(specifiers, root) {
  const packages = new Map();
  const packageAt = (name, from) => {
    const folder = folderOf(name, from);
    if (!folder) return undefined;
    // the first that is met: the platform's own come before what they use
    const known = packages.get(name);
    if (known) return known;
    const manifest = JSON.parse(readFileSync(join(folder, "package.json"), "utf8"));
    const its = { name, folder, manifest, files: new Map(), uses: new Map() };
    packages.set(name, its);
    return its;
  };
  const queue = specifiers.map((specifier) => ({ specifier, from: root }));
  const lost = [];
  for (let next = queue.shift(); next; next = queue.shift()) {
    const { specifier, from, by } = next;
    let its = by;
    let file;
    if (specifier.startsWith(".")) {
      const at = join(from, specifier);
      const base = at.replace(/\.(?:js|ts)$/, "");
      file = [`${base}.d.ts`, `${at}.d.ts`, join(at, "index.d.ts"), at].find(
        (f) => f.endsWith(".d.ts") && existsSync(f),
      );
    } else {
      const name = OWN.exec(specifier)?.[0];
      if (!name) {
        const used = specifier
          .split("/")
          .slice(0, specifier.startsWith("@") ? 2 : 1)
          .join("/");
        const { dependencies = {}, peerDependencies = {} } = by.manifest;
        const range = { ...peerDependencies, ...dependencies }[used];
        if (range) by.uses.set(used, range);
        continue;
      }
      its = packageAt(name, from);
      if (its && by && by !== its) by.uses.set(name, its.manifest.version);
      const { exports, types } = its?.manifest ?? {};
      const target = typesIn(exports?.[`.${specifier.slice(name.length)}`]);
      const path = target ?? (specifier === name ? types : undefined);
      file = path && join(its.folder, path);
    }
    if (!file || !existsSync(file)) {
      lost.push(`${specifier} (${from})`);
      continue;
    }
    const path = relative(its.folder, file);
    if (its.files.has(path)) continue;
    const text = readFileSync(file, "utf8").replace(/^\/\/# sourceMappingURL=.*$/gm, "");
    its.files.set(path, text);
    for (const [, found] of text.matchAll(IMPORT))
      queue.push({ specifier: found, from: dirname(file), by: its });
  }
  const all = {};
  for (const { name, manifest, files, uses } of packages.values()) {
    // `catalog:` and `workspace:` mean nothing outside this repository
    const dependencies = Object.fromEntries(
      [...uses].map(([used, range]) => [used, /^(?:catalog|workspace):/.test(range) ? "*" : range]),
    );
    const { version, type, exports, types } = manifest;
    const entries = Object.entries(exports ?? {}).flatMap(([entry, target]) => {
      const its = typesIn(target);
      return its ? [[entry, { types: its }]] : [];
    });
    all[name] = {
      "package.json": JSON.stringify({
        ...{ name, version, type, types, dependencies },
        ...(entries.length && { exports: Object.fromEntries(entries) }),
      }),
      ...Object.fromEntries(files),
    };
  }
  return { packages: all, lost };
}
