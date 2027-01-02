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
import type { Work, Worked, Written } from "./job.js";
import { fingerprint, frameOf, planOf, printsOf, short } from "./keep.js";
import { languageName } from "./languages.js";
import type { Taken } from "./marks.js";
import { termsFor, unfollowed } from "./terms.js";
import { Kept } from "./tokens.js";

/** The most letters of a document, and bytes of its file. */
export const LIMITS = { letters: 1_000_000, bytes: 20 * 1024 * 1024 };
/** So many requests are made at once, and in one step. */
const AT_ONCE = 4;
/** What is told of the text before a piece. */
const BEFORE = 200;
/** The corrections of a person that are named, and the files of a job. */
const TOLD = 5;
const SAID = 3;
/** A translation of more pieces is not kept up to date. */
const PIECES_KEPT = 40_000;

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
async function still({ workspace: ws, caller }: StepScope, { uri, hash, to }: Work) {
  if (caller) ws.require(Access).assert(uri, "read", { caller });
  const document = await documentOf(ws, uri, to).catch((e) => {
    if (e instanceof Refusing) return undefined;
    throw e;
  });
  return document?.hash === hash ? document : undefined;
}

/** A translation that was written before, and what of it goes into the new one. */
export async function updateOf(ws: Workspace, document: Taken, uri: string, caller?: string) {
  const made = await ws.requireFor(Kept, undefined).made(uri);
  if (!made) return undefined;
  if (caller) ws.require(Access).assert(uri, "read", { caller });
  try {
    const old = await documentOf(ws, uri, made.to);
    return { hash: old.hash, plan: await planOf(document, old, made) };
  } catch (e) {
    // gone or damaged: the new one is written beside it
    if (e instanceof Refusing) return undefined;
    throw e;
  }
}

const wantedOf = ({ to, from, use }: Work): Wanted => ({ to, use, ...(from ? { from } : {}) });

/** The pieces as they are asked, each with what its translation is kept by: its words, and what was
 * wanted of it. A piece that is there already has none, but its text. */
