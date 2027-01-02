// PROTOTYPE: what a cell sees of its host: three Durable Object namespaces, reached by name, one
// RPC method each (`call(method, args)`), typed by the methods the kind answers (rpc.ts). The
// Worker (core.host.workerd) and the in-process host (core.host.node) give the same shape.

import type { BigFilesBucket, ShippedFetcher, WorkerLoader } from "@statewalker/core.sdk";
import type { AddressesCell } from "./addresses.js";
import type { ArchiveStoreCell } from "./archive-store.js";
import type { FragmentCell } from "./fragment-cell.js";
import type { ProfileCell } from "./profile-cell.js";
import type { MethodOf } from "./rpc.js";
import type { RuntimeCell } from "./runtime-cell.js";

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
  /** The host's archive store (archive-store.ts), one object named "host": fragments uploaded at
   * run time. Absent on a host that binds none: its runtimes have only the compiled-in catalog. */
  STORE?: CellNamespace<ArchiveStoreCell, MethodOf<"store">>;
  /** The host's public addresses (addresses.ts), one object named "host". Absent on a host that binds
   * none: nothing there is open to visitors. */
  ADDRESSES?: CellNamespace<AddressesCell, MethodOf<"addresses">>;
  /** The host's Worker Loader (`worker_loaders`, statewalker-platform#413), given to the
   * fragments that declare `bindings: { loader: true }`; absent where the host has none. */
  LOADER?: WorkerLoader;
  /** The application's shipped files (core.sdk shipped.ts), for the fragments that declare
   * `bindings: { shipped: true }`: a static assets binding, a disk of workerd's. */
  SHIPPED?: ShippedFetcher;
  /** Where they are served instead, in a tab: beside its page. */
  SHIPPED_URL?: string;
  /** The host's big files (core.sdk big-files.ts): an R2 bucket, for the fragments that declare
   * `bindings: { bigFiles: true }`. Absent on a host that binds none. */
  BIG_FILES?: BigFilesBucket;
  /** "1": the edge serves the debug routes (./edge). */
  DEBUG_API?: string;
  /** The gateway's root key pair (hex), which signs and checks tokens (@statewalker/core.sdk/access). */
  AUTH_PUBLIC_KEY: string;
  AUTH_SECRET_KEY?: string;
  /** "1": POST /auth/dev-login { user } signs anyone in (the development issuer, Q1). */
  AUTH_DEV?: string;
  /** The host people see in their browser's address (`app.example.org`): what they sign when they
   * sign in names it. Without it, they sign in on this machine only (`localhost`, `127.0.0.1`). */
  AUTH_HOST?: string;
  /** The origins of the public addresses, `https://{name}.sites.example.org`: a wildcard DNS name and
   * certificate that lead here, best on a domain the workbench is not on. Without it, there are none. */
  PUBLIC_ORIGIN?: string;
  /** The addresses or networks (`172.64.0.0/13`), by commas, of proxies in front that are not on this
   * machine or its private network: what they say of a visitor's address is believed
   * (visitor-address.ts). */
  TRUSTED_PROXIES?: string;
  /** "1": whoever owns an app runtime may bring people in to this host, with an invite made on its
   * page. Without it, only the host's keeper makes invites (`statewalker-invite`). */
  AUTH_INVITES?: string;
  /** "1", as `init` writes it: while nobody has come yet, the first visitor takes a name and keeps
   * the host (people.ts). Never on a host that had people before it kept their list. */
  AUTH_SETUP?: string;
  /** "1": whoever opens the page may start, with a key their browser makes and a name the host gives
   * (./edge/sign-in `/auth/enter`). Such a visitor runs no code of their own here until a keeper
   * trusts them (people.ts). Not while the host waits for its first keeper. */
  AUTH_OPEN?: string;
  /** Who may bring applications here from another host (moving.ts): "1", whoever is signed in; or
   * names, by commas or spaces. Without it, nobody. */
  AUTH_ARRIVALS?: string;
  /** The host's policy: days a removed app runtime stays restorable, at most (and by default) 30. */
  RUNTIME_REMOVAL_DAYS?: string;
}

/** A stub called with a method name that arrives as a string (the edge, the debug route): the
 * Durable Object checks it (rpc.ts `dispatch`). */
export type AnyStub = {
  call(method: string, args: unknown[]): Promise<unknown>;
  fetch(request: Request): Promise<Response>;
};
