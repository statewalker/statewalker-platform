// A question answered from the wikis (wiki.core's WikiQuery, its lean path: retrieve, compose,
// verify). The sections a search finds go to the model provider (the model proxy) as one step: the
// sources as a system message, the question as the user's. With no provider set, the answer
// quotes the sections found. Either way only the citations that resolve to a section found are
// kept, and an unresolved one leaves the text.

import type { CommandScope } from "@statewalker/core.kernel";
import { ModelProxy } from "@statewalker/fragment.model-proxy/api";
import type { Answer, Citation, SearchResult } from "./api.js";
import { find, textsOf } from "./find.js";
import { parseCitations } from "./index-core.js";
import type { Link } from "./server.js";

/** How many sections an answer draws on, and how much of each the model reads. */
const SOURCES = 8;
const SOURCE_TEXT = 1500;
const QUOTED = 3;

/** The model proxy, when the application has one and the user set it. */
async function provider(scope: CommandScope) {
  const ws = scope.workspace;
  if (!ws.registry.has(ModelProxy.id)) return undefined;
  const proxy = ws.require(ModelProxy);
  return (await proxy.ready()) ? proxy : undefined;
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

export async function ask(
  f: Link,
  scope: CommandScope,
  question: string,
  wiki?: string,
): Promise<Answer> {
  const t = await textsOf(scope.workspace);
  const asked = question.trim();
  if (!asked) throw new Error(t("error.question", "Nothing to ask"));
  const found = await find(f, scope, asked, wiki, SOURCES);
  const base = { question: asked, ...(wiki ? { wiki } : {}), at: Date.now() };
  if (!found.length)
    return {
      ...base,
      text: t("ask.nothing", "Nothing in the wikis matches this question."),
      citations: [],
      mode: "extractive",
    };
  const proxy = await provider(scope);
  if (!proxy) {
    const quoted = found.slice(0, QUOTED);
    return {
      ...base,
      ...verify(quoted.map((s) => `${s.snippet} ${s.cite}`).join("\n\n"), quoted),
      mode: "extractive",
    };
  }
  const answer = await proxy.step({
    messages: [
      { role: "system", text: `${INSTRUCTIONS}\n\n${sourcesOf(found)}` },
      { role: "user", text: asked },
    ],
    tools: [],
  });
  return { ...base, ...verify(String(answer.text ?? ""), found), mode: "model" };
}
