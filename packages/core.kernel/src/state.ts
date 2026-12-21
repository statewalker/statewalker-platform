// Typed stored state (ADR fragment-declaration-api, amendment of 2026-12-21 "typed stored state";
// statewalker/statewalker-root#1027): a server part declares its key-value state once, with the
// kernel's schemas (`defineServer(methods, { state: { count: s.integer({ default: 0 }) } })`), and
// its methods read and write it through `ctx.state`, typed: `get` (a key never written reads its
// schema's `default`), `put` (checked against the schema, throws on a mismatch and stores
// nothing), `delete`; a family of computed keys is `s.map(schema)`, reached as
// `state.map(name)` and stored as `<name>/<sub>`. Keys are stored under their declared names, with
// plain JSON values, in the instance's key-value store (`Kv`), so a fragment moves to `state`
// without migrating its data. Schema changes are additive; an incompatible one takes a new key.

import type { Problem } from "./json-schema.js";
import type { Infer, MapSchema, Schema } from "./schema.js";
import type { Kv } from "./storage.js";

/** A server part's stored state, declared: each key's schema (`s.*`), or a family of keys
 * (`s.map(schema)`). */
export type StateDeclaration = Readonly<Record<string, Schema>>;

/** The keys of `D` declared as families (`s.map`). */
export type StateMapKeys<D> = {
  [K in keyof D]: D[K] extends { readonly "~map": Schema } ? K : never;
}[keyof D] &
  string;
/** The keys of `D` declared as single values. */
export type StateKeys<D> = Exclude<keyof D & string, StateMapKeys<D>>;
/** What reading a key of schema `S` answers: its value, its `default` when never written, or
 * `undefined` for a schema without one. */
export type StateRead<S> = S extends { readonly default: unknown }
  ? Infer<S>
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

/** What checks a value against plain JSON Schema (the kernel's `validate`). */
export type StateValidator = (schema: object, value: unknown) => Problem[];

/** A declared key's name: not empty, no `/` (a family's separator), not starting with `_` (the
 * instance's own keys). */
const NAME = /^[^_/][^/]*$/;

const isMap = (schema: Schema): schema is MapSchema =>
  Boolean((schema as Partial<MapSchema>)["~map"]);

/** Checks a state declaration (`defineServer`): every name storable, every value a schema. */
export function checkStateDeclaration(declaration: StateDeclaration): void {
  for (const [name, schema] of Object.entries(declaration)) {
    if (!NAME.test(name))
      throw new Error(
        `State key "${name}": a declared key has no "/" and does not start with "_" (the instance's own)`,
      );
    if (typeof (schema as Partial<Schema>)?.["~standard"] !== "object")
      throw new Error(`State key "${name}": not a schema (declare it with s.*)`);
  }
}

/**
 * The typed state over `kv`, as `declaration` describes it; `validate` checks each `put` (the
 * kernel's `validate`, given by the host, so a server part carries no validator). A key not
 * declared throws, read or written.
 */
export function openState<D extends StateDeclaration>(
  kv: Kv,
  declaration: D | undefined,
  validate: StateValidator,
): State<D> {
  const decl: StateDeclaration = declaration ?? {};
  const plain = new Map<Schema, object>();
  const jsonOf = (schema: Schema) => {
    let json = plain.get(schema);
    if (!json) {
      json = JSON.parse(JSON.stringify(schema)) as object;
      plain.set(schema, json);
    }
    return json;
  };
  const read = (schema: Schema, stored: unknown) =>
    stored !== undefined
      ? stored
      : schema.default !== undefined
        ? structuredClone(schema.default)
        : undefined;
  /** The value as stored (JSON: an undefined property left out), checked by `schema`. */
  const check = (what: string, schema: Schema, value: unknown) => {
    const json = value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const problems = validate(jsonOf(schema), json);
    if (problems.length)
      throw new TypeError(
        `State ${what}: ${problems.map((p) => `${p.at} ${p.message}`.trim()).join("; ")}`,
      );
  };
  const schemaOf = (key: string, family: boolean): Schema => {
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
  const maps = new Map<string, StateMap<Schema>>();
  const state: {
    get(key: string): unknown;
    put(key: string, value: unknown): void;
    delete(key: string): void;
    map(name: string): StateMap<Schema>;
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
