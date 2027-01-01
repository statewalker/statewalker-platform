// The steps of a job (job.ts): pieces translated and kept, and the new file written.

import { Access, Jobs, nameOf, type StepScope, type Workspace } from "@statewalker/core.sdk";
import { TooLarge } from "@statewalker/fragment.compare/archive";
import { Refusing, withFreeName } from "@statewalker/fragment.pdf-tools/tools";
import { Model } from "@statewalker/system.agents/api";
import { FileContent, OpenResource } from "@statewalker/system.files/api";
import { unreadableReason } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID } from "./api.js";
import { type Answer, type Asked, LETTERS, PIECES, translatePieces, type Wanted } from "./ask.js";
import { documentPieces } from "./documents.js";
import type { Translated, TranslateParams, Worked } from "./job.js";
import { languageName } from "./languages.js";
import type { Taken } from "./marks.js";
import { Kept } from "./tokens.js";

/** The most letters of a document, and bytes of its file. */
export const LIMITS = { letters: 1_000_000, bytes: 20 * 1024 * 1024 };
/** So many requests are made at once, and in one step. */
const AT_ONCE = 4;
/** What is told of the text before a piece. */
const BEFORE = 200;

const hex = (bytes: ArrayBuffer) =>
  [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
const fingerprint = async (bytes: Uint8Array) =>
  hex(await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>));

export interface Document extends Taken {
  hash: string;
}
/** The document at `uri`, taken apart. Refuses what can't be translated. */
export async function documentOf(ws: Workspace, uri: string, to: string): Promise<Document> {
  const file = nameOf(uri);
  const content = ws.resource(uri).require(FileContent);
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") throw new Refusing("not-found", { uri });
  if (stats.size > LIMITS.bytes) throw new Refusing("too-large", { letters: LIMITS.letters });
  const bytes = await content.bytes();
  if (!bytes) throw new Refusing("not-found", { uri });
  let taken: Taken;
  try {
    taken = documentPieces(file, bytes, to);
  } catch (error) {
    if (error instanceof TooLarge || unreadableReason(error) === "too-large")
      throw new Refusing("too-large", { letters: LIMITS.letters });
    throw new Refusing("not-readable", { file });
  }
  if (taken.signed) throw new Refusing("signed", { file });
  const letters = taken.pieces.reduce((sum, { text }) => sum + text.length, 0);
  if (letters > LIMITS.letters) throw new Refusing("too-large", { letters: LIMITS.letters });
  if (!letters) throw new Refusing("no-words", { file });
  return { ...taken, hash: await fingerprint(bytes) };
}

/** The document, which the one who asked may still read; undefined when it is not what it was. */
async function still({ workspace: ws, caller }: StepScope, { uri, hash, to }: TranslateParams) {
  if (caller) ws.require(Access).assert(uri, "read", { caller });
  const document = await documentOf(ws, uri, to).catch((e) => {
    if (e instanceof Refusing) return undefined;
    throw e;
  });
  return document?.hash === hash ? document : undefined;
}

const wantedOf = ({ to, from, use }: TranslateParams): Wanted => ({
  to,
  use,
  ...(from ? { from } : {}),
});
/** What a piece's translation is kept by: its words, and what was wanted. */
const keysOf = (document: Taken, { to, from, use }: TranslateParams) =>
  Promise.all(
    document.pieces.map(({ text }) =>
      fingerprint(new TextEncoder().encode(JSON.stringify([to, from ?? "", use, text]))),
    ),
  );

/** Some of the pieces `left`, for one request. */
function batches(pieces: readonly Asked[], left: readonly number[], most: number): number[][] {
  const made: number[][] = [];
  let now: number[] = [];
  let letters = 0;
  for (const n of left) {
    const long = (pieces[n] as Asked).text.length;
    if (now.length && (now.length >= most || letters + long > LETTERS)) {
      made.push(now);
      now = [];
      letters = 0;
      if (made.length >= AT_ONCE) return made;
    }
    now.push(n);
    letters += long;
  }
  return now.length ? [...made, now] : made;
}

