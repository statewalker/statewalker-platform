// A question answered from the wikis (wiki.core's WikiQuery, its lean path: retrieve, compose,
// verify). The sections a search finds go to the owner's model (system.agents' `Model`, a one-shot
// request through the harness's model gateway, statewalker/statewalker-root#944): the sources as a
// system message, the question as the user's. Where they do not answer it, the model names other words,
// in the files' language, and what those find is added; three searches at most
// (statewalker/statewalker-root#1188, measured in apps/chat/tests/questions). With no model chosen or no
// key set, the answer quotes the sections found that are near the question (./near.ts), or says that
// there are none. Either way only the citations that resolve to a section
// found are kept, and an unresolved one leaves the text.

import { type Ctx, fail, type Workspace } from "@statewalker/core.sdk";
import { Model, type ModelApi, type ModelStepAnswer } from "@statewalker/system.agents/api";
import { type Answer, type AnswersApi, Ask, type Citation, ID } from "./api.js";
import { type Collected, collected, findAmong, findIn, howMany } from "./collected.js";
import { type Found, find, wikisFor } from "./find.js";
import { parseCitations } from "./index-core.js";
import { statsOf } from "./indexer.js";
import { isNear } from "./near.js";
import type { AskStep } from "./steps.js";

/** How many sections a search gives an answer, and how many characters of them all together. */
const SOURCES = 12;
const SOURCES_SIZE = 12_000;
/** How often the wikis are searched for one question, and for how many words each time but the first. */
const SEARCHES = 3;
const WORDS = 3;
const QUOTED = 3;

/** The owner's model, when the application has system.agents and the owner set it up. */
async function provider(ctx: Ctx) {
  if (!ctx.workspace.registry.has(Model.id)) return undefined;
  const model = ctx.get(Model);
  return (await model.ready()) ? model : undefined;
}

export const INSTRUCTIONS =
  "Answer the user's question from these sources only. Cite each source you use exactly as it " +
  "is written before it, like [[/guide.md#setup]].";

/** Told when it may not search again. */
const SAY_SO = "If the sources do not answer the question, say so.";

/** Told after the sources: with a long list between, a small model forgets to cite. */
const CITE =
  "In your answer, write after each statement the citation of the source it comes from, in its double " +
  "square brackets.";

/** Told too while it may search again. */
export const SEARCH_AGAIN =
  'If the sources do not answer the question, or only a part of it, do not answer yet: call "search" ' +
  "with up to three other searches for what is missing. Write them in the words the documents would " +
  "use, in the language of the documents, which may not be that of the question. Never write that you " +
  "will search: call it.";
const SEARCH_TOOL = {
  name: "search",
  description: "Searches the documents again",
  input: {
    type: "object",
    properties: {
      searches: { type: "array", items: { type: "string" }, description: "Some words each" },
    },
    required: ["searches"],
  },
};

type Source = Found;
const sourcesOf = (found: readonly Source[]) =>
  found.map((s) => `${s.cite} (${s.title})\n${s.text}`).join("\n\n") || "(nothing was found)";

/** The searches the model asks for, without those made. */
function searchesOf(calls: ModelStepAnswer["toolCalls"], made: ReadonlySet<string>): string[] {
  let args = calls?.find((c) => c.name === SEARCH_TOOL.name)?.args;
  if (typeof args === "string")
    try {
      args = JSON.parse(args);
    } catch {
      return [];
    }
  const { searches } = (args ?? {}) as { searches?: unknown };
  const asked = (Array.isArray(searches) ? searches : []).map((w) => String(w).trim());
  return [...new Set(asked)].filter((w) => w && !made.has(w)).slice(0, WORDS);
}

/** What several searches found, the best of each first, without the texts found before: a long section
 * found again gives another part of itself, where the new words are. */
async function more(
  words: readonly string[],
  search: Searching,
  before: readonly Source[],
): Promise<Source[]> {
  const limit = Math.ceil(SOURCES / words.length);
  const size = Math.floor(SOURCES_SIZE / words.length);
  const lists = await Promise.all(words.map((w) => search(w, limit, size)));
  const found: Source[] = [];
  for (let i = 0; i < limit; i++)
    for (const s of lists.flatMap((list) => list[i] ?? [])) {
      const known = [...before, ...found].some((k) => k.cite === s.cite && k.text.includes(s.text));
      if (!known) found.push(s);
    }
  return found;
}

/** The citations of `text` that resolve to a section found, in order, once each; the text without
 * the others. */
export function verify(
  text: string,
  found: readonly Found[],
): { text: string; citations: Citation[] } {
  const byCite = new Map(found.map((s) => [s.cite, s]));
  const kept = new Map<string, Citation>();
  for (const c of parseCitations(text)) {
    const cite = `[[/${c.path}${c.key ? `#${c.key}` : ""}]]`;
    const hit = byCite.get(cite);
    if (hit && !kept.has(cite)) {
      const { score: _score, text: _text, by: _by, ...citation } = hit;
      kept.set(cite, citation);
    }
  }
  const cleaned = text
    .replace(/\s*\[\[\/[^\]]*\]\]/g, (m) => (byCite.has(m.trim()) ? m : ""))
    .trim();
  return { text: cleaned, citations: [...kept.values()] };
}

