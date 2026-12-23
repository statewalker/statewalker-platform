// The files fragment's commands: what the page, other fragments and agents run on resources by
// URI. Each goes through `FileContent` / `ProjectFiles` (so writes mark the resource changed and
// open views follow); none knows a backend.

import type { Workspace } from "@statewalker/core.sdk";
import { Access, command, fail, fromBase64, toBase64 } from "@statewalker/core.sdk";
import {
  type Entry,
  FileContent,
  FindFiles,
  ListFiles,
  MimeType,
  ProjectFiles,
  ReadFile,
  SaveFile,
  StatFile,
  WriteFile,
} from "./api.js";
import { refusing, resourceAt } from "./failures.js";
import { locate as located } from "./ops.js";

/** How many files of a project are found at most. */
const FIND_LIMIT = 10_000;

/** The project and path a resource URI names ("" for a project's root). */
const locate = (workspace: Workspace, uri: string) => {
  const resource = resourceAt(workspace, uri);
  return {
    resource,
    files: resource.mount.require(ProjectFiles).files,
    path: `/${resource.path}`,
  };
};

/** A file's size, MIME type and modification time, as an entry has them (none undefined). */
const fileFields = (size: number, mimeType: string, mtime: number | undefined) => ({
  size,
  mimeType,
  ...(mtime !== undefined ? { mtime } : {}),
});

export const commands = () => [
  command(
    SaveFile,
    refusing(SaveFile, async (ctx, { uri, text }) => {
      ctx.get(Access).assert(uri, "write", ctx);
      await resourceAt(ctx.workspace, uri).require(FileContent).write(text);
      return ctx.t("editor.saved", "Saved {uri}", { uri });
    }),
  ),

  command(
    ReadFile,
    refusing(ReadFile, async ({ workspace }, { uri, encoding = "text" }) => {
      const { resource, files, path } = locate(workspace, uri);
      const stats = await files.stats(path);
      if (stats?.kind !== "file") return fail(ReadFile, "not-a-file", { uri });
      const content = resource.require(FileContent);
      return {
        ...(encoding === "base64"
          ? { base64: toBase64((await content.bytes()) ?? new Uint8Array()) }
          : { text: (await content.text()) ?? "" }),
        mimeType: resource.mime,
        size: stats.size,
        ...(stats.lastModified ? { mtime: stats.lastModified } : {}),
      };
    }),
  ),

  command(
    WriteFile,
    refusing(WriteFile, async (ctx, { uri, text, base64 }) => {
      if (text === undefined && base64 === undefined) fail(WriteFile, "no-content", { uri });
      ctx.get(Access).assert(uri, "write", ctx);
      const bytes = base64 !== undefined ? fromBase64(base64) : new TextEncoder().encode(text);
      await resourceAt(ctx.workspace, uri).require(FileContent).write(bytes);
      return { uri, size: bytes.length };
    }),
  ),

  command(
    StatFile,
    refusing(StatFile, async ({ workspace }, { uri }) => {
      const { resource, files, path } = locate(workspace, uri);
      const stats = await files.stats(path);
      if (!stats) return { uri, exists: false as const };
      return {
        uri,
        exists: true as const,
        name: resource.path.split("/").pop() || resource.mount.name,
        kind: stats.kind,
        ...(stats.kind === "file" ? fileFields(stats.size, resource.mime, stats.lastModified) : {}),
      };
    }),
  ),

  command(
    ListFiles,
    refusing(ListFiles, async ({ workspace }, { uri }) => {
      if (!uri)
        return {
          entries: workspace
            .mounts()
            .map((p): Entry => ({ uri: p.root, name: p.title, kind: "directory" })),
        };
      const { resource, files, path } = locate(workspace, uri);
      const base = uri.replace(/\/$/, "");
      const entries: Entry[] = [];
      for await (const e of files.list(path)) {
        const child = resource.mount.resource(e.path.slice(1));
        entries.push({
          uri: `${base}/${e.name}`,
          name: e.name,
          kind: e.kind,
          ...(e.kind === "file" ? fileFields(e.size, child.mime, e.lastModified) : {}),
        });
      }
      return { entries };
    }),
  ),

  command(FindFiles, async (ctx) => ({
    projects: await Promise.all(
      ctx.workspace.mounts().map(async ({ root, title }) => {
        const paths: string[] = [];
        try {
          // as the caller: what is hidden from them is not listed
          for await (const e of located(ctx, root).files.list("/", { recursive: true })) {
            if (e.kind !== "file" || e.path.split("/").some((p) => p.startsWith("."))) continue;
            if (paths.push(e.path.slice(1)) >= FIND_LIMIT) break;
          }
        } catch (e) {
          // a storage out of reach (another browser's folder) hides no other project's files
          console.warn(`${root}: its files are not listed`, e);
        }
        return { uri: root, name: title, paths };
      }),
    ),
  })),

  command(
    MimeType,
    refusing(MimeType, async ({ workspace }, { uri }) => ({
      mimeType: resourceAt(workspace, uri).mime,
    })),
  ),
];
