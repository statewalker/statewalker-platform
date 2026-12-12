// PROTOTYPE: one adapter model for every handle (workspace, project, resource).
//
// Consolidates five mechanisms (see NOTES.md §1):
//   - workspace.core `Adaptable` / `AdaptersRegistry` (class keys, 3 levels, `adapterId`):
//     statewalker-platform packages/workspace.core/src/public/types/{adaptable,adapters-registry}.ts
//   - shared-adapters `newAdapter` (string key, parent walk over a plain ctx):
//     statewalker-shared packages/shared-adapters/src/new-adapter.ts
//   - do-active-runtime `porcelain.js` (string tokens, `when`, async lookup):
//     statewalker-platform branch prototype/do-active-runtime, prototypes/do-active-runtime/src/porcelain.js
//   - the walkthrough's typed tokens and the consolidation note's "shared-adapters 2"
//     (statewalker-root subjects/platform/research/porcelain-{walkthrough,runtime-consolidation}.md)
//
// What is kept: a plain string id is the key ("<owner>/<name>": survives bundles and RPC; TypeScript
// gets types from one interface map, NOTES.md §1); providers carry level, priority and a declared
// condition (MIME patterns); lookup is synchronous, cached until the registry changes, and walks up
// to the parent handle. A provider whose work is remote or slow returns an object with async methods.

/**
 * @typedef {"workspace" | "project" | "resource"} Level
 * @typedef {{
 *   id: string,              // adapter id, "<owner>/<name>"
 *   level: Level,
 *   source: string,          // who contributed it: "runtime" or a fragment id
 *   priority?: number,       // higher wins (default 0)
 *   mime?: string[],         // condition as data: "text/markdown", "image/*"
 *   view?: string,           // reachable as resource+<view>://… (its adapter has open(params))
 *   create: (handle: Adaptable) => any,
 * }} Provider
 */

export class Registry {
  /** @type {Provider[]} */
  #providers = [];
  /** @type {Map<string, { id: string, source: string, title?: string, run: (args: any) => any }>} */
  #commands = new Map();
  revision = 0;

  /**
   * Commands: named actions over the workspace (open a resource, save, mount). JSON in, JSON out
   * (an A2UI reply is a list of messages). One table with the adapters so a fragment's removal
   * takes both. Replaces system.commands' bus for the prototype: no keybindings, menus or gates.
   */
  addCommand(command) {
    if (this.#commands.has(command.id)) throw new Error(`Command "${command.id}" is taken`);
    this.#commands.set(command.id, command);
  }

  command(id) {
    return this.#commands.get(id);
  }

  commands() {
    return [...this.#commands.values()].map(({ id, source, title }) => ({ id, source, title }));
  }

  /** @param {Provider} provider @returns {() => void} removal */
  add(provider) {
    this.#providers.push(provider);
    this.revision++;
    return () => {
      const i = this.#providers.indexOf(provider);
      if (i < 0) return;
      this.#providers.splice(i, 1);
      this.revision++;
    };
  }

  removeSource(source) {
    this.#providers = this.#providers.filter((p) => p.source !== source);
    for (const [id, c] of this.#commands) if (c.source === source) this.#commands.delete(id);
    this.revision++;
  }

  /** Providers serving `handle`, best first; all ids when `id` is omitted. */
  match(handle, id) {
    return this.#providers
      .filter(
        (p) => p.level === handle.level && (!id || p.id === id) && mimeMatches(p.mime, handle.mime),
      )
      .sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0));
  }

  /** The best provider of view `name` for this resource. */
  view(resource, name) {
    return this.match(resource).find((p) => p.view === name);
  }
}

export class Adaptable {
  #cache = new Map();

  /** @param {Level} level @param {string} uri @param {Adaptable | undefined} parent @param {Registry} registry */
  constructor(level, uri, parent, registry) {
    this.level = level;
    this.uri = uri;
    this.parent = parent;
    this.registry = registry;
  }

  /** Own providers by priority, else the parent's adapter; cached until the registry changes. */
  get(id) {
    const hit = this.#cache.get(id);
    if (hit && hit.revision === this.registry.revision) return hit.value;
    let value;
    for (const p of this.registry.match(this, id)) {
      value = p.create(this);
      if (value !== undefined) break;
    }
    value ??= this.parent?.get(id);
    this.#cache.set(id, { revision: this.registry.revision, value });
    return value;
  }

  require(id) {
    const value = this.get(id);
    if (value === undefined) throw new Error(`No adapter "${id}" on ${this.uri}`);
    return value;
  }

  /** What this handle offers now: "Open with…", agents, debugging. */
  list() {
    return this.registry
      .match(this)
      .map(({ id, source, priority = 0, view }) => ({ id, source, priority, view }));
  }
}

function mimeMatches(patterns, mime) {
  if (!patterns) return true;
  return patterns.some((p) => p === mime || (p.endsWith("/*") && mime?.startsWith(p.slice(0, -1))));
}
