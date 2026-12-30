// A report's page: its properties, which say what it was made of, its body, and the exact words of
// its sources.

import { plainUri } from "@statewalker/core.sdk";
import { escaped, type Fact, hashOf, linkTo, quoteOf } from "@statewalker/fragment.sites/checked";
import type { SectionPlace } from "@statewalker/system.files/api";
import { frontMatterOf } from "@statewalker/system.files/embeds";
import { propertyOf } from "./recipes.js";
import { bodyOf, type Draft } from "./shapes.js";
import type { Say } from "./texts.js";

/** What a report's properties say of it. */
export interface Made {
  title: string;
  recipe: string;
  collection: string;
  about?: string;
  made: string;
  /** The fingerprints of its documents, and of its own text as it was written. */
  sources: string;
  text: string;
}

const NAMES = {
  recipe: "report-recipe",
  collection: "report-collection",
  about: "report-about",
  made: "report-made",
  sources: "report-sources",
  text: "report-text",
} as const;

/** What a page says it was made of, and whether a person has changed it since; undefined: no report. */
export function madeOf(text: string): (Made & { edited: boolean }) | undefined {
  const { front, body } = frontMatterOf(text.replace(/\r\n?/g, "\n"));
  const get = (name: string) => {
    const value = propertyOf(front, name);
    return value?.replace(/\\(["\\])/g, "$1");
  };
  const [recipe, collection, made, sources, hash] = [
    NAMES.recipe,
    NAMES.collection,
    NAMES.made,
    NAMES.sources,
    NAMES.text,
  ].map(get);
  if (!recipe || !collection || !made || !sources || !hash) return undefined;
  const about = get(NAMES.about);
  return {
    title: get("title") ?? "",
    recipe,
    collection,
    ...(about && { about }),
    made,
    sources,
    text: hash,
    edited: hashOf(body.trim()) !== hash,
  };
}

const placeOf = (p: SectionPlace, say: Say): string => {
  if (p.page !== undefined) return say("place.page", { page: p.page });
  if (p.slide !== undefined) return say("place.slide", { slide: p.slide });
  if (p.sheet !== undefined)
    return p.startRow === undefined
      ? p.sheet
      : say("place.sheet", { sheet: p.sheet, from: p.startRow, to: p.endRow ?? p.startRow });
  if (p.startLine !== undefined)
    return say("place.lines", { from: p.startLine, to: p.endLine ?? p.startLine });
  return "";
};

const QUOTE_SHOWN = 300;
const shown = (fact: Fact) => {
  const quote = quoteOf(fact).replace(/\s+/g, " ").trim();
  return quote.length > QUOTE_SHOWN ? `${quote.slice(0, QUOTE_SHOWN).trimEnd()}…` : quote;
};

/** The page as it is saved. `at`: its project's address and its folder in it; a document of another
 * project is linked by its whole address. */
export function pageOf(o: {
  made: Omit<Made, "text">;
  draft: Draft;
  failed: ReadonlySet<number>;
  facts: readonly Fact[];
  /** A document's address, by its path. */
  addresses: ReadonlyMap<string, string>;
  at: { project: string; folder: string };
  notes: readonly string[];
  say: Say;
}): { text: string; csv?: string } | undefined {
  const { draft, failed, say, at } = o;
  const byId = new Map(o.facts.map((f) => [f.id, f]));
  const linkOf = (path: string) => {
    const uri = o.addresses.get(path) ?? "";
    return uri.startsWith(`${at.project}/`)
      ? linkTo(at.folder, plainUri(uri).slice(plainUri(at.project).length + 1))
      : uri.replace(/[\s()'<>]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
  };
  const numbers = new Map<string, number>();
  const { body, csv } = bodyOf(
    o.made.title,
    draft,
    failed,
    (unit) =>
      unit.facts
        .flatMap((id) => {
          const fact = byId.get(id);
          if (!fact) return [];
          const n = numbers.get(id) ?? numbers.size + 1;
          numbers.set(id, n);
          const title = shown(fact)
            .replace(/`/g, "")
            .replace(/[\\"[\]<>|]/g, "\\$&");
          return `[${n}](${linkOf(fact.path)} "${title}")`;
        })
        .join(" "),
    { answers: say("page.answers"), sources: say("page.sources") },
  );
  if (!body) return undefined;
  const sources = [...numbers].map(([id, n]) => {
    const fact = byId.get(id) as Fact;
    const where = placeOf(fact.place, say);
    const name = escaped(`${fact.path}${where ? `, ${where}` : ""}`);
    return `${n}. [${name}](${linkOf(fact.path)}): “${escaped(shown(fact))}”`;
  });
  const text = [
    `# ${escaped(o.made.title)}`,
    body,
    `## ${say("page.sources")}`,
    sources.join("\n"),
    ...o.notes.map((note) => `*${escaped(note)}*`),
  ].join("\n\n");
  const properties = [
    ["title", o.made.title],
    [NAMES.recipe, o.made.recipe],
    [NAMES.collection, o.made.collection],
    ...(o.made.about ? [[NAMES.about, o.made.about]] : []),
    [NAMES.made, o.made.made],
    [NAMES.sources, o.made.sources],
    [NAMES.text, hashOf(text.trim())],
  ].map(([name, value]) => `${name}: ${JSON.stringify(value?.replace(/\s+/g, " "))}`);
  return {
    text: `---\n${properties.join("\n")}\n---\n\n${text}\n`,
    ...(csv !== undefined && { csv }),
  };
}
