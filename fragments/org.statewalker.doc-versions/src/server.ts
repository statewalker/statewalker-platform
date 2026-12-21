// The versioned documents fragment's server half (its instance): the versions' storage, the
// instance's own `sqlite` FilesApi served as the webrun-files-rpc protocol (as the git fragment's
// checkpoints are), so the versions persist with the instance and never touch a project's files or
// its `.git` (statewalker-root#863). The package's `./server` entry, built and loaded apart from the
// runtime half (which imports it as a type only); checked against `VersionsServerApi` (api.ts).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import type { VersionsServerApi } from "./api.js";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** The instance's storage of the versions: one hidden repository per document, by its URI. */
export const STORAGE = { backend: "sqlite", root: "versions" } as const;

const methods = {
  rpc: async ({ files }, method: string, args: unknown[]) => {
    const fs = await files(STORAGE);
    let rpc = servers.get(fs);
    if (!rpc) {
      rpc = newFilesRpcServer({ fs });
      servers.set(fs, rpc);
    }
    return (rpc[method as keyof FilesRpc] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
} satisfies ServerOf<VersionsServerApi>;

export const server = defineServer(methods);
