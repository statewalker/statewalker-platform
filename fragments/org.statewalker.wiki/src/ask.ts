// A question answered from the wikis (wiki.core's WikiQuery, its lean path: retrieve, compose,
// verify). The sections a search finds go to the owner's model (system.agents' `Model`, a one-shot
// request through the harness's model gateway, statewalker/statewalker-root#944) as one step: the
// sources as a system message, the question as the user's. With no model chosen or no key set, the
// answer quotes the sections found. Either way only the citations that resolve to a section found are
// kept, and an unresolved one leaves the text.

import { type Ctx, fail } from "@statewalker/core.sdk";
import { Model } from "@statewalker/system.agents/api";
import { type Answer, Ask, type Citation, type SearchResult } from "./api.js";
import { find, wikisFor } from "./find.js";
import { parseCitations } from "./index-core.js";
import { statsOf } from "./indexer.js";

/** How many sections an answer draws on, and how much of each the model reads. */
const SOURCES = 8;
const SOURCE_TEXT = 1500;
const QUOTED = 3;

/** The owner's model, when the application has system.agents and the owner set it up. */
async function provider(ctx: Ctx) {
  if (!ctx.workspace.registry.has(Model.id)) return undefined;
  const model = ctx.get(Model);
  return (await model.ready()) ? model : undefined;
}

export const INSTRUCTIONS =
  "Answer the user's question from these sources only. Cite each source you use exactly as it " +
  "is written before it, like [[/guide.md#setup]]. If the sources do not answer the question, " +
  "say so.";

const sourcesOf = (found: readonly (SearchResult & { text: string })[]) =>
  found.map((s) => `${s.cite} (${s.title})\n${s.text.slice(0, SOURCE_TEXT)}`).join("\n\n");

/** The citations of `text` that resolve to a section found, in order, once each; the text without
 * the others. */
export function verify(
  text: string,
  found: readonly SearchResult[],
): { text: string; citations: Citation[] } {
  const byCite = new Map(found.map((s) => [s.cite, s]));
  const kept = new Map<string, Citation>();
  for (const c of parseCitations(text)) {
    const cite = `[[/${c.path}${c.key ? `#${c.key}` : ""}]]`;
    const hit = byCite.get(cite);
    if (hit && !kept.has(cite)) {
      const { score: _score, ...citation } = hit;
      kept.set(cite, citation);
    }
  }
  const cleaned = text
    .replace(/\s*\[\[\/[^\]]*\]\]/g, (m) => (byCite.has(m.trim()) ? m : ""))
    .trim();
  return { text: cleaned, citations: [...kept.values()] };
}

export async function ask(ctx: Ctx, question: string, wiki?: string): Promise<Answer> {
  const asked = question.trim();
  if (!asked) fail(Ask, "no-question", {});
  const found = await find(ctx, asked, wiki, SOURCES);
  // after the search, which brings the index up to date
  const stats = await statsOf(ctx, await wikisFor(ctx, wiki));
  const unread = stats.reduce((n, w) => n + w.unread, 0);
  const base = {
    question: asked,
    ...(wiki ? { wiki } : {}),
    ...(unread ? { unread } : {}),
    at: Date.now(),
  };
  if (!found.length)
    return {
      ...base,
      text: await ctx.t("ask.nothing", "Nothing in the wikis matches this question."),
      citations: [],
      mode: "extractive",
    };
  const model = await provider(ctx);
  if (!model) {
    const quoted = found.slice(0, QUOTED);
    return {
      ...base,
      ...verify(quoted.map((s) => `${s.snippet} ${s.cite}`).join("\n\n"), quoted),
      mode: "extractive",
    };
  }
  const answer = await model
    .step(
      {
        messages: [
          { role: "system", text: `${INSTRUCTIONS}\n\n${sourcesOf(found)}` },
          { role: "user", text: asked },
        ],
      },
      { caller: ctx.caller ? (ctx.runtime.principal().user ?? "") : "" },
    )
    .catch((e) => fail(Ask, "unavailable", { reason: String(e?.message ?? e) }));
  return { ...base, ...verify(String(answer.text ?? ""), found), mode: "model" };
}
