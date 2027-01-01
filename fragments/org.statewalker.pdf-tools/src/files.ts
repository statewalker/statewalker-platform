// The files of one call, in the runtime half: the PDFs lent to the server part as one, each after
// the other, and what comes back of it, written as each file is whole.

import {
  Access,
  CommandFailure,
  type Ctx,
  childUri,
  nameOf,
  parentUri,
  shownPath,
} from "@statewalker/core.sdk";
import { answerRange, lending } from "@statewalker/fragment.ocr/ranges";
import { FileContent, StatFile } from "@statewalker/system.files/api";
import type { Piece, Refusal, Task } from "./job.js";
import { LIMITS, type Limits } from "./limits.js";
import { NOT_WRITTEN, PdfWork, TAKE } from "./tokens.js";

/** Why a call makes nothing: a declared error of its command. */
export class Refusing extends Error {
  constructor(
    readonly code: string,
    readonly data: Record<string, unknown> = {},
  ) {
    super(code);
  }
}

export interface Pdf {
  uri: string;
  size: number;
  /** Its name without its extension, and with it. */
  stem: string;
  name: string;
  /** Its stem, short enough for the names of others made after it. */
  short: string;
  content: FileContent;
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

/** The PDFs, or pictures, at `uris`, which the caller may read. */
export async function pdfsAt(ctx: Ctx, uris: readonly string[]): Promise<Pdf[]> {
  const found: Pdf[] = [];
  for (const uri of uris) {
    const at = await ctx.command(StatFile)({ uri });
    if (!at.exists || at.kind !== "file") throw new Refusing("not-found", { uri: shownPath(uri) });
    ctx.get(Access).assert(uri, "read", ctx);
    const content = ctx.workspace.resource(uri).require(FileContent);
    const stats = await content.files.stats(content.path);
    const size = stats?.kind === "file" ? stats.size : 0;
    const name = nameOf(uri);
    const stem = name.replace(/\.(pdf|png|jpe?g)$/i, "");
    found.push({ uri, size, name, stem, short: cut(stem, 160), content });
  }
  return found;
}

/** The folder a result goes to: the one given, or that of `pdf`. The caller may write there. */
export async function folderFor(ctx: Ctx, pdf: Pdf, given?: string): Promise<string> {
  const folder = (given ?? parentUri(pdf.uri)).replace(/\/+$/, "");
  if (given && ctx.workspace.storages().every(({ root }) => root.replace(/\/+$/, "") !== folder)) {
    const at = await ctx.command(StatFile)({ uri: folder });
    if (!at.exists || at.kind !== "directory")
      throw new Refusing("not-a-folder", { uri: shownPath(folder) });
  }
  ctx.get(Access).assert(childUri(folder, "a.pdf"), "write", ctx);
  return folder;
}

/** Names taken by calls that are still at work, in each workspace. */
const taken = new WeakMap<object, Set<string>>();

/** Runs `make`, which writes there at once, with an address in `folder` that nothing has, and no
 * other call takes meanwhile. */
export async function withFreeName<T>(
  ctx: Ctx,
  folder: string,
  stem: string,
  extension: string,
  make: (uri: string) => Promise<T>,
): Promise<T> {
  const names = taken.get(ctx.workspace) ?? new Set();
  taken.set(ctx.workspace, names);
  // a name is no path, and a storage has its own limit
  const plain = cut(stem.replace(/[/\\\s]+/g, " ").trim(), 220) || "PDF";
  for (let i = 1; ; i++) {
    const uri = childUri(folder, `${plain}${i > 1 ? ` ${i}` : ""}${extension}`);
    if (names.has(uri)) continue;
    names.add(uri);
    try {
      const { files, path } = ctx.workspace.resource(uri).require(FileContent);
      if (await files.stats(path)) continue;
      ctx.get(Access).assert(uri, "write", ctx);
      return await make(uri);
    } finally {
      names.delete(uri);
    }
  }
}

type Take = (piece: Piece, body: Uint8Array) => Promise<void>;
/** Who takes what is made of the files lent under a token. */
const taking = new Map<string, Take>();

/** The runtime half's answer to what the server part asks. */
export async function answer(op: string, args: unknown[]): Promise<unknown> {
  if (op !== TAKE) return answerRange(op, args);
  const [token, piece, body] = args as [string, Piece, Uint8Array];
  const take = taking.get(token);
  if (!take) throw new Error("No such call");
  await take(piece, body);
  return true;
}

/** Several files as one, each after the other. */
function joined(pdfs: readonly Pdf[]): FileContent {
  const read = async function* (_: string, { start = 0, length = 0 } = {}) {
    let before = 0;
    for (const { content, size } of pdfs) {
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
export async function run(
  ctx: Ctx,
  pdfs: readonly Pdf[],
  task: Task,
  place?: (piece: Piece, write: (uri: string) => Promise<void>, size: number) => Promise<unknown>,
  limits: Limits = LIMITS,
): Promise<number> {
  const size = pdfs.reduce((sum, pdf) => sum + pdf.size, 0);
  if (size > limits.size || pdfs.length > limits.files) throw tooLarge(limits);
  const work = ctx.workspace.requireFor(PdfWork, undefined);
  const made: FileContent[] = [];
  let parts: Uint8Array[] = [];
  const take: Take = async (piece, body) => {
    parts.push(body);
    if (!piece.last || !place) return;
    const whole = new Uint8Array(await new Blob(parts as BlobPart[]).arrayBuffer());
    parts = [];
    try {
      await place(
        piece,
        async (uri) => {
          const content = ctx.workspace.resource(uri).require(FileContent);
          made.push(content);
          await content.write(whole);
        },
        whole.length,
      );
    } catch (e) {
      throw new Error(`${NOT_WRITTEN}: ${String((e as Error)?.message ?? e)}`);
    }
  };
  try {
    const answer = await lending(joined(pdfs), size, async (file) => {
      taking.set(file.token, take);
      try {
        return await work.run(file, { sizes: pdfs.map((p) => p.size), task, limits });
      } finally {
        taking.delete(file.token);
      }
    });
    if ("refused" in answer) throw refusing(answer.refused, pdfs, limits);
    return answer.count;
  } catch (e) {
    for (const content of made) await content.remove().catch(() => false);
    throw e;
  }
}

const tooLarge = ({ size, pages, parts }: Limits) =>
  new Refusing("too-large", { megabytes: size / 1024 ** 2, pages, files: parts });

/** Those that say which file it was. */
const NAMED = new Set<Refusal["reason"]>([
  "protected",
  "damaged",
  "bad-picture",
  "not-protected",
  "limited",
  "still-there",
  "nothing-found",
  "no-fields",
]);

function refusing({ reason, file, data }: Refusal, pdfs: readonly Pdf[], limits: Limits) {
  if (reason === "too-large") return tooLarge(limits);
  if (NAMED.has(reason))
    return new Refusing(reason, { file: pdfs[file ?? 0]?.name ?? "", ...data });
  return new Refusing(reason, data ?? {});
}

/** What a command answers for a failure it declares: its own, or that of a files command. */
export const known = (e: unknown) =>
  e instanceof Refusing || e instanceof CommandFailure
    ? { code: e.code, data: e.data as Record<string, unknown> | undefined }
    : undefined;
