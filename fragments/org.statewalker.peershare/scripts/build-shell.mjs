#!/usr/bin/env node
// `node scripts/build-shell.mjs` (the fragment's `build`): the session shell, built into the
// fragment's assets (`src/assets/shell/`), the files every session origin serves at its root:
//
//   relay.html          framed by the Guest's page, hidden; hands this origin's worker its port
//   relay-sw.js         the session's ServiceWorker: every other path is answered over that port
//   _shell/relay.js     relay.html's script
//   _shell/ws-shim.js   put first in every page a Service returns: WebSockets go over the mesh
//   index.html          the fallback, when no worker is installed on the origin yet
//
// The zones are build-time settings (PEERSHARE_SESSION_ZONE, PEERSHARE_PARENT_ZONE): a deployment
// builds the shell for its own session zone and for the zone its pages live in. The defaults are
// httpeers' own; a shell served on `*.localhost` accepts loopback pages whatever they are.

import { copyFileSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { rolldown } from "rolldown";

const root = join(import.meta.dirname, "..");
const out = join(root, "src/assets/shell");
const define = {
  __PEERSHARE_SESSION_ZONE__: JSON.stringify(
    process.env.PEERSHARE_SESSION_ZONE ?? "p.httpeers.net",
  ),
  __PEERSHARE_PARENT_ZONE__: JSON.stringify(process.env.PEERSHARE_PARENT_ZONE ?? "httpeers.net"),
};

rmSync(out, { recursive: true, force: true });
for (const [entry, file] of [
  ["client/shell/sw.ts", "relay-sw.js"],
  ["client/shell/relay.ts", "_shell/relay.js"],
  ["client/shell/ws-shim.ts", "_shell/ws-shim.js"],
]) {
  const build = await rolldown({
    input: join(root, entry),
    platform: "browser",
    logLevel: "warn",
    transform: { define },
  });
  await build.write({ file: join(out, file), format: "iife", minify: true, codeSplitting: false });
  await build.close();
}
mkdirSync(out, { recursive: true });
writeFileSync(
  join(out, "relay.html"),
  '<!doctype html><meta charset="utf-8"><meta name="robots" content="noindex"><title>session relay</title><script src="/_shell/relay.js"></script>\n',
);
copyFileSync(join(root, "client/shell/index.html"), join(out, "index.html"));
console.log(`built ${out}`);
