// @statewalker/core.app-runtime/page: the page's end of its storage connection (page-files.ts is the
// runtime's): the page serves the storages only it holds (OPFS, picked folders) and answers the
// runtime's vault requests, and the paths and frames the page reaches the runtime with
// (statewalker-root#836: what a page imports, without the runtime's cells).

import type { FilesSpec, VaultRequest } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import { decode, encode, type FramePort } from "./page-protocol.js";

export { type Port, socketPort } from "./page-protocol.js";
export { apiPath, connectionPath, contentPath, type Kind, runtimePrefix } from "./rpc.js";
export type { FramePort };

/** What answers the runtime's vault requests (core.page.browser's vaultAgent). */
export interface VaultResponder {
  answer(request: VaultRequest): Promise<unknown>;
}

/** The page's end: opens each storage once (`open`) and answers the runtime's calls with a
 * FilesRpc server over it; answers its vault requests with `vault`, if this end holds one. */
export function servePageFiles(
  port: FramePort,
  open: (spec: FilesSpec) => Promise<FilesApi>,
  vault?: VaultResponder,
): void {
  const servers = new Map<string, Promise<ReturnType<typeof newFilesRpcServer>>>();
  const serverOf = (spec: FilesSpec) => {
    const key = `${spec.backend}:${spec.root ?? spec.handle}`;
    let server = servers.get(key);
    if (!server) {
      server = open(spec).then((fs) => newFilesRpcServer({ fs }));
      servers.set(key, server);
      server.catch(() => servers.delete(key)); // a refused grant may be granted later
    }
    return server;
  };
  port.addEventListener("message", async ({ data }) => {
    const {
      id,
      spec,
      method,
      args,
      vault: request,
    } = decode(String(data)) as {
      id: number;
      spec: FilesSpec;
      method: keyof FilesRpc;
      args: unknown[];
      vault?: VaultRequest;
    };
    try {
      if (request) {
        if (!vault) throw new Error("This client holds no vault");
        return port.postMessage(encode({ id, value: await vault.answer(request) }));
      }
      const rpc = await serverOf(spec);
      const value = await (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
      port.postMessage(encode({ id, value: value ?? null }));
    } catch (e) {
      port.postMessage(encode({ id, error: String((e as Error)?.message ?? e) }));
    }
  });
  port.start?.();
}
