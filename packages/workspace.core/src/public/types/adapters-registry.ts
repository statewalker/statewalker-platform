/** The three handle levels an adapter factory can target. */
export type AdapterLevel = "workspace" | "project" | "resource";

/**
 * Registry key type. Abstract classes (token classes) MUST be usable as keys —
 * hence `abstract new`. The constructor signature is unconstrained so tokens
 * from any package can be passed in.
 */
// biome-ignore lint/suspicious/noExplicitAny: token constructors are heterogeneous
export type AdapterCtor<T = unknown> = abstract new (...args: any[]) => T;

/** Concrete implementation shape — callable with `new` to produce an instance. */
// biome-ignore lint/suspicious/noExplicitAny: concrete ctor values are heterogeneous
export type ConcreteAdapterCtor<T = unknown> = new (...args: any[]) => T;

/** A factory for an adapter, given its host handle. MAY return `null` ("not applicable"). */
export type AdapterFactory<T = unknown, H = unknown> = (host: H) => T | null;

// biome-ignore lint/suspicious/noExplicitAny: registry keys are heterogeneous
type AnyKey = AdapterCtor<any>;
// biome-ignore lint/suspicious/noExplicitAny: impls are heterogeneous
type AnyImpl = ConcreteAdapterCtor<any> | AdapterFactory<any>;

/**
 * The id a token class carries in its static `adapterId` (`<fragment-id>/<name>`), if any. A token
 * with an id can be named by data alone: an app runtime registers a lazy stand-in under the id,
 * from a stored contribution snapshot, before the fragment's code that defines the class is loaded.
 */
export function adapterIdOf(type: AnyKey | string): string | undefined {
  if (typeof type === "string") return type;
  const id = (type as { adapterId?: unknown }).adapterId;
  return typeof id === "string" && id.length > 0 ? id : undefined;
}

/**
 * Level-aware store of adapter factories. A factory registered for a level is
 * resolved by every handle of that level when it has no handle-local
 * registration. Exposed by the `Workspace` so `Project`/`Resource` handles can
 * resolve their adapters from a single shared registry.
 *
 * A token is keyed by its id when it has one (`adapterIdOf`), else by its class: a factory
 * registered under the id string and one registered under the token class take the same place,
 * the later replacing the earlier. Each change of a token's registration bumps its revision, which
 * handles compare to drop adapters they built from an earlier registration.
 */
export class AdaptersRegistry {
  private readonly maps: Record<AdapterLevel, Map<AnyKey | string, AnyImpl>> = {
    workspace: new Map(),
    project: new Map(),
    resource: new Map(),
  };
  private readonly revisions = new Map<AnyKey | string, number>();

  /**
   * Register an impl (concrete ctor or factory) for `type` (a token class, or a token's id) at
   * `level`. Returns an unregister fn, which removes the impl only while it is still the one held.
   */
  register<T>(
    level: AdapterLevel,
    type: AdapterCtor<T> | string,
    // biome-ignore lint/suspicious/noExplicitAny: factory host is the level's handle type
    impl: ConcreteAdapterCtor<T> | AdapterFactory<T, any>,
  ): () => void {
    const map = this.maps[level];
    const key = keyOf(type);
    map.set(key, impl as AnyImpl);
    this.bump(key);
    return () => {
      if (map.get(key) === (impl as AnyImpl)) {
        map.delete(key);
        this.bump(key);
      }
    };
  }

  /** Look up the impl registered for `type` (a token class or id) at `level`, if any. */
  getFactory(level: AdapterLevel, type: AnyKey | string): AnyImpl | undefined {
    return this.maps[level].get(keyOf(type));
  }

  /** How many times the registration of `type` changed, at any level. */
  revisionOf(type: AnyKey | string): number {
    return this.revisions.get(keyOf(type)) ?? 0;
  }

  private bump(key: AnyKey | string): void {
    this.revisions.set(key, (this.revisions.get(key) ?? 0) + 1);
  }
}

function keyOf(type: AnyKey | string): AnyKey | string {
  return adapterIdOf(type) ?? type;
}
