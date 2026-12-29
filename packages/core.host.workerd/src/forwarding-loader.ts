// `ctx.loader` of a fragment installed at run time (facet.ts): a Worker Loader over a stub of the
// host's, since a loader can't be handed to a facet.

import type { WorkerLoader } from "@statewalker/core.sdk";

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

/** `ctx.loader` over the forwarding stub: core.sdk's `WorkerLoader` shape, whose entrypoints
 * answer their own methods too, as a loader's do, and whose Workers can be ended when the host's
 * can (`ends`). The host gets calls and ends in the order they were made here. */
export function forwardingLoader(stub: LoaderForwardStub, ends: boolean): WorkerLoader {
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
      let disposals = 0;
      /** Whether the handle was used since its last `dispose`: a handle that was not ends nothing,
       * since the id may be another's by then. */
      let used = true;
      const send = async <T>(call: () => Promise<T>): Promise<T> => {
        used = true;
        const before = ending.get(id);
        if (!before) return call();
        const at = disposals;
        await before;
        if (at !== disposals) throw new Error(`The loaded Worker "${id}" was ended`);
        return call();
      };
      return {
        getEntrypoint: (name) => {
          const entrypoint = {
            fetch: async (input: string | Request, init?: RequestInit) => {
              const request = new Request(input, init);
              return send(() => stub.forward(id, code, name, request));
            },
          };
          return new Proxy(entrypoint, {
            get: (target, method) =>
              // `then`: an entrypoint is no promise
              typeof method === "symbol" || method === "then" || method in target
                ? Reflect.get(target, method)
                : (...args: unknown[]) => send(() => stub.call(id, code, name, method, args)),
          });
        },
        ...(ends && {
          dispose: () => {
            if (!used) return;
            used = false;
            disposals++;
            end(id);
          },
        }),
      };
    },
  };
}
