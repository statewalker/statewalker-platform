// Files worked on by a Worker of their own, for a fragment whose commands make new files of others:
// the runtime half. The files are lent to the server part as one, each after the other, and what comes
// back is written as each file is whole. A library entry (`@statewalker/fragment.pdf-tools/tools`).

import {
  Access,
  CommandFailure,
  type Ctx,
  childUri,
  nameOf,
  parentUri,
  shownPath,
} from "@statewalker/core.sdk";
import { answerRange, type LentFile, lending } from "@statewalker/fragment.ocr/ranges";
import { FileContent, StatFile } from "@statewalker/system.files/api";

/** What a server part asks of its runtime half: to take a piece of a file made. */
export const TAKE = "take";
/** What the runtime half says when it could not write one. */
export const NOT_WRITTEN = "A file that was made could not be written";

/** What comes with the bytes of a file made, piece by piece: the last one says so. */
export interface PieceOf {
  last: boolean;
}
/** Why the Worker made nothing. */
export interface RefusalOf<Reason extends string = string> {
  reason: Reason;
  /** Which of the files it was. */
  file?: number;
  data?: Record<string, string | number>;
}
/** What a Worker is asked. */
export interface JobOf<Task, Limits> {
  sizes: number[];
  task: Task;
  limits: Limits;
}
/** The most of one call: files and their bytes together; milliseconds, more of them for each MB, up to
 * `longest`. */
export interface LimitsOf {
  files: number;
  size: number;
  time: number;
  perMB: number;
  longest: number;
}
/** The gateway to the fragment's own server part. */
export interface WorkApi<Task, Limits, Reason extends string> {
  /** Does a task with the files lent; what it makes comes back piece by piece, under the token they
   * are lent by. */
  run(
    file: LentFile,
    job: JobOf<Task, Limits>,
  ): Promise<{ count: number } | { refused: RefusalOf<Reason> }>;
}

