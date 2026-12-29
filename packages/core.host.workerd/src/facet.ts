/// <reference path="./cloudflare-workers.d.ts" />
// The FACET of a fragment supervisor (statewalker/statewalker-root#981; fragment-supervisor.ts):
// the Durable Object class a loaded server half runs in. The supervisor's dynamic worker, one per
// code id `<fragment id>@<server hash>`, is the host release's shared modules, the archive's server
// module, and a main generated over this entry:
//
//   import * as half from "./server.<hash>.js";
//   import { serverFacet, workflowRunner } from "@statewalker/core.host.workerd/facet";
//   export const ServerFacet = serverFacet(half);
//   export const WorkflowRunner = workflowRunner(half);
//
// `WorkflowRunner` runs the half's Workflows (statewalker/statewalker-root#983): the host's one
// Workflow class (fragment-supervisor.ts `fragmentWorkflowClass`) forwards each run to it.
//
// The class holds the fragment's own storage (the facet's SQLite, kept across code changes) and
// nothing of the platform's: each call brings, as an RPC stub, the supervisor's host for that
// call (core.host server-facet.ts `FacetHost`). Its env holds only what the archive's
// manifest declares: `LOADER`, a forwarding stub of the supervisor's Worker Loader.

import { DurableObject, WorkerEntrypoint } from "cloudflare:workers";
import {
  type FacetCall,
  type FacetHost,
  runLoadedWorkflow,
  ServerFacetCell,
  serverOfModule,
  type WorkflowHost,
} from "@statewalker/core.host/facet";
import type { WorkerLoader, WorkflowEvent, WorkflowStep } from "@statewalker/core.sdk";

/** The forwarding stub of the supervisor's Worker Loader (fragment-supervisor.ts `LoaderForward`):
 * a loader can't be handed to a facet, so each `fetch` of a dynamic worker, and each call of a
 * method of its entrypoint, is forwarded. */
export interface LoaderForwardStub {
  forward(
    id: string,
    code: () => unknown,
    entrypoint: string | undefined,
    request: Request,
  ): Promise<Response>;
  call(
    id: string,
    code: () => unknown,
    entrypoint: string | undefined,
    method: string,
    args: unknown[],
  ): Promise<unknown>;
  /** Ends the dynamic worker `id` of this fragment. */
  end(id: string): Promise<void>;
}

/** What a facet's env holds: only what its archive declares. */
export interface FacetEnv {
  LOADER?: LoaderForwardStub;
}

/** `ctx.loader` over the forwarding stub: core.sdk's `WorkerLoader` shape, whose entrypoints
 * answer their own methods too, as a loader's do, and whose Workers can be ended when the host's
 * can (`ends`). */
const forwardingLoader = (stub: LoaderForwardStub, ends: boolean): WorkerLoader => {
  /** The Workers being ended: a call made after `dispose` is sent once the old one is gone. */
  const ending = new Map<string, Promise<void>>();
  const end = (id: string) => {
    const its = stub
      .end(id)
      .catch((e: unknown) => console.error(`A loaded Worker "${id}" was not ended:`, e))
      .then(() => {
        if (ending.get(id) === its) ending.delete(id);
      });
    ending.set(id, its);
  };
  return {
    get: (id, code) => {
      let disposed = false;
      return {
        getEntrypoint: (name) => {
          const entrypoint = {
            fetch: async (input: string | Request, init?: RequestInit) => {
              const request = new Request(input, init);
              await ending.get(id);
              return stub.forward(id, code, name, request);
            },
          };
          return new Proxy(entrypoint, {
            get: (target, method) =>
              // `then`: an entrypoint is no promise
              typeof method === "symbol" || method === "then" || method in target
                ? Reflect.get(target, method)
                : async (...args: unknown[]) => {
                    await ending.get(id);
                    return stub.call(id, code, name, method, args);
                  },
          });
        },
        ...(ends && {
          dispose: () => {
            if (!disposed) end(id);
            disposed = true;
          },
        }),
      };
    },
  };
};

/** An RPC stub the facet keeps past the call that gave it (workerd disposes a parameter's stubs
 * when the call returns, unless duplicated). */
type Duplicable = FacetHost & { dup?(): FacetHost; [Symbol.dispose]?(): void };

/** An archive's server module: its `server` export, or its definition's. */
type ServerModule = Parameters<typeof serverOfModule>[0];

/** A run, as the host's Workflow class forwards it. */
export interface ForwardedRun {
  workflow: string;
  appRuntime: string;
  job?: true;
  event: WorkflowEvent<unknown>;
}

/** The entrypoint that runs an archive's Workflows: `step` and `host` are RPC stubs. */
export function workflowRunner(module: ServerModule): new (ctx: never, env: never) => object {
  return class WorkflowRunner extends WorkerEntrypoint<FacetEnv> {
    async run({ workflow, ...run }: ForwardedRun, step: WorkflowStep, host: WorkflowHost) {
      return runLoadedWorkflow(module, workflow, this.ctx, run, step, host);
    }
  };
}

/** The facet's Durable Object class over an archive's server module; `ends`: the host's Worker
 * Loader can end a Worker it loaded (its handles have `dispose`). */
export function serverFacet(
  module: ServerModule,
  { ends = false }: { ends?: boolean } = {},
): new (
  ctx: never,
  env: never,
) => object {
  const server = serverOfModule(module);
  return class ServerFacet extends DurableObject<FacetEnv> {
    cell = new ServerFacetCell(
      this.ctx.storage,
      server,
      this.env.LOADER ? forwardingLoader(this.env.LOADER, ends) : undefined,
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
