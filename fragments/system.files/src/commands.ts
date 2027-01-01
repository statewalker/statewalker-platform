// The files fragment's commands: what the page, other fragments and agents run on resources by
// URI. Each goes through `FileContent` / `ProjectFiles` (so writes mark the resource changed and
// open views follow); none knows a backend.

import {
  Access,
  type ArgsOf,
  type CommandScope,
  childUri,
  command,
  fail,
  fromBase64,
  nameOf,
  provide,
  toBase64,
} from "@statewalker/core.sdk";
import { CallPreview } from "@statewalker/system.workbench/api";
import { type FilesApi, tryReadFile } from "@statewalker/webrun-files";
import {
  EditFile,
  type Entry,
  FileContent,
  FindFiles,
  ListFiles,
  MAX_ANSWER,
  MAX_SECTIONS,
  MarkdownAdapter,
  MimeType,
  ReadDocument,
  ReadFile,
  SaveFile,
  StatFile,
  WriteFile,
} from "./api.js";
import { unreadableReason } from "./content/document.js";
import { asCall, changedLines, changeLines, inTurn, same } from "./documents.js";
import { Refusal, refusing, resourceAt } from "./failures.js";
import { locate as located } from "./ops.js";
import { copyOf } from "./storages.js";

/** A text file as `edits` would leave it, for whoever may write it, and what changes in it. */
async function replaced(
  by: Pick<CommandScope, "workspace" | "caller">,
  uri: string,
  edits: ArgsOf<typeof EditFile>["edits"],
) {
  // the runtime's own work, which has no caller, may
  if (by.caller) by.workspace.require(Access).assert(uri, "write", { caller: by.caller });
  const { resource, files, path } = located(by, uri);
  if ((await files.stats(path))?.kind !== "file") throw new Refusal("not-a-file", { uri }, "{uri}");
  const content = resource.require(FileContent);
  // from the storage itself: what is kept of it may be older
  const read = async () => (await tryReadFile(files, path)) ?? new Uint8Array();
  const before = await read();
  let text: string;
  try {
    // with its byte order mark, if it has one: what is not replaced stays as it is
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(before);
  } catch {
    throw new Refusal("not-text", { uri }, "{uri}");
  }
  const places = edits.map(({ old, new: next, all }, i) => {
    const parts = text.split(old);
    const count = parts.length - 1;
    const edit = i + 1;
    if (!count) throw new Refusal("not-there", { uri, edit }, "{uri}");
    if (count > 1 && !all) throw new Refusal("several-there", { uri, edit, count }, "{uri}");
    const line = String(parts[0]).split("\n").length;
    text = parts.join(next);
    const where = `Line ${line}${count > 1 ? `, and wherever else it is (${count} places)` : ""}`;
    return { edit, where, before: old, after: next, count };
  });
  return { content, before, read, text, places };
}

/** Bytes as text, undefined when they are none. */
function plainText(bytes: Uint8Array): string | undefined {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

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
      return ctx.t("editor.saved", "Saved {name}", { name: nameOf(uri) });
    }),
  ),

  command(
    ReadFile,
    refusing(ReadFile, async (ctx, { uri, encoding = "text" }) => {
      const { resource, files, path } = located(ctx, uri);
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

  // what an approval shows of it: the lines that go and those that come, never the whole text
  provide(CallPreview, {
    level: "workspace",
    create: (workspace) => ({
      command: WriteFile.id,
      changes: (args, { caller }) =>
        asCall(WriteFile, async () => {
          const { uri, text, base64 } = args as ArgsOf<typeof WriteFile>;
          const by = { workspace, caller };
          if (text === undefined && base64 === undefined)
            throw new Refusal("no-content", { uri }, "");
          if (caller) workspace.require(Access).assert(uri, "write", { caller });
          const { files, path } = located(by, uri);
          const before =
            (await files.stats(path))?.kind === "file" ? await tryReadFile(files, path) : undefined;
          const what = before ? "Replaces the file" : "Makes a new file";
          const was = plainText(before ?? new Uint8Array());
          if (text === undefined || was === undefined)
            return `${uri}\n\n${what} (what it holds is no text)`;
          const places = before
            ? changedLines(was, text)
            : [{ edit: 1, where: "Its text", after: text }];
          if (before && !places.length) return `${uri}\n\nThe file stays as it is`;
          return changeLines(`${uri}\n\n${what}`, places);
        }),
    }),
  }),

  command(
    EditFile,
    refusing(EditFile, (ctx, { uri, edits }) =>
      inTurn(ctx, uri, async () => {
        const { content, before, read, text, places } = await replaced(ctx, uri, edits);
        if (!same(before, await read())) return fail(EditFile, "changed-meanwhile", { uri });
        const bytes = new TextEncoder().encode(text);
        await content.write(bytes);
        return { uri, size: bytes.length, replaced: places.reduce((n, p) => n + p.count, 0) };
      }),
    ),
  ),
  // what an approval shows of its call: the lines before and after
  provide(CallPreview, {
    level: "workspace",
    create: (workspace) => ({
      command: EditFile.id,
      changes: (args, { caller }) =>
        asCall(EditFile, async () => {
          const { uri, edits } = args as ArgsOf<typeof EditFile>;
          return changeLines(uri, (await replaced({ workspace, caller }, uri, edits)).places);
        }),
    }),
  }),

  command(
    StatFile,
    refusing(StatFile, async (ctx, { uri }) => {
      const { resource, files, path } = located(ctx, uri);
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
    refusing(ListFiles, async (ctx, { uri }) => {
      if (!uri)
        return {
          entries: ctx.workspace
            .mounts()
            .map((p): Entry => ({ uri: p.root, name: p.title, kind: "directory" })),
        };
      // as the caller: what is hidden from them is not listed
      const { uri: base, resource, files, path } = located(ctx, uri);
      const entries: Entry[] = [];
      for await (const e of files.list(path)) {
        const child = resource.mount.resource(e.path.slice(1));
        entries.push({
          uri: childUri(base, e.name),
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
      ctx.workspace.storages().map(async ({ root, title }) => {
        const copy = await copyOf(ctx, root);
        try {
          // as the caller: what is hidden from them is not listed
          const found = await filePaths(located(ctx, root).files);
          return { uri: root, name: title, ...found, ...copy };
        } catch (e) {
          // a storage out of reach (another browser's folder) hides no other project's files
          console.warn(`${root}: its files are not listed`, e);
        }
        return { uri: root, name: title, paths: [], truncated: false, ...copy };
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
