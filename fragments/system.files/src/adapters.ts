// The files fragment's adapters: every project gets its storage as a FilesApi (a webrun-files-rpc
// client whose calls go to this fragment's instance, or for a storage a page holds, to that
// page), every resource its content through it.
// A storage spec may name secrets as `vault:<key>` (an S3 key): the user's vault fills them in for
// each call, so the stored spec never holds one.

import type { Mount } from "@statewalker/core.sdk";
import {
  adapter,
  adapterToken,
  Content,
  childUri,
  isPageBackend,
  PageFiles,
  provide,
  REOPEN_STORAGE,
  Vault,
} from "@statewalker/core.sdk";
import { LIST_PAGE, quickReads } from "@statewalker/core.sdk/files";
import { type FileInfo, type FilesApi, readFile, writeText } from "@statewalker/webrun-files";
import { type FilesRpc, newFilesRpcClient } from "@statewalker/webrun-files-rpc";
import {
  FileContent,
  type FilesSpec,
  ID,
  MarkdownAdapter,
  ProjectFiles,
  type StorageType,
  StorageTypes,
} from "./api.js";
import { decodeText, neverText, readBytes, Unreadable } from "./content/document.js";
import { textDocument } from "./content/text.js";
import { Refusal } from "./failures.js";
import { isPicked, type KeptElsewhere, keptGitOf, WithKeptGit } from "./kept-git.js";
import { callerFiles } from "./ops.js";
import type { server } from "./server.js";
import { inTrash, withoutTrash } from "./trash-paths.js";

const LIST_LIMIT = 500; // a project mounted on a big folder lists its first 500 files

/** The storage a project declares; a project with none keeps its files in this instance. */
export const storageOf = (project: Mount): FilesSpec =>
  (project.options.files as FilesSpec | undefined) ?? { backend: "sqlite", root: project.name };

/** The fragment's own gateway to its server part (its instance), the storages it serves: the
 * runtime's own work (an envelope naming no principal), whoever's call reaches a storage, as the
 * runtime half has always called it; the callers' path rules hold here, in `ProjectFiles.as`
 * and the guarded FilesApi of a command (ops.ts). The server part's methods are checked against
 * it (`ServerOf<StorageApi>`, server.ts). */
export interface StorageApi {
  /** One webrun-files-rpc call on the storage `spec`. */
  rpc(spec: FilesSpec, method: keyof FilesRpc, args: unknown[]): Promise<unknown>;
  /** Keeps `spec` watched for outside changes: how, and the paths changed since the last poll. */
  poll(spec: FilesSpec): Promise<{ watching: "watcher" | "scan"; paths: string[] }>;
  /** Stops watching `spec`. */
  unwatch(spec: FilesSpec): Promise<void>;
  /** Opens `spec` anew: what was kept of it, and its watch, are dropped. */
  reopen(spec: FilesSpec): Promise<void>;
  /** The git histories kept for the picked folders other than `handle`, the last used first;
   * `title`: how that one is mounted. */
  histories(handle: string, title?: string): Promise<KeptElsewhere[]>;
  /** Copies the `.git` at `path` kept for the folder `from` to those kept for `to`; false when that
   * has one there. */
  adopt(from: string, to: string, path: string): Promise<boolean>;
  /** The trash has something to erase at `at` (ms): the alarm comes then, or when it was to, if that
   * is sooner. */
  wakeForTrash(at: number): Promise<void>;
}
export const Storage = adapterToken<StorageApi>(`${ID}/storage`);

/** What serves a mount's files in this runtime, when its kind of storage does (`StorageType.open`);
 * undefined for one of a host's backend or of a page. */
export function servedHere(mount: Mount): (() => FilesApi) | undefined {
  const type = kindsOf(mount).find((kind) => kind.open);
  return type && (() => type.open?.(mount.name) as FilesApi);
}

/** The kinds of storage that a mount may be of. */
function kindsOf(mount: Mount): StorageType[] {
  const { workspace } = mount;
  const { backend } = storageOf(mount);
  return workspace.registry.match(workspace, StorageTypes.id).flatMap((p) => {
    const type = p.create(workspace) as StorageType | undefined;
    return type?.backend === backend ? [type] : [];
  });
}

/** Connects a mount's storage again: the instance that holds it opens it anew, or the page that
 * keeps it does. Fails with the storage's reason. */
export async function reopenStorage(mount: Mount): Promise<void> {
  const { workspace } = mount;
  const spec = storageOf(mount);
  if (servedHere(mount)) return; // nothing of it is kept apart from the mount
  if (isPageBackend(spec.backend))
    await workspace.require(PageFiles).call(spec, REOPEN_STORAGE, []);
  else {
    const filled = await workspace.require(Vault).fill(spec);
    await workspace.requireFor(Storage, undefined).reopen(filled);
  }
}

/** Whether the page that keeps a storage is connected, where `PageFiles` says (unknown:
 * assumed). */
const connected = (page: unknown) => (page as { connected?: boolean }).connected !== false;
/** The app runtime's answer when no page keeps the storage (core.host's page-files.ts),
 * until its `PageFiles` says whether one is connected. */
const NO_PAGE = "This storage is kept by a browser";

