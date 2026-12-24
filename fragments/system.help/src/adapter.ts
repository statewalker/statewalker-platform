// The help's own gateway to its index: a search over the pages as they are now, in the interface
// language, and the pages related to one.

import { adapter } from "@statewalker/core.sdk";
import { declare } from "@statewalker/core.sdk/schema";
import { ID } from "./api.js";
import { type Help, plain, type Term, type Topic } from "./gather.js";
import type { HelpDoc, HelpHit, server } from "./server.js";
import { termsIn } from "./vocabulary.js";

/** Of what matches, what is left out: under this part of the best one's score. */
const FOUND = 0.15;
const RELATED = 0.3;
const MAX_FOUND = 20;
const MAX_RELATED = 4;

export interface HelpIndexApi {
  /** The pages matching `query`, the best first, and the terms it names, whose synonyms count
   * as matches. */
  search(help: Help, query: string): Promise<{ topics: Topic[]; terms: Term[] }>;
  /** The pages a page names, then those that share its words. */
  related(help: Help, topic: Topic): Promise<Topic[]>;
}

/** Internal to the fragment. */
export const HelpIndex = declare(ID).adapter<HelpIndexApi>("index");

/** FNV-1a, 32 bits, and the length. */
function hashOf(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return `${(h >>> 0).toString(16)}-${text.length}`;
}

export const helpIndex = () =>
  adapter<HelpIndexApi, typeof server>(HelpIndex, (f) => {
    /** The pages that match, over the index of the help as it is now. */
    const find = async (help: Help, queries: string[], typing: boolean): Promise<HelpHit[]> => {
      const docs: HelpDoc[] = help.topics.map((o) => ({
        id: o.id,
        title: o.title,
        keywords: o.keywords.join(", "),
        text: plain(o.text),
      }));
      const hash = hashOf(JSON.stringify(docs));
      const found = await f.server.find(help.locale, hash, queries, typing);
      if (found) return found;
      await f.server.put(help.locale, hash, docs);
      return (await f.server.find(help.locale, hash, queries, typing)) ?? [];
    };
    const topicsOf = (help: Help, hits: HelpHit[], part: number) => {
      const least = (hits[0]?.score ?? 0) * part;
      return hits
        .filter((h) => h.score >= least)
        .flatMap((h) => help.topics.find((o) => o.id === h.id) ?? []);
    };
    return {
      async search(help, query) {
        const terms = termsIn(query, help.terms);
        const queries = [query, ...terms.map((o) => [o.term, ...o.synonyms].join(" "))];
        const topics = topicsOf(help, await find(help, queries, true), FOUND);
        return { topics: topics.slice(0, MAX_FOUND), terms };
      },
      async related(help, topic) {
        const named = topic.related.flatMap((id) => help.topics.find((o) => o.id === id) ?? []);
        const words = [topic.title, ...topic.keywords].join(" ");
        const hits = (await find(help, [words], false)).filter((h) => h.id !== topic.id);
        const all = new Set([...named, ...topicsOf(help, hits, RELATED)]);
        return [...all].slice(0, Math.max(MAX_RELATED, named.length));
      },
    };
  });
