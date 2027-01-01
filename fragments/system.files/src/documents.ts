// The commands that change and make documents that are no text (PDF, Word, Excel, PowerPoint), each by the `DocumentEditor`
// of the file's type: what it answers is written here, after a version of the file as it was is
// kept, and only when nobody else changed the file meanwhile.

import {
  Access,
  type ArgsOf,
  type CommandScope,
  childUri,
  command,
  fail,
  fromBase64,
  provide,
} from "@statewalker/core.sdk";
import { CallPreview } from "@statewalker/system.workbench/api";
import { tryReadFile } from "@statewalker/webrun-files";
import {
  type ChangedPlace,
  type DocumentEdit,
  DocumentEditor,
  EditDocument,
  type EditFile,
  FileContent,
  NewDocument,
  type Pictures,
  type WriteFile,
} from "./api.js";
import { notEdited, unreadableReason } from "./content/document.js";
import { Refusal, refusing } from "./failures.js";
import { locate } from "./ops.js";

/** Whoever asks, and where. */
type Asking = Pick<CommandScope, "workspace" | "caller">;

/** The most read of one picture, and of all of a document's, in bytes. */
const MAX_PICTURE = 20 * 1024 * 1024;
const MAX_PICTURES = 40 * 1024 * 1024;

/** The pictures a text beside `uri` names, read as whoever asks. */
function picturesFor(by: Asking, uri: string): Pictures {
  const folder = uri.slice(0, uri.lastIndexOf("/"));
  let left = MAX_PICTURES;
  return async (src) => {
    const inPlace = /^data:image\/[\w+.-]+;base64,(.+)$/s.exec(src)?.[1];
    try {
      if (inPlace) {
        const bytes =
          inPlace.length <= Math.min(MAX_PICTURE, left) ? fromBase64(inPlace) : undefined;
        left -= bytes?.length ?? 0;
        return bytes;
      }
      if (/^[a-z][\w+.-]*:/i.test(src) && !src.startsWith("resource://")) return undefined;
      const { files, path } = locate(by, src.startsWith("resource://") ? src : beside(folder, src));
      const stats = await files.stats(path);
      if (stats?.kind !== "file" || stats.size > Math.min(MAX_PICTURE, left)) return undefined;
      left -= stats.size;
      return await tryReadFile(files, path);
    } catch {
      // what may not be read is not told from what is not there
      return undefined;
    }
  };
}

/** The address of `path` as a text in `folder` names it: `../` goes up, inside the project. */
function beside(folder: string, path: string): string {
  const [, root = "", inner = ""] = /^(resource:\/\/[^/]+)\/?(.*)$/.exec(folder) ?? [];
  const steps = path.startsWith("/")
    ? []
    : inner.split("/").filter(Boolean).map(decodeURIComponent);
  for (const step of path.split("/"))
    if (step === "..") steps.pop();
    else if (step && step !== ".") steps.push(safelyDecoded(step));
  return childUri(root, steps.join("/"));
}
const safelyDecoded = (step: string) => {
  try {
    return decodeURIComponent(step);
  } catch {
    return step;
  }
};

/** Runs `make`, its refusals told as the command's own errors. */
async function telling<T>(uri: string, make: () => Promise<T>): Promise<T> {
  try {
    return await make();
  } catch (e) {
    const refused = notEdited(e);
    if (refused) throw new Refusal(refused.code, { uri, ...refused.data }, refused.message);
    const reason = unreadableReason(e);
    if (reason) throw new Refusal("unreadable", { uri, reason }, "{uri}: {reason}");
    throw e;
  }
}

/** The runtime's own work, which has no caller, may. */
const mayWrite = ({ workspace, caller }: Asking, uri: string) => {
  if (caller) workspace.require(Access).assert(uri, "write", { caller });
};

/** A document as `edits` would leave it, for whoever may write it. */
async function edited(by: Asking, uri: string, edits: readonly DocumentEdit[]) {
  const { resource, files, path } = locate(by, uri);
  if ((await files.stats(path))?.kind !== "file") throw new Refusal("not-a-file", { uri }, "{uri}");
  mayWrite(by, uri);
  const editor = resource.get(DocumentEditor);
  const edit = editor?.edit;
  if (!edit) throw new Refusal("not-a-document", { uri }, "{uri}");
  // from the storage itself: what is kept of it may be older
  const read = async () => (await tryReadFile(files, path)) ?? new Uint8Array();
  const before = await read();
  const result = await telling(uri, () => edit(before, edits, picturesFor(by, uri)));
  return { resource, editor, before, read, ...result };
}

