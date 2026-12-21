// The host release's SHARED MODULES as a fragment supervisor gives them to a dynamic worker
// (statewalker/statewalker-root#981; ADR generic-fragment-do-and-run-time-loaded-code point 8).
// @statewalker/devkit.app-shell.node's `buildSharedModules` builds the map once per host release;
// an application's build writes it beside its Worker, and the Worker passes it to `runtimeWorker`
// (`shared`). Node-safe: no `cloudflare:workers` here.

/** The facet entry every fragment supervisor's dynamic worker imports (facet.ts): a host's shared
 * modules must include it. */
export const FACET_SPECIFIER = "@statewalker/core.host.workerd/facet";

/** A Worker Loader modules map named by specifier, with what each module imports (devkit's
 * `SharedModules` has this shape). */
export interface SharedModulesMap {
  modules: Record<string, string | { js: string }>;
  /** What each module of the map imports (other modules of the map, by their names). */
  imports: Record<string, string[]>;
  /** Which release built the map. */
  hash?: string;
}

/** The part of `shared` that `specifiers` reach: on workerd each module given to a code id costs
 * memory, imported or not, so a dynamic worker gets only what its modules import. A specifier not
 * in the map throws, naming it. */
export function sharedModulesFor(
  shared: SharedModulesMap,
  specifiers: Iterable<string>,
): SharedModulesMap["modules"] {
  const out: SharedModulesMap["modules"] = {};
  const todo = [...specifiers];
  for (const s of todo)
    if (!shared.modules[s])
      throw new Error(
        `"${s}" is not in the host's shared modules${shared.hash ? ` (release ${shared.hash})` : ""}`,
      );
  while (todo.length) {
    const name = todo.pop() as string;
    if (out[name]) continue;
    const module = shared.modules[name];
    if (!module) continue;
    out[name] = module;
    todo.push(...(shared.imports[name] ?? []));
  }
  return out;
}
