// The files fragment's adapters: every project gets its storage as a FilesApi (a webrun-files-rpc
// client whose calls go to this fragment's instance, or for a storage a page holds, to that
// page), every resource its content through it.
// A storage spec may name secrets as `vault:<key>` (an S3 key): the user's vault fills them in for
// each call, so the stored spec never holds one.

import { tryReadFile, tryReadText, writeText } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import { provide } from "../../src/model/fragment.ts";
import { PageFiles, Vault } from "../../src/model/runtime-api.ts";
import type { Project } from "../../src/model/workspace.ts";
import { isPageBackend } from "../../src/storage/page-files.ts";
import { FileContent, type FilesSpec, ProjectFiles } from "./api.ts";
import type { Link } from "./server.ts";

const LIST_LIMIT = 500; // a project mounted on a big folder lists its first 500 files

/** The storage a project declares; a project with none keeps its files in this instance. */
const storageOf = (project: Project): FilesSpec =>
  (project.options.files as FilesSpec | undefined) ?? { backend: "sqlite", root: project.name };

const base64 = (bytes: Uint8Array) =>
  btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));

export const adapters = (f: Link) => [
  provide(ProjectFiles, {
    level: "project",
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
      };
    },
  }),

  provide(FileContent, {
    level: "resource",
    create: (resource) => {
      const { files } = resource.project.require(ProjectFiles);
      const path = `/${resource.path}`;
      const bytes = () => resource.memo("files/bytes", () => tryReadFile(files, path));
      return {
        files,
        path,
        text: () => resource.memo("files/text", () => tryReadText(files, path)),
        bytes,
        base64: async () => {
          const b = await bytes();
          return b && base64(b);
        },
        async write(content) {
          if (typeof content === "string") await writeText(files, path, content);
          else await files.write(path, [content]);
          resource.changed();
        },
        async writeBase64(content) {
          await this.write(Uint8Array.from(atob(content), (c) => c.charCodeAt(0)));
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
];
