// The versioned documents fragment's server half (its instance): the versions' storage, the
// instance's own `sqlite` FilesApi served as the webrun-files-rpc protocol (as the git fragment's
// checkpoints are), so the versions persist with the instance and never touch a project's files or
// its `.git` (statewalker-root#863).

import { defineServer, type FragmentLink } from "@statewalker/core.kernel";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** The instance's storage of the versions: one hidden repository per document, by its URI. */
export const STORAGE = { backend: "sqlite", root: "versions" } as const;

export const server = defineServer({
  rpc: async ({ files }, method: keyof FilesRpc, args: unknown[]) => {
    const fs = await files(STORAGE);
    let rpc = servers.get(fs);
    if (!rpc) {
      rpc = newFilesRpcServer({ fs });
      servers.set(fs, rpc);
    }
    return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
});

/** `keep`: how many versions a document keeps ("all", or a number). */
export type Settings = { auto: boolean; keep: string };
export type Link = FragmentLink<typeof server, Settings>;