/** Why a call makes nothing: a declared error of its command. */
export class Refusing extends Error {
  constructor(
    readonly code: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

/** A file that a call was given. */
export interface Chosen {
  uri: string;
  size: number;
  /** Its name without its extension, and with it. */
  stem: string;
  name: string;
  /** Its stem, short enough for the names of others made after it. */
  short: string;
  content: FileContent;
}

/** Bytes that are in no file of their own, lent as one. */
export function bytesAs(name: string, bytes: Uint8Array): Chosen {
  const read = async function* (_: string, { start = 0, length = bytes.length } = {}) {
    yield bytes.subarray(start, start + length);
  };
  // ranges are all that is asked of it
  const content = { files: { read }, path: "/" } as unknown as FileContent;
  return { uri: name, size: bytes.length, name, stem: name, short: name, content };
}

/** The start of a text, of so many bytes at most: a storage limits a name's. */
function cut(text: string, bytes: number): string {
  let [its, left] = ["", bytes];
  for (const letter of text) {
    left -= new TextEncoder().encode(letter).length;
    if (left < 0) break;
    its += letter;
  }
  return its.trim();
}

/** The files at `uris`, which the caller may read; `extension` is what their stems leave out. */
export async function filesAt(
  ctx: Ctx,
  uris: readonly string[],
  extension: RegExp,
): Promise<Chosen[]> {
  const found: Chosen[] = [];
  for (const uri of uris) {
    const at = await ctx.command(StatFile)({ uri });
    if (!at.exists || at.kind !== "file") throw new Refusing("not-found", { uri: shownPath(uri) });
    ctx.get(Access).assert(uri, "read", ctx);
    const content = ctx.workspace.resource(uri).require(FileContent);
    const stats = await content.files.stats(content.path);
    const size = stats?.kind === "file" ? stats.size : 0;
    const name = nameOf(uri);
    const stem = name.replace(extension, "");
    found.push({ uri, size, name, stem, short: cut(stem, 160), content });
  }
  return found;
}

/** The files of a kind in the folder of `file`, 200 at most; none that the caller may not see. */
export async function filesBeside(
  ctx: Pick<Ctx, "get" | "caller">,
  file: Chosen,
  kind: RegExp,
): Promise<string[]> {
  const access = ctx.get(Access).of(ctx);
  const folder = parentUri(file.uri).replace(/\/+$/, "");
  const { files, path } = file.content;
  const found: string[] = [];
  for await (const { name, kind: its } of files.list(path.replace(/[^/]*$/, "") || "/")) {
    const uri = childUri(folder, name);
    if (its === "file" && kind.test(name) && found.length < 200 && access(uri) !== "hidden")
      found.push(uri);
  }
  return found.sort();
}

/** The folder a result goes to: the one given, or that of `file`. The caller may write there. */
export async function folderFor(ctx: Ctx, file: Chosen, given?: string): Promise<string> {
  const folder = (given ?? parentUri(file.uri)).replace(/\/+$/, "");
  if (given && ctx.workspace.storages().every(({ root }) => root.replace(/\/+$/, "") !== folder)) {
    const at = await ctx.command(StatFile)({ uri: folder });
    if (!at.exists || at.kind !== "directory")
      throw new Refusing("not-a-folder", { uri: shownPath(folder) });
  }
  ctx.get(Access).assert(childUri(folder, "a"), "write", ctx);
  return folder;
}

/** Names taken by calls that are still at work, in each workspace. */
const taken = new WeakMap<object, Set<string>>();

/** Runs `make`, which writes there at once, with an address in `folder` that nothing has, and no
 * other call takes meanwhile. */
export async function withFreeName<T>(
  ctx: Pick<Ctx, "workspace" | "caller">,
  folder: string,
  stem: string,
  extension: string,
  make: (uri: string) => Promise<T>,
): Promise<T> {
  const names = taken.get(ctx.workspace) ?? new Set();
  taken.set(ctx.workspace, names);
  // a name is no path, and a storage has its own limit
  const plain = cut(stem.replace(/[/\\\s]+/g, " ").trim(), 220) || "File";
  for (let i = 1; ; i++) {
    const uri = childUri(folder, `${plain}${i > 1 ? ` ${i}` : ""}${extension}`);
    if (names.has(uri)) continue;
    names.add(uri);
    try {
      const { files, path } = ctx.workspace.resource(uri).require(FileContent);
      if (await files.stats(path)) continue;
      ctx.workspace.require(Access).assert(uri, "write", ctx);
      return await make(uri);
    } finally {
      names.delete(uri);
    }
  }
}

type Take = (piece: PieceOf, body: Uint8Array) => Promise<void>;
/** Who takes what is made of the files lent under a token. */
const taking = new Map<string, Take>();

/** The runtime half's answer to what the server part asks. */
export async function answer(op: string, args: unknown[]): Promise<unknown> {
  if (op !== TAKE) return answerRange(op, args);
  const [token, piece, body] = args as [string, PieceOf, Uint8Array];
  const take = taking.get(token);
  if (!take) throw new Error("No such call");
  await take(piece, body);
  return true;
}

/** Several files as one, each after the other. */
function joined(files: readonly Chosen[]): FileContent {
  const read = async function* (_: string, { start = 0, length = 0 } = {}) {
    let before = 0;
    for (const { content, size } of files) {
      const from = Math.max(0, start - before);
      const to = Math.min(size, start + length - before);
      before += size;
      if (from < to) yield* content.files.read(content.path, { start: from, length: to - from });
    }
  };
  // ranges are all that is asked of it
  return { files: { read }, path: "/" } as unknown as FileContent;
}

/** Does `task` with the files; for each file made `place` finds the address at which it is written.
 * When it fails, what was written of it is taken away again. Answers the pages of the first. */
export async function runWith<
  Task,
  Limits extends LimitsOf,
  Piece extends PieceOf,
  Reason extends string,
>(
  ctx: Pick<Ctx, "workspace">,
  work: WorkApi<Task, Limits, Reason>,
  files: readonly Chosen[],
  task: Task,
  limits: Limits,
  refusing: (refusal: RefusalOf<Reason | "too-large">) => Error,
  place?: (
    piece: Piece,
    write: (uri: string) => Promise<void>,
    size: number,
    whole: Uint8Array,
  ) => Promise<unknown>,
): Promise<number> {
  const size = files.reduce((sum, file) => sum + file.size, 0);
  if (size > limits.size || files.length > limits.files) throw refusing({ reason: "too-large" });
  const made: FileContent[] = [];
  let parts: Uint8Array[] = [];
  const take: Take = async (piece, body) => {
    parts.push(body);
    if (!piece.last || !place) return;
    const whole = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
    parts = [];
    try {
      await place(
        piece as Piece,
        async (uri) => {
          const content = ctx.workspace.resource(uri).require(FileContent);
          made.push(content);
          await content.write(whole);
        },
        whole.length,
        whole,
      );
    } catch (e) {
      throw new Error(`${NOT_WRITTEN}: ${String((e as Error)?.message ?? e)}`);
    }
  };
  try {
    const answer = await lending(joined(files), size, async (file) => {
      taking.set(file.token, take);
      try {
        return await work.run(file, { sizes: files.map((p) => p.size), task, limits });
      } finally {
        taking.delete(file.token);
      }
    });
    if ("refused" in answer) throw refusing(answer.refused);
    return answer.count;
  } catch (e) {
    for (const content of made) await content.remove().catch(() => false);
    throw e;
  }
}

/** What a command answers for a failure it declares: its own, or that of a files command. */
export const known = (e: unknown) =>
  e instanceof Refusing || e instanceof CommandFailure
    ? { code: e.code, data: e.data as Record<string, unknown> | undefined }
    : undefined;

/** A folder made for files that were not made. */
export async function removeEmpty(ctx: Ctx, uri: string) {
  const { files, path } = ctx.workspace.resource(uri).require(FileContent);
  try {
    for await (const _ of files.list(path)) return;
    await files.remove(path);
  } catch {
    // there was none
  }
}
