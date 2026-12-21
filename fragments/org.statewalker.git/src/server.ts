// The git fragment's server half (its instance), its package's `./server` entry, built and loaded
// apart from the runtime half: the checkpoints' storage, the instance's own `sqlite` FilesApi
// served as the webrun-files-rpc protocol (as system.files serves a project's), so the
// checkpoints never touch a project's files or its `.git` (statewalker-root#858).

import { defineServer, type ServerOf } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import type { CheckpointStoreApi } from "./api.js";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** The instance's storage of the checkpoints: one hidden repository per project, by name. */
export const STORAGE = { backend: "sqlite", root: "checkpoints" } as const;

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
} satisfies ServerOf<CheckpointStoreApi>; // the checkpoints' storage, each method with its context

export const server = defineServer(methods);
