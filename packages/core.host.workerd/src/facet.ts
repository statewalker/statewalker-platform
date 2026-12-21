/// <reference path="./cloudflare-workers.d.ts" />
// The FACET of a fragment supervisor (statewalker/statewalker-root#981; fragment-supervisor.ts):
// the Durable Object class a loaded server half runs in. The supervisor's dynamic worker, one per
// code id `<fragment id>@<server hash>`, is the host release's shared modules, the archive's server
// module, and a main generated over this entry:
//
//   import * as half from "./server.<hash>.js";
//   import { serverFacet } from "@statewalker/core.host.workerd/facet";
//   export const ServerFacet = serverFacet(half);
//
// The class holds the fragment's own storage (the facet's SQLite, kept across code changes) and
// nothing of the platform's: each call brings, as an RPC stub, the supervisor's host for that
// call (core.app-runtime server-facet.ts `FacetHost`). Its env holds only what the archive's
// manifest declares: `LOADER`, a forwarding stub of the supervisor's Worker Loader.

import { DurableObject } from "cloudflare:workers";
import {
  type FacetCall,
  type FacetHost,
  ServerFacetCell,
  serverOfModule,
} from "@statewalker/core.app-runtime/facet";
import type { WorkerLoader } from "@statewalker/core.kernel";

/** The forwarding stub of the supervisor's Worker Loader (fragment-supervisor.ts `LoaderForward`):
 * a loader can't be handed to a facet, so each `fetch` of a dynamic worker is forwarded. */
export interface LoaderForwardStub {
  forward(
    id: string,
    code: () => unknown,
    entrypoint: string | undefined,
    request: Request,
  ): Promise<Response>;
}

/** What a facet's env holds: only what its archive declares. */
export interface FacetEnv {
  LOADER?: LoaderForwardStub;
}

/** `ctx.loader` over the forwarding stub: the kernel's `WorkerLoader` shape. */
const forwardingLoader = (stub: LoaderForwardStub): WorkerLoader => ({
  get: (id, code) => ({
    getEntrypoint: (name) => ({
      fetch: (input, init) => stub.forward(id, code, name, new Request(input, init)),
    }),
  }),
});

/** An RPC stub the facet keeps past the call that gave it (workerd disposes a parameter's stubs
 * when the call returns, unless duplicated). */
type Duplicable = FacetHost & { dup?(): FacetHost; [Symbol.dispose]?(): void };

/** The facet's Durable Object class over an archive's server module (its `server` export, or its
 * definition's). */
export function serverFacet(module: {
  server?: unknown;
  default?: { server?: unknown };
}): new (
  ctx: never,
  env: never,
) => object {
  const server = serverOfModule(module);
  return class ServerFacet extends DurableObject<FacetEnv> {
    cell = new ServerFacetCell(
      this.ctx.storage,
      server,
      this.env.LOADER ? forwardingLoader(this.env.LOADER) : undefined,
    );
    #kept = new Map<string, Duplicable>();

    has(method: string) {
      return this.cell.has(method);
    }

    run(method: string, args: unknown[], call: FacetCall, host: Duplicable) {
      // one duplicate per app runtime, for what the instance sends after the call (a watcher's
      // events, an alarm set later); the previous one is let go
      const kept = host.dup?.();
      if (kept) {
        this.#kept.get(call.appRuntime)?.[Symbol.dispose]?.();
        this.#kept.set(call.appRuntime, kept as Duplicable);
      }
      return this.cell.run(method, args, call, host, kept);
    }

    purge() {
      this.cell.purge();
    }
  };
}