export const adapters = () => [
  // acting as the runtime, whoever's call reaches it, so no `forward` (which acts as the caller)
  adapter<StorageApi, typeof server>(Storage, (f) => {
    const { server } = f.asRuntime();
    return {
      rpc: (spec, method, args) => server.rpc(spec, method, args),
      poll: (spec) => server.poll(spec),
      unwatch: (spec) => server.unwatch(spec),
      reopen: (spec) => server.reopen(spec),
      histories: (handle, title) => server.histories(handle, title),
      adopt: (from, to, path) => server.adopt(from, to, path),
      wakeForTrash: (at) => server.wakeForTrash(at),
    };
  }),

  provide(ProjectFiles, {
    level: "mount",
    create: (project) => {
      const spec = storageOf(project);
      // a storage a page holds is called through the page; any other, through this
      // fragment's instance
      const page = isPageBackend(spec.backend) ? project.workspace.require(PageFiles) : undefined;
      const vault = project.workspace.require(Vault);
      const storage = project.workspace.requireFor(Storage, undefined);
      const where = `${spec.backend}: ${spec.root ?? spec.handle}`;
      const rpc = new Proxy({} as FilesRpc, {
        get:
          (_, method) =>
          async (...args: unknown[]) => {
            if (!page) return storage.rpc(await vault.fill(spec), method as keyof FilesRpc, args);
            // no page to call: a failure the caller can act on (`storage-unavailable`)
            const unavailable = () =>
              new Refusal(
                "storage-unavailable",
                { storage: where },
                `${NO_PAGE} ({storage}): open the app there`,
              );
            if (!connected(page)) throw unavailable();
            return page.call(spec, method as string, args).catch((e: unknown) => {
              throw e instanceof Error && e.message.startsWith(NO_PAGE) ? unavailable() : e;
            });
          },
      });
      const clientOf = (rpc: FilesRpc) =>
        newFilesRpcClient({ rpc: quickReads(rpc), pageSize: LIST_PAGE });
      const withGit = () => {
        // the browser lets nobody write in a `.git` of such a folder: this instance keeps it
        const kept = new Proxy({} as FilesRpc, {
          get:
            (_, method) =>
            (...args: unknown[]) =>
              storage.rpc(keptGitOf(spec), method as keyof FilesRpc, args),
        });
        return new WithKeptGit(clientOf(rpc), clientOf(kept));
      };
      const here = servedHere(project)?.();
      const git = !here && isPicked(spec) ? withGit() : undefined;
      const files = withoutTrash(here ?? git ?? clientOf(rpc));
      async function* namesFirst(path: string): AsyncIterable<FileInfo> {
        for (let after: string | undefined; ; ) {
          const asked = { limit: LIST_PAGE, namesFirst: true, ...(after ? { after } : {}) };
          const page = await rpc.list(path, asked);
          yield* page.entries;
          after = page.entries.at(-1)?.path;
          if (!page.more || !after) return;
        }
      }
      return {
        files,
        spec,
        keepsGit: !!git,
        async *entries(path) {
          if (here) return yield* files.list(path);
          const all = inTrash(path);
          const listed = git ? git.listedIn(path, namesFirst(path)) : namesFirst(path);
          for await (const e of listed) if (all || !inTrash(e.path)) yield e;
        },
        readOnly: kindsOf(project).some((kind) => kind.readOnly),
        async list() {
          const uris: string[] = [];
          for await (const e of files.list("/", { recursive: true })) {
            if (e.kind === "file" && !e.path.split("/").some((s) => s.startsWith(".")))
              uris.push(childUri(project.root, e.path.slice(1)));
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
      // asked and read at once: a storage may be far, and a file that is not there reads as nothing
      const read = async () => {
        const [there, data] = await Promise.all([
          files.exists(path),
          readFile(files, path).catch((error: unknown) => ({ error })),
        ]);
        if (!there) return undefined;
        if ("error" in data) throw data.error;
        return data;
      };
      const bytes = () => resource.memo(`${ID}/bytes`, read);
      return {
        files,
        path,
        text: () =>
          resource.memo(`${ID}/text`, async () => {
            const data = await bytes();
            return data && new TextDecoder().decode(data);
          }),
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

  // Any file as text, when no fragment knows its type better.
  provide(MarkdownAdapter, {
    level: "resource",
    priority: -100,
    create: (resource) => ({
      async document() {
        const name = resource.path.split("/").pop() ?? resource.path;
        if (neverText(name)) throw new Unreadable("not-text");
        const bytes = await readBytes(resource.require(FileContent));
        return bytes && textDocument(name, decodeText(bytes));
      },
    }),
  }),

  // What the runtime serves to clients by URI (its content route) is this resource's FileContent.
  provide(Content, {
    level: "resource",
    create(resource) {
      const content = resource.get(FileContent);
      if (!content) return undefined;
      const { files, path, bytes, write } = content;
      return {
        bytes,
        write,
        async range(start, length) {
          const stats = await files.stats(path);
          if (stats?.kind !== "file") return undefined;
          const size = stats.size ?? 0;
          const some = new Uint8Array(Math.max(0, Math.min(length, size - start)));
          let at = 0;
          if (some.length)
            for await (const part of files.read(path, { start, length: some.length })) {
              some.set(part.subarray(0, some.length - at), at);
              at += part.length;
              if (at >= some.length) break;
            }
          return { bytes: at < some.length ? some.slice(0, at) : some, size };
        },
      };
    },
  }),
];
