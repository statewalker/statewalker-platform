// The files fragment's commands: what the page, other fragments and agents run on resources by
// URI. Each goes through `FileContent` / `ProjectFiles` (so writes mark the resource changed and
// open views follow); none knows a backend.

import type { Workspace } from "@statewalker/core.sdk";
import { Access, command, fail, fromBase64, toBase64 } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type Entry,
  FileContent,
  FindFiles,
  ListFiles,
  MAX_ANSWER,
  MAX_SECTIONS,
  MarkdownAdapter,
  MimeType,
  ProjectFiles,
  ReadDocument,
  ReadFile,
  SaveFile,
  StatFile,
  WriteFile,
} from "./api.js";
import { unreadableReason } from "./content/document.js";
import { refusing, resourceAt } from "./failures.js";
import { locate as located } from "./ops.js";

/** How many files of a project are found at most. */
const FIND_LIMIT = 10_000;
/** How many folders are listed at once. */
const FIND_AT_ONCE = 16;

/** The files under `/`, folder by folder from the outside in, so that a large folder deep down
 * hides no file above it. Dot files and folders are left out, and installed packages. */
async function filePaths(
  files: Pick<FilesApi, "list">,
): Promise<{ paths: string[]; truncated: boolean }> {
  const paths: string[] = [];
  let folders = ["/"];
  while (folders.length) {
    const inner: string[] = [];
    for (let i = 0; i < folders.length; i += FIND_AT_ONCE) {
      const lists = await Promise.all(
        folders.slice(i, i + FIND_AT_ONCE).map(async (folder) => {
          const entries: { path: string; kind: string }[] = [];
          for await (const e of files.list(folder))
            if (!e.name.startsWith(".") && e.name !== "node_modules") entries.push(e);
          return entries;
        }),
      );
      for (const { path, kind } of lists.flat()) {
        if (kind === "directory") inner.push(path);
        else if (paths.length < FIND_LIMIT) paths.push(path.slice(1));
        else return { paths, truncated: true };
      }
    }
    folders = inner;
  }
  return { paths, truncated: false };
}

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
    ReadDocument,
    refusing(ReadDocument, async (ctx, { uri, section }) => {
      // the files as the caller may reach them
      const { resource, files, path } = located(ctx, uri);
      if ((await files.stats(path))?.kind !== "file") fail(ReadDocument, "not-a-file", { uri });
      try {
        const document = await resource.require(MarkdownAdapter).document();
        if (!document) return fail(ReadDocument, "not-a-file", { uri });
        const { sections } = document;
        if (section !== undefined && !sections.some(({ key }) => key === section))
          return fail(ReadDocument, "no-section", { uri, section });
        const markdown = document.markdown(section);
        return {
          markdown: markdown.slice(0, MAX_ANSWER),
          truncated: markdown.length > MAX_ANSWER,
          sections: sections.slice(0, MAX_SECTIONS),
          sectionCount: sections.length,
        };
      } catch (e) {
        const reason = unreadableReason(e);
        if (!reason) throw e;
        return fail(ReadDocument, "unreadable", { uri, reason });
      }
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
        try {
          // as the caller: what is hidden from them is not listed
          const found = await filePaths(located(ctx, root).files);
          return { uri: root, name: title, ...found };
        } catch (e) {
          // a storage out of reach (another browser's folder) hides no other project's files
          console.warn(`${root}: its files are not listed`, e);
        }
        return { uri: root, name: title, paths: [], truncated: false };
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
