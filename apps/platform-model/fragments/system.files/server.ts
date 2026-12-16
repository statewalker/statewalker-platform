// The files fragment's server half (its instance): the project's FilesApi, served as the
// webrun-files-rpc protocol. One protocol call per server call; streams (reads and writes in
// chunks) live in this instance's memory between calls, one RPC server per open FilesApi.
// `export` and `import` carry the files of the projects this instance stores (the `sqlite`
// storages) in an app runtime's export bundle, as base64 by path (statewalker-root#741).

import {
  defineServer,
  type FragmentLink,
  fromBase64,
  type ProjectDeclaration,
  toBase64,
} from "@statewalker/core.kernel";
import { type FilesApi, readFile } from "@statewalker/webrun-files";
import {
  type FilesRpc,
  type FilesRpcServer,
  newFilesRpcServer,
} from "@statewalker/webrun-files-rpc";
import type { FilesSpec } from "./api.ts";

const servers = new WeakMap<FilesApi, FilesRpcServer>();

/** The storage a project keeps in this instance, if it does (as adapters.ts `storageOf`). */
const ownStorage = (project: string | ProjectDeclaration): FilesSpec | undefined => {
  const p = typeof project === "string" ? { name: project } : project;
  const spec = (p.files as FilesSpec | undefined) ?? { backend: "sqlite", root: p.name };
  return spec.backend === "sqlite" ? spec : undefined;
};
const nameOf = (project: string | ProjectDeclaration) =>
  typeof project === "string" ? project : project.name;

/** project name -> path -> base64 bytes */
export type FilesExport = Record<string, Record<string, string>>;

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
  export: async ({ files }, o: { projects: (string | ProjectDeclaration)[] }) => {
    const out: FilesExport = {};
    for (const project of o.projects) {
      const spec = ownStorage(project);
      if (!spec) continue;
      const fs = await files(spec);
      const entries: Record<string, string> = {};
      for await (const info of fs.list("/", { recursive: true }))
        if (info.kind === "file") entries[info.path] = toBase64(await readFile(fs, info.path));
      out[nameOf(project)] = entries;
    }
    return out;
  },
  import: async (
    { files },
    data: FilesExport,
    o: { projects: (string | ProjectDeclaration)[] },
  ) => {
    for (const project of o.projects) {
      const spec = ownStorage(project);
      const entries = data?.[nameOf(project)];
      if (!spec || !entries) continue;
      const fs = await files(spec);
      for (const [path, bytes] of Object.entries(entries))
        await fs.write(path, [fromBase64(bytes)]);
    }
  },
});

export type Link = FragmentLink<typeof server>;
