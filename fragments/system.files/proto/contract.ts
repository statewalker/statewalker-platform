// SCRATCH (H11): the smallest `contract()` of 02-contract-implement.md that types the leaves as
// today's tokens, so the d.ts emit of one nested contract object can be measured. Two typings:
// `contract` returns an anonymous, resolved mapped type (each leaf flattened by `Simplify`);
// `contractAliased` returns the named alias `Contract<Id, C>` (the naive form). Not wired in.
import {
  type AdapterToken,
  type ArgsFrom,
  adapterToken,
  type CommandAccess,
  type CommandToken,
  commandToken,
  type OutputOf,
  type Schema,
  type ViewToken,
  viewToken,
} from "@statewalker/core.kernel";

declare const MARK: unique symbol;
/** A phantom type marker: plain data at run time, `T` for the checker. */
export interface TypeMarker<T> {
  readonly id?: string;
  readonly global?: boolean;
  readonly [MARK]?: T;
}
export const type = <T>(o: { id?: string } = {}): TypeMarker<T> => o;
export const view = <T>(o: { id?: string; global?: boolean } = {}): TypeMarker<T> => o;

interface CommandSpec {
  id?: string;
  title: string;
  access?: CommandAccess;
  expose?: readonly string[];
  input?: Schema;
  output?: Schema;
  errors?: Readonly<Record<string, Schema>>;
}
interface ContractSpec {
  title: string;
  commands?: Record<string, CommandSpec>;
  adapters?: Record<string, TypeMarker<unknown>>;
  views?: Record<string, TypeMarker<unknown>>;
}

// biome-ignore lint/complexity/noBannedTypes: the empty object type, as the kernel's NoErrors
type Empty = {};
type Simplify<T> = { [K in keyof T]: T[K] } & Empty;
type Marked<M> = M extends TypeMarker<infer T> ? T : never;
type Errs<S> = S extends { errors: infer E } ? { [K in keyof E]: Simplify<OutputOf<E[K]>> } : Empty;
type In<S> = S extends { input: infer I } ? Simplify<ArgsFrom<I>> : Record<string, unknown>;
type Out<S> = S extends { output: infer O } ? Simplify<OutputOf<O>> : unknown;
type Cmds<C> = C extends { commands: infer M } ? M : Empty;
type Adps<C> = C extends { adapters: infer M } ? M : Empty;
type Vws<C> = C extends { views: infer M } ? M : Empty;

/** The naive return type: a named alias over the inferred spec. */
export type Contract<Id extends string, C extends ContractSpec> = {
  readonly id: Id;
  readonly title: string;
  readonly commands: {
    readonly [K in keyof Cmds<C>]: CommandToken<In<Cmds<C>[K]>, Out<Cmds<C>[K]>, Errs<Cmds<C>[K]>>;
  };
  readonly adapters: { readonly [K in keyof Adps<C>]: AdapterToken<Marked<Adps<C>[K]>> };
  readonly views: { readonly [K in keyof Vws<C>]: ViewToken<Marked<Vws<C>[K]>> };
};

const kebab = (k: string) => k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);

function build(id: string, spec: ContractSpec) {
  const commands: Record<string, unknown> = {};
  for (const [k, { id: local, ...c }] of Object.entries(spec.commands ?? {}))
    commands[k] = commandToken(`${id}/${local ?? kebab(k)}`, c);
  const adapters: Record<string, unknown> = {};
  for (const [k, m] of Object.entries(spec.adapters ?? {}))
    adapters[k] = adapterToken(`${id}/${m.id ?? kebab(k)}`);
  const views: Record<string, unknown> = {};
  for (const [k, m] of Object.entries(spec.views ?? {}))
    views[k] = viewToken(m.global ? (m.id ?? k) : `${id}/${m.id ?? kebab(k)}`);
  return { id, title: spec.title, commands, adapters, views };
}

/** Resolved form: the return type is written inline (no alias), so the emitter must expand it. */
export function contract<const Id extends string, const C extends ContractSpec>(
  id: Id,
  spec: C,
): {
  readonly id: Id;
  readonly title: string;
  readonly commands: {
    readonly [K in keyof Cmds<C>]: CommandToken<In<Cmds<C>[K]>, Out<Cmds<C>[K]>, Errs<Cmds<C>[K]>>;
  };
  readonly adapters: { readonly [K in keyof Adps<C>]: AdapterToken<Marked<Adps<C>[K]>> };
  readonly views: { readonly [K in keyof Vws<C>]: ViewToken<Marked<Vws<C>[K]>> };
} {
  return build(id, spec) as never;
}

/** Naive form: the named alias. */
export function contractAliased<const Id extends string, const C extends ContractSpec>(
  id: Id,
  spec: C,
): Contract<Id, C> {
  return build(id, spec) as never;
}