/** The resource of a new document, and what makes it. */
async function makeable(by: Asking, uri: string) {
  const { resource, files, path } = locate(by, uri);
  mayWrite(by, uri);
  const make = resource.get(DocumentEditor)?.make;
  if (!make) throw new Refusal("not-a-document", { uri }, "{uri}");
  if (await files.stats(path)) throw new Refusal("exists", { uri }, "{uri}");
  return { resource, make };
}

export const same = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);
const leftOf = (left: string[]) => (left.length ? { left } : {});

/** The changes of one file, however its URI is written, come one after another. */
const running = new WeakMap<object, Map<string, Promise<unknown>>>();
export async function inTurn<T>(by: Asking, given: string, run: () => Promise<T>): Promise<T> {
  const { workspace } = by;
  const { uri } = locate(by, given);
  const files = running.get(workspace) ?? new Map<string, Promise<unknown>>();
  running.set(workspace, files);
  const mine = (files.get(uri) ?? Promise.resolve()).then(run, run);
  const settled = mine
    .catch(() => {})
    .then(() => {
      if (files.get(uri) === settled) files.delete(uri);
    });
  files.set(uri, settled);
  return mine;
}

// ---- what an approval shows ------------------------------------------------------------------

/** The most shown of the changes, in letters, and of what stays around one in a line. */
const MAX_SHOWN = 8000;
const AROUND = 80;

/** Two texts without most of what both begin and end with. */
function around(before: string, after: string): [string, string] {
  let start = 0;
  while (start < before.length && start < after.length && before[start] === after[start]) start++;
  let end = 0;
  while (
    end < Math.min(before.length, after.length) - start &&
    before.at(-1 - end) === after.at(-1 - end)
  )
    end++;
  const cut = (text: string) => {
    const [from, to] = [start - AROUND, text.length - end + AROUND];
    return `${from > 0 ? "…" : ""}${text.slice(Math.max(0, from), to)}${to < text.length ? "…" : ""}`;
  };
  return [cut(before), cut(after)];
}

const signed = (sign: string, text: string) =>
  text
    .split("\n")
    .map((line) => `${sign} ${line}`)
    .join("\n");

/** The changes of a document as lines: where, what goes, what comes. */
export function changeLines(uri: string, places: readonly ChangedPlace[]): string {
  const lines = [uri];
  let size = 0;
  for (const [i, { where, before, after, lost }] of places.entries()) {
    const [was, is] =
      before !== undefined && after !== undefined && !/\n/.test(before + after)
        ? around(before, after)
        : [before, after];
    const place = [
      "",
      where,
      ...(was ? [signed("-", was)] : []),
      ...(is ? [signed("+", is)] : []),
      ...(lost ? [`- [${lost}]`] : []),
    ].join("\n");
    size += place.length;
    if (size > MAX_SHOWN) {
      lines.push(place.slice(0, Math.max(0, MAX_SHOWN - size + place.length)));
      lines.push(
        "",
        `… not all is shown: ${places.length - i} of ${places.length} changes are cut`,
      );
      break;
    }
    lines.push(place);
  }
  return lines.join("\n");
}

/** The most lines compared one by one, on each side. */
const MAX_COMPARED = 1500;

