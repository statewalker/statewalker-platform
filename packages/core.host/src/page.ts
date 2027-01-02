// @statewalker/core.host/page: the page's end of its storage connection (page-files.ts is the
// runtime's): the page serves the storages only it holds (OPFS, picked folders) and answers the
// runtime's vault requests, and the paths and frames the page reaches the runtime with
// (statewalker-root#836: what a page imports, without the runtime's cells).

import {
  type FilesSpec,
  isStorageError,
  REOPEN_STORAGE,
  type VaultRequest,
} from "@statewalker/core.sdk";
import { pagedList, readsAhead } from "@statewalker/core.sdk/files";
import type { FilesApi } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcServer } from "@statewalker/webrun-files-rpc";
import { decode, encode, type FramePort } from "./page-protocol.js";

export { newApplicationId } from "./application-id.js";
export { type Port, socketPort } from "./page-protocol.js";
export { PEOPLE } from "./people.js";
export {
  apiPath,
  connectionPath,
  contentPath,
  fragmentPath,
  type Kind,
  runtimePrefix,
} from "./rpc.js";
export { ownNameOf } from "./visitor-names.js";
export type { FramePort };

/** What answers the runtime's vault requests (core.shell.browser's vaultAgent). */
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
  const keyOf = (spec: FilesSpec) => `${spec.backend}:${spec.root ?? spec.handle}`;
  const serverOf = (spec: FilesSpec) => {
    const key = keyOf(spec);
    let server = servers.get(key);
    if (!server) {
      server = open(spec).then((fs) => ({
        ...readsAhead(newFilesRpcServer({ fs })),
        list: pagedList(fs),
      }));
      servers.set(key, server);
      const mine = server;
      server.catch(() => servers.get(key) === mine && servers.delete(key)); // a refused grant may be granted later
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
      method: keyof FilesRpc | typeof REOPEN_STORAGE;
      args: unknown[];
      vault?: VaultRequest;
    };
    try {
      if (request) {
        if (!vault) throw new Error("This client holds no vault");
        return port.postMessage(encode({ id, value: await vault.answer(request) }));
      }
      // Reconnect: the storage is opened again (its folder's access asked for, say)
      if (method === REOPEN_STORAGE) servers.delete(keyOf(spec));
      const rpc = await serverOf(spec);
      if (method === REOPEN_STORAGE) return port.postMessage(encode({ id, value: null }));
      const value = await (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
      port.postMessage(encode({ id, value: value ?? null }));
    } catch (e) {
      port.postMessage(
        encode({
          id,
          error: String((e as Error)?.message ?? e),
          ...(isStorageError(e) ? { refused: e.reason } : {}),
        }),
      );
    }
  });
  port.start?.();
}
