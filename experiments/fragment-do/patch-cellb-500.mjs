// PROTOTYPE (statewalker/statewalker-root#974): a LOCAL patch of the installed CellB, to measure
// only. Two edits. (1) statewalker/cellb.dev#500 (`facets.abort` keeps the old class: a later `get()` never
// calls its start again). The patch drops the aborted facet from CellB's running set, so the next
// `get()` starts it on the new class, and makes that start wait until the old
// one is closed (in-realm: its host and database; isolated: restarted in its isolate).
// (2) statewalker/cellb.dev#501: the browser's Worker Loader links a bare import of a module in
// the map, as workerd does. (3) With CELLB_IN_REALM=1, CellB on Node loads code in its own realm.
// It edits node_modules (every installed copy of @statewalker/cellb's dist, moving the original
// aside as `.orig-500`); `--revert` puts the copies back. Not a fix: the cellb.dev issues are.
//
//   node patch-cellb-500.mjs [--revert]
import {
  existsSync,
  readdirSync,
  readFileSync,
  renameSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";

const store = resolve(import.meta.dirname, "../../node_modules/.pnpm");
// cellb.dev#500, in the object host (Node, the browser) and the Node isolate's bundle
const FACETS = [
  [
    /void running\.get\(name\)\?\.then\(\(t\) => t\.restart\(\)\);/,
    "const prev500 = running.get(name); running.delete(name); if (prev500) closing500.set(name, prev500.then((t) => (t.close ? t.close() : t.restart())).catch(() => {})); /* cellb#500 local patch */",
  ],
  [/(const running = (?:\/\* @__PURE__ \*\/ )?new Map\(\);)/, "$1 const closing500 = new Map();"],
  // an in-realm facet's host is closed (its database with it) before the new class opens it
  [/(restart: \(\) => h\.restart\(\),)/, "$1 close: () => h.close(),"],
  [
    /(p = \(async \(\) => \{\s*\n\s*)(const info = \(?await start\(\)\)?;)/,
    "$1await closing500.get(name); closing500.delete(name);\n$2",
  ],
];
// The browser's in-realm loader links only relative imports of a modules map; workerd resolves a
// bare one against the importer's folder too (cellb.dev#501). Here:
// a bare import naming a module of the map, from a module at the map's root.
const BARE = [
  [
    /(if \(spec === "cloudflare:workers"\)\s*return shimUrl;)/,
    "$1 if (!base && names.has(spec)) return urlOf(spec); /* bare import, local patch */",
  ],
];
// (3) CELLB_IN_REALM=1 (measurement only): loaded code on Node in the host's realm, as in a browser,
// instead of one worker thread per code id (the cost the limits found on CellB on Node).
const IN_REALM = [
  [
    /isolatedModules: nodeIsolatedLoader\(\(\) => host\.storage, dataDir\),/,
    "isolatedModules: process.env.CELLB_IN_REALM ? undefined : nodeIsolatedLoader(() => host.storage, dataDir), /* in-realm, local patch */",
  ],
];
const FILES = {
  "dist/core/object-host.js": FACETS,
  "dist/isolate/node-entry.bundle.mjs": FACETS,
  "dist/project/browser-modules.js": BARE,
  "dist/project/node-load.js": IN_REALM,
  "dist/project/node-project.js": IN_REALM,
};
const revert = process.argv.includes("--revert");
let n = 0;
for (const dir of readdirSync(store).filter((d) => d.startsWith("@statewalker+cellb@"))) {
  for (const [f, EDITS] of Object.entries(FILES)) {
    const file = join(store, dir, "node_modules/@statewalker/cellb", f);
    const orig = `${file}.orig-500`;
    if (!existsSync(file)) continue;
    n++;
    if (revert) {
      if (existsSync(orig)) renameSync(orig, file);
      console.log(`reverted: ${dir.slice(0, 40)}…/${f}`);
      continue;
    }
    // pnpm hard-links its store: move the original aside and write a new file, never through it
    if (!existsSync(orig)) renameSync(file, orig);
    let s = readFileSync(orig, "utf8");
    for (const [a, b] of EDITS) {
      if (!a.test(s)) throw new Error(`${f}: no match for ${a}`);
      s = s.replace(a, b);
    }
    if (existsSync(file)) unlinkSync(file);
    writeFileSync(file, s);
    console.log(`patched: ${dir.slice(0, 40)}…/${f}`);
  }
}
if (!n) throw new Error("no installed @statewalker/cellb found");
