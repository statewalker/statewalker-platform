// PROTOTYPE: a fragment loader for Node hosts (and CellB on Node or Bun). The catalog stays a Map
// the app runtime reads; loading puts a fragment archive's runtime half in it, unloading takes it
// out once no runtime runs it. No rebuild, no restart.

import { readFile } from "node:fs/promises";
import { register } from "node:module";
import { pathToFileURL } from "node:url";

/** Installs the host's import map for the fragment store at `storeDir` (once per process). */
export function registerFragmentStore(storeDir, hostModuleUrl) {
  const store = pathToFileURL(storeDir).href;
  register(new URL("./hooks.mjs", import.meta.url), { data: { store, host: hostModuleUrl } });
}

/**
 * Loads the archive at `dir` (its fragment.json, then its runtime half) into `catalog`. The module
 * URL is the content hash's: a new version is a new module, the old one stays in Node's module map
 * (ESM has no unload) until the process restarts.
 */
export async function loadFragment(catalog, dir) {
  const manifest = JSON.parse(await readFile(`${dir}/fragment.json`, "utf8"));
  const url = pathToFileURL(`${dir}/${manifest.runtime.file}`).href;
  const fragment = (await import(url)).default;
  if (fragment?.id !== manifest.id) throw new Error(`${url} does not define "${manifest.id}"`);
  catalog.fragments.set(fragment.id, fragment);
  return { manifest, fragment, url };
}

/** Takes `id` out of the catalog (the runtimes must have removed it first). */
export function unloadFragment(catalog, id) {
  return catalog.fragments.delete(id);
}
