// PROTOTYPE: what a cell sees of its host: three Durable Object namespaces, reached by name, one
// RPC method each (`call(method, args)`), typed by the methods the kind answers (rpc.ts). The
// Worker (hosts/worker.ts) and the in-process host (hosts/local-host.ts) give the same shape.

import type { FragmentCell } from "./fragment-cell.ts";
import type { ProfileCell } from "./profile-cell.ts";
import type { MethodOf } from "./rpc.ts";
import type { RuntimeCell } from "./runtime-cell.ts";

type Args<F> = F extends (...args: infer A) => unknown ? A : never;
type Result<F> = F extends (...args: never[]) => infer R ? Awaited<R> : never;

export interface CellStub<C, M extends keyof C> {
  call<K extends M>(method: K, args: Args<C[K]>): Promise<Result<C[K]>>;
  /** The Durable Object's fetch (on the Worker hosts: the runtime's WebSocket upgrades). */
  fetch(request: Request): Promise<Response>;
}

export interface CellNamespace<C, M extends keyof C> {
  getByName(name: string): CellStub<C, M>;
}

export interface Env {
  RUNTIME: CellNamespace<RuntimeCell, MethodOf<"runtime">>;
  FRAGMENT: CellNamespace<FragmentCell, MethodOf<"fragment">>;
  PROFILE: CellNamespace<ProfileCell, MethodOf<"profile">>;
  /** "1": the edge serves the debug routes (src/hosts/edge.ts). */
  DEBUG_API?: string;
  /** The gateway's root key pair (hex), which signs and checks tokens (@statewalker/core.access). */
  AUTH_PUBLIC_KEY: string;
  AUTH_SECRET_KEY?: string;
  /** "1": POST /auth/dev-login { user } signs anyone in (the development issuer, Q1). */
  AUTH_DEV?: string;
  /** The host's policy: days a removed app runtime stays restorable, at most (and by default) 30. */
  RUNTIME_REMOVAL_DAYS?: string;
}

/** A stub called with a method name that arrives as a string (the edge, the debug route): the
 * Durable Object checks it (rpc.ts `dispatch`). */
export type AnyStub = {
  call(method: string, args: unknown[]): Promise<unknown>;
  fetch(request: Request): Promise<Response>;
};
