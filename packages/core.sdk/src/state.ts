// Typed stored state (ADR fragment-declaration-api, amendment of 2026-12-21 "typed stored state";
// statewalker/statewalker-root#1027): a server part declares its key-value state once, with the
// core.sdk's schemas (`defineServer(methods, { state: { count: s.integer({ default: 0 }) } })`) or
// any synchronous Standard Schema (a Valibot schema, statewalker/statewalker-root#1031), and
// its methods read and write it through `ctx.state`, typed: `get` (a key never written reads its
// schema's `default`), `put` (checked by the schema's own `~standard.validate`, throws on a
// mismatch and stores nothing), `delete`; a family of computed keys is `s.map(schema)`, reached as
// `state.map(name)` and stored as `<name>/<sub>`. Keys are stored under their declared names, with
// plain JSON values, in the instance's key-value store (`Kv`), so a fragment moves to `state`
// without migrating its data. Schema changes are additive; an incompatible one takes a new key.

import type { Infer, MapSchema } from "./schema.js";
import { checkStandard, isAsyncSchema, type StandardSchema } from "./standard.js";
import type { Kv } from "./storage.js";

/** A server part's stored state, declared: each key's schema (`s.*`, or a library's synchronous
 * Standard Schema, as Valibot's), or a family of keys (`s.map(schema)`). */
export type StateDeclaration = Readonly<Record<string, StandardSchema>>;

/** The keys of `D` declared as families (`s.map`). */
export type StateMapKeys<D> = {
  [K in keyof D]: D[K] extends { readonly "~map": StandardSchema } ? K : never;
}[keyof D] &
  string;
/** The keys of `D` declared as single values. */
export type StateKeys<D> = Exclude<keyof D & string, StateMapKeys<D>>;
/** What reading a key of schema `S` answers: its value, its `default` when never written, or
 * `undefined` for a schema without one. */
export type StateRead<S> = S extends { readonly default: infer V }
  ? // a library's schema may carry `default: undefined` (Valibot's `v.nullable(x)`)
    [V] extends [undefined]
    ? Infer<S> | undefined
    : Infer<S>
  : Infer<S> | undefined;
type ItemOf<S> = S extends { readonly "~map": infer I } ? I : never;

/** A family of stored keys (`state.map(name)`): key `<name>/<sub>` for each `sub`. */
export interface StateMap<S> {
  /** The value under `sub`; the item schema's `default` (or undefined) when never written. */
  get(sub: string): StateRead<S>;
  /** Stores `value` under `sub`, checked by the item schema first: a mismatch throws and stores
   * nothing. */
  put(sub: string, value: Infer<S>): void;
  delete(sub: string): void;
  /** The stored entries whose `sub` starts with `prefix`, ordered by `sub`. */
  list(prefix?: string): [sub: string, value: Infer<S>][];
}

/**
 * A server part's typed stored state (`ServerContext.state`), declared by `D`
 * (`defineServer(methods, { state })`). Reached through `get`/`put`/`delete`, never properties:
 * a value read and then changed is stored only by a `put`. Synchronous, atomic between awaits,
 * as the instance's storage is.
 */
export interface State<D = StateDeclaration> {
  /** The value of `key`; its schema's `default` when never written (typed without `undefined`),
   * else `undefined`. */
  get<K extends StateKeys<D>>(key: K): StateRead<D[K]>;
  /** Stores `value` under `key`, checked against its schema first: a mismatch throws and stores
   * nothing. */
  put<K extends StateKeys<D>>(key: K, value: Infer<D[K]>): void;
  /** Forgets `key`: it reads its default again. */
  delete<K extends StateKeys<D>>(key: K): void;
  /** The family of keys declared as `name: s.map(schema)`. */
  map<K extends StateMapKeys<D>>(name: K): StateMap<ItemOf<D[K]>>;
}

/** A declared key's name: not empty, no `/` (a family's separator), not starting with `_` (the
 * instance's own keys). */
const NAME = /^[^_/][^/]*$/;

const isMap = (schema: StandardSchema): schema is MapSchema =>
  Boolean((schema as Partial<MapSchema>)["~map"]);

/** The value a key never written reads: its schema's `default` (a library's may be a function,
 * as Valibot's), else undefined. */