async function askedOf(scope: StepScope, work: Work, document: Taken) {
  const { workspace: ws, caller } = scope;
  const { to, from, use, into } = work;
  const terms = await termsFor(ws, work.uri, {
    to,
    ...(from ? { from } : {}),
    ...(caller ? { caller } : {}),
    ...(work.terms ? { given: work.terms } : {}),
  });
  const update = into && (await updateOf(ws, document, into.uri, caller));
  const { pieces } = document;
  const asked = pieces.map((piece, n): Asked => {
    const before = pieces[n - 1]?.text.slice(-BEFORE);
    const earlier = update?.plan.earlier.get(n);
    const its = terms?.of(piece.text) ?? [];
    return {
      ...piece,
      ...(before ? { before } : {}),
      ...(its.length ? { terms: its } : {}),
      ...(earlier ? { earlier } : {}),
    };
  });
  const keyOf = ({ text, terms = [] }: Asked, earlier = "") => {
    const more = terms.length || earlier ? [terms, earlier] : [];
    return fingerprint(JSON.stringify([to, from ?? "", use, text, ...more]));
  };
  /** By what each is asked, whatever a person had written there. */
  const wanted = await Promise.all(asked.map(async (its) => short(await keyOf(its))));
  const plan = update?.plan;
  const there = asked.map((_, n) => {
    const before = plan?.before.get(n);
    return plan?.stays.get(n) ?? (before?.asked === wanted[n] ? before?.text : undefined);
  });
  const keys = await Promise.all(
    asked.map((its, n) => (there[n] === undefined ? keyOf(its, its.earlier) : undefined)),
  );
  return { asked, keys, wanted, there, update };
}
const present = (keys: readonly (string | undefined)[]) => [
  ...new Set(keys.filter((key) => key !== undefined)),
];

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
  async translate(scope: StepScope, work: Work, last = false): Promise<Worked> {
    const { workspace: ws } = scope;
    const document = await still(scope, work);
    if (!document) return { done: 0, total: 0, gone: true };
    const { asked, keys } = await askedOf(scope, work, document);
    const store = ws.requireFor(Kept, undefined);
    const known = await store.get(present(keys));
    const seen = new Set<string>();
    const left = keys.flatMap((key, n) => {
      if (key === undefined || seen.has(key)) return [];
      seen.add(key);
      return key in known ? [] : [n];
    });
    const count = (also: number) => ({ done: seen.size - left.length + also, total: seen.size });
    if (!left.length) return count(0);
    const wanted = wantedOf(work);
    const model = ws.requireFor(Model, undefined);
    const ask = async (numbers: readonly number[]) => {
      const answers = await translatePieces(
        model,
        numbers.map((n) => asked[n] as Asked),
        wanted,
        scope.caller,
      );
      await store.put(numbers.map((n, i) => [keys[n] as string, answers[i] ?? null]));
      return numbers.length;
    };
    const some = batches(asked, left, last ? 1 : PIECES);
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

  /** Writes the new file, or the new wording into the old one. */
  async write(scope: StepScope, work: Work): Promise<Written> {
    const { workspace: ws, caller } = scope;
    const { uri, to, folder, stem, into } = work;
    const said = { of: uri, to };
    const document = await still(scope, work);
    if (!document) return { ...said, changed: true };
    const { asked, keys, wanted, there, update } = await askedOf(scope, work, document);
    const store = ws.requireFor(Kept, undefined);
    const known = await store.get(present(keys));
    const plan = update?.plan;
    const texts = keys.map((key, n) => (key ? known[key] : there[n]) ?? undefined);
    const left = texts.filter((text) => text === undefined).length;
    const missed = texts.filter(
      (text, n) => text !== undefined && keys[n] && unfollowed(asked[n]?.terms ?? [], text).length,
    ).length;
    const made = document.write(texts);
    const bytes = typeof made === "string" ? new TextEncoder().encode(made) : made;
    const about = {
      ...(document.tracked ? { tracked: true as const } : {}),
      ...(left ? { left } : {}),
      ...(missed ? { unfollowed: missed } : {}),
      ...(plan?.replaced.length ? { replaced: plan.replaced.slice(0, TOLD) } : {}),
    };
    const save = async (its: string) => {
      await ws.resource(its).require(FileContent).write(bytes);
      return its;
    };
    /** Kept, so that later it is known what a person corrected. */
    const keep = async (its: string): Promise<boolean> => {
      const again = documentPieces(nameOf(uri), bytes, to);
      const theirs = await printsOf(again.pieces);
      const originals = await printsOf(document.pieces);
      // without words that it had, or with others: nobody could tell which piece is which
      if (theirs.length !== originals.length || theirs.length > PIECES_KEPT) return false;
      const { from, use, terms } = work;
      await store.keep({
        ...{ uri: its, source: uri, to, use, frame: await frameOf(again) },
        ...(from ? { from } : {}),
        ...(terms ? { terms } : {}),
        pieces: originals.map((original, n) => [
          original,
          plan?.stays.has(n) ? "" : (theirs[n] as string),
          // one that could not be translated is asked again
          texts[n] === undefined ? "" : (wanted[n] as string),
        ]),
      });
      return true;
    };
    // what a person did is never lost: it is in the new text, or in a version, or the file stays
    const over =
      into &&
      plan &&
      !plan.more &&
      (!plan.replaced.length || (into.kept && into.hash === update.hash));
    if (into && over) {
      if (caller) ws.require(Access).assert(into.uri, "write", { caller });
      const current = (await fingerprint(bytes)) === update.hash;
      if (!current) await save(into.uri);
      await keep(into.uri);
      return { ...said, uri: into.uri, ...about, ...(current ? { current } : {}) };
    }
    const name = nameOf(uri);
    const at = await withFreeName(
      { workspace: ws, ...(caller ? { caller } : {}) },
      folder,
      stem,
      name.slice(name.lastIndexOf(".")),
      save,
    );
    // the original has the new one from now on
    if ((await keep(at)) && into) await store.next(into.uri, at);
    return { ...said, uri: at, ...about, ...(into ? { beside: true } : {}) };
  },

  /** Tells the person what became of it. */
  async tell({ workspace: ws, job }: StepScope, files: Written[]): Promise<null> {
    const l10n = ws.require(L10n);
    const t = await l10n.translator(ID);
    const locale = await l10n.locale();
    const lines = files.map((its) => {
      const name = nameOf(its.of);
      const language = languageName(its.to, locale) ?? its.to;
      if ("refused" in its)
        return t(
          "refused",
          "{name} was not translated: the model gives no answer ({why}). Try again later: what is translated already is kept",
          { name, why: its.refused },
        );
      if ("changed" in its)
        return t("changed", "{name} was not translated: it was changed or removed meanwhile", {
          name,
        });
      const { left, unfollowed: missed, replaced, beside, current } = its;
      if (current) return t("current", "{name} is up to date already", { name: nameOf(its.uri) });
      return [
        t("made", "{name} is translated: {language}", { name, language }),
        left &&
          t(
            "left",
            "Parts that stayed as they were, because the model could not translate them: {count}",
            { count: left },
          ),
        missed &&
          t("unfollowed", "Parts that do not follow the project's terms: {count}", {
            count: missed,
          }),
        beside &&
          t(
            "beside",
            "It is a new file beside the old translation, which was changed in more than its words",
          ),
        replaced &&
          t(
            "replaced",
            "Corrected by hand before and translated anew, because the original changed there: {places}",
            { places: replaced.map((place) => `“${place}”`).join(", ") },
          ),
        its.tracked &&
          t(
            "tracked",
            "It has tracked changes: what was deleted stays in the old language until the changes are accepted",
          ),
      ]
        .filter(Boolean)
        .join(". ");
    });
    const made = files.flatMap((its) => ("uri" in its ? [its] : []));
    const whole = made.filter((its) => !its.left && !its.unfollowed && !its.replaced);
    // of many, those that a person has to look at
    const some =
      files.length > SAID
        ? [
            t("several", "Files translated: {count}", { count: made.length }),
            ...lines.filter((_, i) => !whole.includes(files[i] as never)).slice(0, SAID),
          ]
        : lines;
    ws.require(Workbench).notify(
      whole.length === files.length ? "success" : "warning",
      some.join(". "),
      {
        ...(job.starter ? { user: job.starter } : {}),
        actions: [
          {
            label: t("open", "Open"),
            command: OpenResource.id,
            args: { uri: made[0]?.uri ?? files[0]?.of ?? "" },
          },
        ],
      },
    );
    return null;
  },
};

/** Whether the model answers at all. */
const answers = (model: Parameters<typeof translatePieces>[0], wanted: Wanted, caller?: string) =>
  translatePieces(model, [{ text: "Good morning" }], wanted, caller).then(
    () => true,
    () => false,
  );

/** Whether this application has what translates: jobs, and a place for a model. */
export const canTranslate = (ws: Workspace) =>
  ws.registry.has(Jobs.id) && ws.registry.has(Model.id);
/** Whether its model is set up too. */
export const translates = async (ws: Workspace) =>
  canTranslate(ws) && (await ws.requireFor(Model, undefined).ready());
