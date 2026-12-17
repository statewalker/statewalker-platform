// The files fragment's commands: what the page, other fragments and agents run on resources by
// URI. Each goes through `FileContent` / `ProjectFiles` (so writes mark the resource changed and
// open views follow); none knows a backend.

import type { Workspace } from "@statewalker/core.kernel";
import { Access, command, fromBase64, toBase64 } from "@statewalker/core.kernel";
import { L10n } from "@statewalker/system.l10n/api";
import {
  type Entry,
  ID as FILES,
  FileContent,
  ListFiles,
  MimeType,
  ProjectFiles,
  ReadFile,
  SaveFile,
  StatFile,
  WriteFile,
} from "./api.js";

/** The project and path a resource URI names ("" for a project's root). */
const locate = (workspace: Workspace, uri: string) => {
  const resource = workspace.resource(uri);
  return {
    resource,
    files: resource.project.require(ProjectFiles).files,
    path: `/${resource.path}`,
  };
};

export const commands = () => [
  command(
    SaveFile,
    async ({ workspace, caller }, { uri, text }) => {
      workspace.require(Access).assert(uri, "write", { caller });
      await workspace.resource(uri).require(FileContent).write(text);
      return (await workspace.require(L10n).translator(FILES))("editor.saved", "Saved {uri}", {
        uri,
      });
    },
    "Save",
  ),

  command(
    ReadFile,
    async ({ workspace }, { uri, encoding = "text" }) => {
      const { resource, files, path } = locate(workspace, uri);
      const stats = await files.stats(path);
      if (stats?.kind !== "file") throw new Error(`No file ${uri}`);
      const content = resource.require(FileContent);
      return {
        ...(encoding === "base64"
          ? { base64: toBase64((await content.bytes()) ?? new Uint8Array()) }
          : { text: (await content.text()) ?? "" }),
        mimeType: resource.mime,
        size: stats.size,
        ...(stats.lastModified ? { mtime: stats.lastModified } : {}),
      };
    },
    "Read a file",
  ),

  command(
    WriteFile,
    async ({ workspace, caller }, { uri, text, base64 }) => {
      if (text === undefined && base64 === undefined) throw new Error("write: text or base64");
      workspace.require(Access).assert(uri, "write", { caller });
      const bytes = base64 !== undefined ? fromBase64(base64) : new TextEncoder().encode(text);
      await workspace.resource(uri).require(FileContent).write(bytes);
      return { uri, size: bytes.length };
    },
    "Write a file",
  ),

  command(
    StatFile,
    async ({ workspace }, { uri }) => {
      const { resource, files, path } = locate(workspace, uri);
      const stats = await files.stats(path);
      if (!stats) return { uri, exists: false as const };
      return {
        uri,
        exists: true as const,
        name: resource.path.split("/").pop() || resource.project.name,
        kind: stats.kind,
        ...(stats.kind === "file"
          ? { size: stats.size, mimeType: resource.mime, mtime: stats.lastModified }
          : {}),
      };
    },
    "What is at a URI",
  ),

  command(
    ListFiles,
    async ({ workspace }, { uri }) => {
      if (!uri)
        return {
          entries: workspace
            .projects()
            .map((p): Entry => ({ uri: p.root, name: p.title, kind: "directory" })),
        };
      const { resource, files, path } = locate(workspace, uri);
      const base = uri.replace(/\/$/, "");
      const entries: Entry[] = [];
      for await (const e of files.list(path)) {
        const child = resource.project.resource(e.path.slice(1));
        entries.push({
          uri: `${base}/${e.name}`,
          name: e.name,
          kind: e.kind,
          ...(e.kind === "file"
            ? { size: e.size, mtime: e.lastModified, mimeType: child.mime }
            : {}),
        });
      }
      return { entries };
    },
    "List a folder",
  ),

  command(
    MimeType,
    async ({ workspace }, { uri }) => ({ mimeType: workspace.resource(uri).mime }),
    "MIME type",
  ),
];
