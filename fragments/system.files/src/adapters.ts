// The files fragment's adapters: every project gets its storage as a FilesApi (a webrun-files-rpc
// client whose calls go to this fragment's instance, or for a storage a page holds, to that
// page), every resource its content through it.
// A storage spec may name secrets as `vault:<key>` (an S3 key): the user's vault fills them in for
// each call, so the stored spec never holds one.

import type { Mount } from "@statewalker/core.kernel";
import { Content, isPageBackend, PageFiles, provide, Vault } from "@statewalker/core.kernel";
import { tryReadFile, tryReadText, writeText } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import { FileContent, type FilesSpec, ID, ProjectFiles } from "./api.js";
import { callerFiles } from "./ops.js";
import type { Link } from "./server.js";

const LIST_LIMIT = 500; // a project mounted on a big folder lists its first 500 files

/** The storage a project declares; a project with none keeps its files in this instance. */
export const storageOf = (project: Mount): FilesSpec =>
  (project.options.files as FilesSpec | undefined) ?? { backend: "sqlite", root: project.name };

export const adapters = (f: Link) => [
  provide(ProjectFiles, {
    level: "mount",
    create: (project) => {
      const spec = storageOf(project);
      // a storage a page holds is called through the page; any other, through this
      // fragment's instance
      const page = isPageBackend(spec.backend) ? project.workspace.require(PageFiles) : undefined;
      const vault = project.workspace.require(Vault);
      const rpc = new Proxy({} as FilesRpc, {
        get:
          (_, method) =>
          async (...args: unknown[]) =>
            page
              ? page.call(spec, method as string, args)
              : f.server.rpc(await vault.fill(spec), method as keyof FilesRpc, args),
      });
      const files = newFilesRpcClient({ rpc });
      return {
        files,
        spec,
        async list() {
          const uris: string[] = [];
          for await (const e of files.list("/", { recursive: true })) {
            if (e.kind === "file" && !e.path.split("/").some((s) => s.startsWith(".")))
              uris.push(`${project.root}${e.path}`);
            if (uris.length >= LIST_LIMIT) break;
          }
          return uris;
        },
        as: (caller: string) => callerFiles(project.workspace, files, project.root, caller),
      };
    },
  }),

  provide(FileContent, {
    level: "resource",
    create: (resource) => {
      const { files } = resource.mount.require(ProjectFiles);
      const path = `/${resource.path}`;
      const bytes = () => resource.memo(`${ID}/bytes`, () => tryReadFile(files, path));
      return {
        files,
        path,
        text: () => resource.memo(`${ID}/text`, () => tryReadText(files, path)),
        bytes,
        async write(content) {
          if (typeof content === "string") await writeText(files, path, content);
          else await files.write(path, [content]);
          resource.changed();
        },
        async remove() {
          const removed = await files.remove(path);
          resource.changed();
          return removed;
        },
        exists: () => files.exists(path),
      };
    },
  }),

  // What the runtime serves to clients by URI (its content route) is this resource's FileContent.
  provide(Content, {
    level: "resource",
    create: (resource) => resource.get(FileContent),
  }),
];