const defaultOf = (schema: StandardSchema): unknown => {
  const value = (schema as { default?: unknown }).default;
  return typeof value === "function" ? value() : structuredClone(value);
};

/** Checks a state declaration (`defineServer`): every name storable, every value a Standard
 * Schema, and a synchronous one, since `put` is (probed with its default, or by its vendor's
 * flag: Valibot's `async`). */
export function checkStateDeclaration(declaration: StateDeclaration): void {
  for (const [name, schema] of Object.entries(declaration)) {
    if (!NAME.test(name))
      throw new Error(
        `State key "${name}": a declared key has no "/" and does not start with "_" (the instance's own)`,
      );
    if (typeof (schema as Partial<StandardSchema>)?.["~standard"]?.validate !== "function")
      throw new Error(
        `State key "${name}": not a schema (declare it with s.* or a Standard Schema library)`,
      );
    for (const s of isMap(schema) ? [schema, schema["~map"]] : [schema])
      if (isAsyncSchema(s, defaultOf(s)))
        throw new Error(
          `State key "${name}": an async schema (${s["~standard"].vendor}); state.put is synchronous, declare a synchronous one`,
        );
  }
}

/**
 * The typed state over `kv`, as `declaration` describes it. Each `put` is checked by its schema's
 * own `~standard.validate` (amendment of 2026-12-21 "Standard Schema is the validation API"): no
 * host or cell carries a validator of its own. A schema that answers a Promise throws, and nothing
 * is stored. A key not declared throws, read or written.
 */
export function openState<D extends StateDeclaration>(
  kv: Kv,
  declaration: D | undefined,
): State<D> {
  const decl: StateDeclaration = declaration ?? {};
  const read = (schema: StandardSchema, stored: unknown) =>
    stored !== undefined ? stored : defaultOf(schema);
  /** The value as stored (JSON: an undefined property left out), checked by `schema`. */
  const check = (what: string, schema: StandardSchema, value: unknown) => {
    const json = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    let problems: ReturnType<typeof checkStandard>;
    try {
      problems = checkStandard(schema, json);
    } catch (e) {
      throw new TypeError(`State ${what}: ${(e as Error).message}`);
    }
    if (problems.length)
      throw new TypeError(
        `State ${what}: ${problems.map((p) => `${p.at} ${p.message}`.trim()).join("; ")}`,
      );
  };
  const schemaOf = (key: string, family: boolean): StandardSchema => {
    const schema = Object.hasOwn(decl, key) ? decl[key] : undefined;
    if (!schema) throw new Error(`State key "${key}" is not declared (defineServer's state)`);
    if (isMap(schema) !== family)
      throw new Error(
        family
          ? `State key "${key}" is not a family: use state.get/put/delete`
          : `State key "${key}" is a family (s.map): use state.map("${key}")`,
      );
    return schema;
  };
  const maps = new Map<string, StateMap<StandardSchema>>();
  const state: {
    get(key: string): unknown;
    put(key: string, value: unknown): void;
    delete(key: string): void;
    map(name: string): StateMap<StandardSchema>;
  } = {
    get: (key) => read(schemaOf(key, false), kv.get(key)) as never,
    put: (key, value) => {
      check(`"${key}"`, schemaOf(key, false), value);
      kv.put(key, value);
    },
    delete: (key) => {
      schemaOf(key, false);
      kv.delete(key);
    },
    map: (name) => {
      const item = (schemaOf(name, true) as MapSchema)["~map"];
      let map = maps.get(name);
      if (!map) {
        const at = (sub: string) => {
          // "" is a key too: `<name>/` (a member's data keyed by "", the runtime's own work)
          if (typeof sub !== "string") throw new TypeError(`State "${name}": a key is a string`);
          return `${name}/${sub}`;
        };
        map = {
          get: (sub) => read(item, kv.get(at(sub))) as never,
          put: (sub, value) => {
            check(`"${name}/${sub}"`, item, value);
            kv.put(at(sub), value);
          },
          delete: (sub) => kv.delete(at(sub)),
          list: (prefix = "") =>
            kv
              .list(`${name}/${prefix}`)
              .map(([k, v]) => [k.slice(name.length + 1), v] as [string, never]),
        };
        maps.set(name, map);
      }
      return map;
    },
  };
  return state as unknown as State<D>;
}