/** Answers `question` from one wiki, from a collection, or from all wikis; `tell` is told each step. */
export async function ask(
  ctx: Ctx,
  question: string,
  { wiki, collection }: { wiki?: string | undefined; collection?: string | undefined } = {},
  tell: (step: AskStep) => void = () => {},
): Promise<Answer> {
  const asked = question.trim();
  if (!asked) fail(Ask, "no-question", {});
  const held: Collected | undefined = collection ? await collected(ctx, collection) : undefined;
  const search: Searching = (words, limit, size) =>
    held ? findIn(ctx, held, words, limit, size) : find(ctx, words, wiki, limit, size);
  tell({ step: "search", search: 1, words: [asked] });
  const found = await search(asked, SOURCES, SOURCES_SIZE);
  // after the search, which brings the index up to date
  const { documents, unread } = held
    ? await howMany(ctx, held)
    : (await statsOf(ctx, await wikisFor(ctx, wiki))).reduce(
        (all, w) => ({ documents: all.documents + w.documents, unread: all.unread + w.unread }),
        { documents: 0, unread: 0 },
      );
  const base = {
    question: asked,
    ...(held ? { collection: held.uri } : wiki ? { wiki } : {}),
    ...(unread ? { unread } : {}),
    at: Date.now(),
  };
  /** `quoting`: no model could look further or write an answer. */
  const nothing = async (quoting = false): Promise<Answer> => ({
    ...base,
    text: [
      held
        ? await ctx.t("ask.nothingHere", "Nothing in the collection matches this question.")
        : await ctx.t("ask.nothing", "Nothing in the wikis matches this question."),
      ...(quoting
        ? [
            await ctx.t(
              "ask.noModel",
              "No model is set here, so only passages close to the question's own words are found. A model searches further and writes an answer: choose one in File › Settings… › Agents' model.",
            ),
          ]
        : []),
    ].join(" "),
    citations: [],
    mode: "extractive",
  });
  // no document at all: no other words would find one
  const model = documents ? await provider(ctx) : undefined;
  if (!model) {
    // the search gives its best, also where nothing fits: what is far from the question is no answer
    const quoted = found
      .filter(
        (s) =>
          // the search leaves out what is far in meaning itself
          s.by.includes("meaning") || isNear(asked, `${s.path} ${s.title} ${s.text} ${s.snippet}`),
      )
      .slice(0, QUOTED);
    if (!quoted.length) return nothing(documents > 0);
    return {
      ...base,
      ...verify(quoted.map((s) => `${s.snippet} ${s.cite}`).join("\n\n"), quoted),
      mode: "extractive",
    };
  }
  const caller = ctx.caller ? (ctx.runtime.principal().user ?? "") : "";
  const step: ModelApi["step"] = (its) =>
    model
      .step(its, { caller, for: ID })
      .catch((e) => fail(Ask, "unavailable", { reason: String(e?.message ?? e) }));
  const answer = await compose(asked, found, search, step, tell);
  return answer ? { ...base, ...answer, mode: "model" } : nothing();
}

type Searching = (words: string, limit: number, size: number) => Promise<Source[]>;

/** The model's answer from what was `found`, and from what it has searched beside; undefined where
 * nothing is found. */
async function compose(
  asked: string,
  found: Source[],
  search: Searching,
  model: ModelApi["step"],
  tell: (step: AskStep) => void = () => {},
): Promise<{ text: string; citations: Citation[] } | undefined> {
  const made = new Set([asked]);
  for (let time = 1; ; time++) {
    const last = time >= SEARCHES;
    tell({ step: "read", search: time, sections: found.length });
    const system = [
      INSTRUCTIONS,
      last ? SAY_SO : SEARCH_AGAIN,
      sourcesOf(found),
      ...(found.length ? [CITE] : []),
    ].join("\n\n");
    const answer = await model({
      messages: [
        { role: "system", text: system },
        { role: "user", text: asked },
      ],
      ...(last ? {} : { tools: [SEARCH_TOOL] }),
    });
    const words = last ? [] : searchesOf(answer.toolCalls, made);
    const text = String(answer.text ?? "");
    // a text beside a call says that it will search: it is no answer
    if (last || !answer.toolCalls?.length) return found.length ? verify(text, found) : undefined;
    if (words.length) {
      for (const w of words) made.add(w);
      tell({ step: "search", search: time + 1, words });
      const added = await more(words, search, found);
      found = [...found, ...added];
      if (added.length) continue;
    }
    // nothing more is there: it answers from what it has
    time = SEARCHES - 1;
  }
}

/** Answers from files that another fragment chose, for the runtime's own work (`Answers`). */
export const answers = (workspace: Workspace): AnswersApi => ({
  async from(question, { folders, taken, model }) {
    const ctx = own.get(workspace);
    if (!ctx) throw new Error("The wiki of this runtime has not started");
    const asked = question.trim();
    if (!asked) return undefined;
    const search: Searching = (words, limit, size) =>
      findAmong(ctx, folders, taken, words, limit, size);
    return compose(asked, await search(asked, SOURCES, SOURCES_SIZE), search, model);
  },
});

/** The scope of the runtime's own work, by workspace. */
const own = new WeakMap<Workspace, Ctx>();
export function answering(ctx: Ctx): void {
  own.set(ctx.workspace, ctx);
}
