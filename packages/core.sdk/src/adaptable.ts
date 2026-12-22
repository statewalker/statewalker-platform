// PROTOTYPE: what every handle (workspace, project, resource) is: something adapters attach to.
// `get(token)` asks the registry for the best provider at this handle's level, else the parent's
// adapter; the answer is cached until the registry changes. Lookup is synchronous: a provider
// whose work is slow or remote returns an object with async methods.

import type { Registry } from "./registry.js";
import type { AdapterToken } from "./tokens.js";

/** A handle's level: a mount's resources have it as their parent; a project hangs off the
 * workspace (its files are resources of their mount). */
export type Level = "workspace" | "mount" | "project" | "resource";

export class Adaptable {
  readonly level: Level;
  readonly uri: string;
  readonly parent: Adaptable | undefined;
  readonly registry: Registry;
  /** Only resources have one; the registry matches providers' `mime` against it. */
  readonly mime?: string;
  #cache = new Map<string, { revision: number; value: unknown }>();

  constructor(level: Level, uri: string, parent: Adaptable | undefined, registry: Registry) {
    this.level = level;
    this.uri = uri;
    this.parent = parent;
    this.registry = registry;
  }

  get<T>(token: AdapterToken<T>): T | undefined {
    return this.getById(token.id) as T | undefined;
  }

  require<T>(token: AdapterToken<T>): T {
    const value = this.get(token);
    if (value === undefined) throw new Error(`No adapter "${token.id}" on ${this.uri}`);
    return value;
  }

  /** The adapter `token` as `caller` would have it (ADR fragment-declaration-api): a fragment's
   * own gateway (`adapter(Token, …)`) is created for the caller, acting as them (as the runtime
   * without one); any other provider gives what `get` gives. */
  getFor<T>(token: AdapterToken<T>, caller: string | undefined): T | undefined {
    const providers = this.registry.match(this, token.id);
    if (!providers.some((p) => p.perCaller))
      return (providers.length ? this.get(token) : this.parent?.getFor(token, caller)) as
        | T
        | undefined;
    for (const p of providers) {
      const value = p.perCaller ? p.create(this, { caller }) : p.create(this);
      if (value !== undefined) return value as T;
    }
    return this.parent?.getFor(token, caller);
  }

  /** `getFor`, throwing when nothing provides `token`: a fragment's gateway as `caller`, or as
   * the runtime with none (a provider's `create`, the runtime's own work). */
  requireFor<T>(token: AdapterToken<T>, caller: string | undefined): T {
    const value = this.getFor(token, caller);
    if (value === undefined) throw new Error(`No adapter "${token.id}" on ${this.uri}`);
    return value;
  }

  /** Untyped lookup, for ids that arrive as strings (the JSON API). */
  getById(id: string): unknown {
    const hit = this.#cache.get(id);
    if (hit && hit.revision === this.registry.revision) return hit.value;
    let value: unknown;
    for (const p of this.registry.match(this, id)) {
      if (p.perCaller)
        throw new Error(
          `Adapter "${id}" is a fragment's gateway: reach it as a caller, with ctx.get(Token)`,
        );
      value = p.create(this);
      if (value !== undefined) break;
    }
    value ??= this.parent?.getById(id);
    this.#cache.set(id, { revision: this.registry.revision, value });
    return value;
  }

  /** What this handle offers now: "Open with…", agents, debugging. */
  list(): { id: string; source: string; priority: number; view?: string }[] {
    return this.registry
      .match(this)
      .map(({ id, source, priority = 0, view }) => ({ id, source, priority, view }));
  }
}