/** What stands in place of `before` in `after`, line by line: each run of lines that differ. */
export function changedLines(before: string, after: string): ChangedPlace[] {
  const [was, is] = [before.split(/\r?\n/), after.split(/\r?\n/)];
  let start = 0;
  while (start < was.length && start < is.length && was[start] === is[start]) start++;
  let end = 0;
  while (end < Math.min(was.length, is.length) - start && was.at(-1 - end) === is.at(-1 - end))
    end++;
  const a = was.slice(start, was.length - end);
  const b = is.slice(start, is.length - end);
  const places: ChangedPlace[] = [];
  const add = (line: number, gone: string[], come: string[]) => {
    if (gone.length + come.length)
      places.push({
        edit: places.length + 1,
        where: `Line ${line}`,
        ...(gone.length ? { before: gone.join("\n") } : {}),
        ...(come.length ? { after: come.join("\n") } : {}),
      });
  };
  if (a.length > MAX_COMPARED || b.length > MAX_COMPARED) {
    add(start + 1, a, b);
    return places;
  }
  // how many lines of the rest of both stay, from each line on
  const width = b.length + 1;
  const stay = new Uint16Array((a.length + 1) * width);
  const at = (i: number, j: number) => stay[i * width + j] ?? 0;
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      stay[i * width + j] =
        a[i] === b[j] ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1));
  let [i, j] = [0, 0];
  while (i < a.length || j < b.length) {
    const [fromA, fromB] = [i, j];
    while ((i < a.length || j < b.length) && !(i < a.length && j < b.length && a[i] === b[j]))
      if (i < a.length && (j >= b.length || at(i + 1, j) >= at(i, j + 1))) i++;
      else j++;
    add(start + fromA + 1, a.slice(fromA, i), b.slice(fromB, j));
    while (i < a.length && j < b.length && a[i] === b[j]) {
      i++;
      j++;
    }
  }
  return places;
}

/** `make`, its refusals the errors of the command it is for. */
export async function asCall<T>(
  token: typeof EditDocument | typeof EditFile | typeof NewDocument | typeof WriteFile,
  make: () => Promise<T>,
): Promise<T> {
  try {
    return await make();
  } catch (e) {
    if (e instanceof Refusal) return fail(token as never, e.code as never, e.data as never);
    throw e;
  }
}

/** What an approval shows of these commands' calls: read here, as whoever asks, since an agent
 * runs no command that it was not given. */
const previews = () => [
  provide(CallPreview, {
    level: "workspace",
    create: (workspace) => ({
      command: EditDocument.id,
      changes: (args, { caller }) =>
        asCall(EditDocument, async () => {
          const { uri, edits } = args as ArgsOf<typeof EditDocument>;
          const { places, left, stale } = await edited({ workspace, caller }, uri, edits);
          return [
            changeLines(uri, places),
            ...left.map((what) => `Left out: ${what}`),
            ...(stale
              ? [
                  `${stale === 1 ? "1 formula depends" : `${stale} formulas depend`} on these cells: worked out again when the file is opened`,
                ]
              : []),
          ].join("\n");
        }),
    }),
  }),
  provide(CallPreview, {
    level: "workspace",
    create: (workspace) => ({
      command: NewDocument.id,
      changes: (args, { caller }) =>
        asCall(NewDocument, async () => {
          const { uri, markdown } = args as ArgsOf<typeof NewDocument>;
          await makeable({ workspace, caller }, uri);
          return changeLines(uri, [{ edit: 1, where: "A new document", after: markdown }]);
        }),
    }),
  }),
];

export const documents = () => [
  ...previews(),
  command(
    EditDocument,
    refusing(EditDocument, (ctx, { uri, edits }) =>
      inTurn(ctx, uri, async () => {
        const { resource, editor, before, read, bytes, places, left, stale } = await edited(
          ctx,
          uri,
          edits,
        );
        let version: "kept" | "none" = "none";
        try {
          version =
            (await editor.keep?.((command, args) => ctx.runtime.run(command, args))) ?? "none";
        } catch (e) {
          const reason = String((e as Error)?.message ?? e);
          return fail(EditDocument, "no-version", { uri, reason });
        }
        if (!same(before, await read())) return fail(EditDocument, "changed-meanwhile", { uri });
        await resource.require(FileContent).write(bytes);
        return {
          uri,
          size: bytes.length,
          changed: places.length,
          version,
          ...leftOf(left),
          ...(stale ? { stale } : {}),
        };
      }),
    ),
  ),

  command(
    NewDocument,
    refusing(NewDocument, (ctx, { uri, markdown, ...look }) =>
      inTurn(ctx, uri, async () => {
        const { resource, make } = await makeable(ctx, uri);
        const { bytes, left } = await telling(uri, () =>
          make(markdown, picturesFor(ctx, uri), look),
        );
        await resource.require(FileContent).write(bytes);
        return { uri, size: bytes.length, ...leftOf(left) };
      }),
    ),
  ),
];
