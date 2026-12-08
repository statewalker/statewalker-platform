// The runtimes an app's server-half tests run on (statewalker/statewalker-root#279): the launch
// configurations of launch.mjs, each a Workers / Durable Objects runtime serving the same
// fragments unchanged (moved from apps/notes' tests/runtimes.ts).
//
//   browser   CellB in the page's origin (ServiceWorker, shard workers, SQLite WASM on OPFS);
//   node      CellB on Node (`createFragmentHost`);
//   wrangler  workerd through `wrangler dev`, standing in for Cloudflare;
//   celld     `celld dev`.
//
// `NOTES_RUNTIMES` (comma-separated) picks them, as CI's runtime matrix does, one job each. A
// runtime it names that cannot start here fails the run instead of being skipped. Without it, every
// runtime that can start here runs: wrangler when the app has it installed, celld when its binary
// is found.
import { existsSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { APP_ROOT } from "./app-root.mjs";

/** @typedef {import("./launch.mjs").Runtime} Runtime */

/** @type {readonly Runtime[]} */
export const ALL_RUNTIMES = ["browser", "node", "wrangler", "celld"];

/** Where the `celld` configuration finds celld: CELLD_BIN, else ~/.cache/celld/celld. */
export function celldBin() {
  return process.env.CELLD_BIN ?? join(homedir(), ".cache", "celld", "celld");
}

/**
 * Why a runtime cannot start here, or `undefined` when it can.
 * @param {Runtime} runtime
 */
export function missing(runtime) {
  if (runtime === "wrangler" && !existsSync(join(APP_ROOT, "node_modules", ".bin", "wrangler")))
    return "wrangler is not installed";
  if (runtime === "celld" && !existsSync(celldBin()))
    return `celld is not at ${celldBin()} (CELLD_BIN)`;
  return undefined;
}

/**
 * The runtimes this run tests, as `NOTES_RUNTIMES` names them, else every one that can start.
 * @param {string | undefined} [env]
 * @returns {Runtime[]}
 */
export function selectedRuntimes(env = process.env.NOTES_RUNTIMES) {
  if (env === undefined || env.trim() === "" || env.trim() === "all")
    return ALL_RUNTIMES.filter((r) => missing(r) === undefined);
  const named = env.split(",").map((r) => r.trim());
  for (const r of named) {
    if (!ALL_RUNTIMES.includes(/** @type {Runtime} */ (r)))
      throw new Error(`NOTES_RUNTIMES: unknown runtime "${r}" (${ALL_RUNTIMES.join(", ")})`);
    const why = missing(/** @type {Runtime} */ (r));
    if (why) throw new Error(`NOTES_RUNTIMES names ${r}, which cannot start here: ${why}`);
  }
  return /** @type {Runtime[]} */ (named);
}

/**
 * Of the runtimes a test file covers, those this run tests.
 * @template {Runtime} T
 * @param {readonly T[]} covered
 * @returns {T[]}
 */
export function runtimes(covered) {
  const selected = selectedRuntimes();
  return covered.filter((r) => selected.includes(r));
}