export const steps = {
  /** Translates some of what is left. `last`: the model refused for long; each piece is asked by
   * itself, and one that is refused while others are not stays as it is. */
  async translate(scope: StepScope, params: TranslateParams, last = false): Promise<Worked> {
    const { workspace: ws } = scope;
    const document = await still(scope, params);
    if (!document) return { done: 0, total: 0, gone: true };
    const { pieces } = document;
    const keys = await keysOf(document, params);
    const store = ws.requireFor(Kept, undefined);
    const known = await store.get([...new Set(keys)]);
    const seen = new Set<string>();
    const left = keys.flatMap((key, n) => {
      if (seen.has(key)) return [];
      seen.add(key);
      return key in known ? [] : [n];
    });
    const count = (also: number) => ({ done: seen.size - left.length + also, total: seen.size });
    if (!left.length) return count(0);
    const wanted = wantedOf(params);
    const model = ws.requireFor(Model, undefined);
    const ask = async (numbers: readonly number[]) => {
      const answers = await translatePieces(
        model,
        numbers.map((n) => {
          const before = pieces[n - 1]?.text.slice(-BEFORE);
          return { ...(pieces[n] as Asked), ...(before ? { before } : {}) };
        }),
        wanted,
        scope.caller,
      );
      await store.put(numbers.map((n, i) => [keys[n] as string, answers[i] ?? null]));
      return numbers.length;
    };
    const some = batches(pieces, left, last ? 1 : PIECES);
    const made = await Promise.allSettled(some.map(ask));
    const done = made.reduce((sum, its) => sum + (its.status === "fulfilled" ? its.value : 0), 0);
    const failed = made.flatMap((its, i) =>
      its.status === "rejected" ? [{ i, why: its.reason }] : [],
    );
    const [first] = failed;
    if (!first) return count(done);
    const refused = first.why instanceof Error ? first.why.message : String(first.why);
    // the model works, and refuses these alone
    if (last && (done || (await answers(model, wanted, scope.caller)))) {
      await store.put(
        failed.flatMap(({ i }) =>
          (some[i] ?? []).map((n) => [keys[n] as string, null] as [string, Answer]),
        ),
      );
      return count(done + failed.length);
    }
    return { ...count(done), refused: refused.slice(0, 300) };
  },

  /** Writes the new file. */
  async write(scope: StepScope, params: TranslateParams): Promise<Translated> {
    const { workspace: ws, caller, job } = scope;
    const { uri, to, folder, stem, refused } = params;
    const t = await ws.require(L10n).translator(ID);
    const name = nameOf(uri);
    const tell = (level: "success" | "warning", text: string, open: string) =>
      ws.require(Workbench).notify(level, text, {
        ...(job.starter ? { user: job.starter } : {}),
        actions: [{ label: t("open", "Open"), command: OpenResource.id, args: { uri: open } }],
      });
    if (refused) {
      const said = t(
        "refused",
        "{name} was not translated: the model gives no answer ({why}). Try again later: what is translated already is kept",
        { name, why: refused },
      );
      tell("warning", said, uri);
      return { refused };
    }
    const document = params.gone ? undefined : await still(scope, params);
    if (!document) {
      tell(
        "warning",
        t("changed", "{name} was not translated: it was changed or removed meanwhile", { name }),
        uri,
      );
      return { changed: true };
    }
    const keys = await keysOf(document, params);
    const known = await ws.requireFor(Kept, undefined).get([...new Set(keys)]);
    const texts = keys.map((key) => known[key] ?? undefined);
    const left = texts.filter((text) => text === undefined).length;
    const written = document.write(texts);
    const bytes = typeof written === "string" ? new TextEncoder().encode(written) : written;
    const made = await withFreeName(
      { workspace: ws, ...(caller ? { caller } : {}) },
      folder,
      stem,
      name.slice(name.lastIndexOf(".")),
      async (its) => {
        await ws.resource(its).require(FileContent).write(bytes);
        return its;
      },
    );
    const language = languageName(to, await ws.require(L10n).locale()) ?? to;
    const said = t("made", "{name} is translated: {language}", { name, language });
    const rest = left
      ? `. ${t("left", "Parts that stayed as they were, because the model could not translate them: {count}", { count: left })}`
      : "";
    const old = document.tracked
      ? `. ${t("tracked", "It has tracked changes: what was deleted stays in the old language until the changes are accepted")}`
      : "";
    tell(left ? "warning" : "success", said + rest + old, made);
    return { uri: made, ...(left ? { left } : {}) };
  },
};

/** Whether the model answers at all. */
const answers = (model: Parameters<typeof translatePieces>[0], wanted: Wanted, caller?: string) =>
  translatePieces(model, [{ text: "Good morning" }], wanted, caller).then(
    () => true,
    () => false,
  );

/** Whether this application has what translates: jobs, and a model that is set up. */
export const translates = async (ws: Workspace) =>
  ws.registry.has(Jobs.id) &&
  ws.registry.has(Model.id) &&
  (await ws.requireFor(Model, undefined).ready());
