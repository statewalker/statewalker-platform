#!/usr/bin/env node
// `node scripts/build-platform.mjs` (the fragment's `build`, and its tests' setup): the platform that
// a fragment's tests run on, as the files an application ships for this fragment (`ship-platform.mjs`
// copies them): in `src/generated/platform/`
//   modules.json  the modules a test imports: the core packages' entries, the system fragments, and
//                 the test application that needs no Node (core.host.node's `./testing-worker`); with
//                 what each imports
//   sqlite3.wasm  the SQLite its host keeps its objects in

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { buildSharedModules } from "@statewalker/devkit.app.node";

const root = join(import.meta.dirname, "..");
const out = join(root, "src/generated/platform");
const scope = join(root, "node_modules", "@statewalker");
const entries = (name) =>
  Object.entries(JSON.parse(readFileSync(join(scope, name, "package.json"), "utf8")).exports)
    .filter(([, target]) => typeof target === "object" && /\.js$/.test(target.import ?? ""))
    .map(([entry]) => `@statewalker/${name}${entry.slice(1)}`);

// not the parts that only a page or Node loads
const systems = readdirSync(scope).filter(
  (name) => name.startsWith("system.") && existsSync(join(scope, name)),
);
const { modules, imports, bytes } = await buildSharedModules(
  [
    ...entries("core.sdk"),
    "@statewalker/core.host/testing",
    "@statewalker/core.host.node/testing-worker",
    ...systems.flatMap((name) =>
      entries(name).filter((s) => /^@statewalker\/[^/]+(\/(api|server|l10n))?$/.test(s)),
    ),
  ],
  { from: root },
);
mkdirSync(out, { recursive: true });
writeFileSync(join(out, "modules.json"), JSON.stringify({ modules, imports }));
copyFileSync(
  createRequire(join(root, "package.json")).resolve("@sqlite.org/sqlite-wasm/sqlite3.wasm"),
  join(out, "sqlite3.wasm"),
);
console.log(
  `built ${out} (${Object.keys(modules).length} modules, ${(bytes / 1e3).toFixed(0)} kB)`,
);
for (const [n, m] of Object.entries(modules))
  if (process.env.V && m.length > 60000) console.log(n, m.length);
