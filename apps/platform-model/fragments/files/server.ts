// The files fragment's server half (its instance): the project's FilesApi, served as the
// webrun-files-rpc protocol. One protocol call per server call; streams (reads and writes in
// chunks) live in this instance's memory between calls, one RPC server per open FilesApi.

import type { FilesApi } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import { defineServer, type FragmentLink } from "../../src/model/fragment.ts";
import type { FilesSpec } from "./api.ts";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

export const server = defineServer({
  rpc: async ({ files }, spec: FilesSpec, method: keyof FilesRpc, args: unknown[]) => {
    const fs = await files(spec);
    let rpc = servers.get(fs);
    if (!rpc) {
      rpc = newFilesRpcServer({ fs });
      servers.set(fs, rpc);
    }
    return (rpc[method] as (...a: unknown[]) => Promise<unknown>)(...args);
  },
});

export type Link = FragmentLink<typeof server>;
