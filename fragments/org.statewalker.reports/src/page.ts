// A report's page: its body, the exact words of its sources, and what it was made of.

import { clock, plainUri } from "@statewalker/core.sdk";
import { escaped, type Fact, hashOf, linkTo, quoteOf } from "@statewalker/fragment.sites/checked";
import { addressOf } from "@statewalker/system.files/addresses";
import type { SectionPlace } from "@statewalker/system.files/api";
import { bodyOf, type Draft } from "./shapes.js";
import type { Say } from "./texts.js";

/** What a report says it was made of. */
export interface Made {
  title: string;
  recipe: string;
  collection: string;
  about?: string;
  made: string;
  /** The fingerprints of its documents, and of its own text as it was written. */
  sources: string;
  text: string;
  /** The fingerprint of its table's file, when it has one. */
  csv?: string;
}

/** The line at the page's end that holds them: a definition no link uses, which every reader of
 * Markdown leaves out. */
const LINE = /^\[\/\/\]: # \(report (\{.*\})\)[ \t]*$/m;
const lineOf = (made: Made) =>
  `[//]: # (report ${JSON.stringify(made).replace(/[()]/g, (c) => `\\u00${c.charCodeAt(0).toString(16)}`)})`;

/** What a page says it was made of, and whether a person has changed it since; undefined: no report. */
export function madeOf(text: string): (Made & { edited: boolean }) | undefined {
  const page = text.replace(/\r\n?/g, "\n");
  const [line, json] = LINE.exec(page) ?? [];
  if (!line || !json) return undefined;
  let made: Partial<Record<keyof Made, unknown>>;
  try {
    made = JSON.parse(json);
  } catch {
    return undefined;
  }
  const { title, recipe, collection, about, made: when, sources, text: hash, csv } = made;
  if (
    typeof title !== "string" ||
    typeof recipe !== "string" ||
    typeof collection !== "string" ||
    typeof when !== "string" ||
    typeof sources !== "string" ||
    typeof hash !== "string"
  )
    return undefined;
  return {
    title,
    recipe,
    collection,
    ...(typeof about === "string" && { about }),
    made: when,
    sources,
    text: hash,
    ...(typeof csv === "string" && { csv }),
    edited: hashOf(page.replace(line, "").trim()) !== hash,
  };
}

const placeOf = (p: SectionPlace, say: Say): string => {
  if (p.page !== undefined) return say("place.page", { page: p.page });
  if (p.slide !== undefined) return say("place.slide", { slide: p.slide });
  if (p.time !== undefined) return say("place.time", { time: clock(p.time) });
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

const LEFT_OUT = 50;
/** What the report would have said, each with why it does not: a reader can look it up. */
function leftOutOf({ units }: Draft, failed: ReadonlyMap<number, string>, say: Say): string[] {
  if (!failed.size) return [];
  const lines = [...failed]
    .sort(([a], [b]) => a - b)
    .slice(0, LEFT_OUT)
    .map(
      ([n, reason]) =>
        `- ${escaped(units[n]?.claim ?? units[n]?.text ?? "")}  \n  ${escaped(reason)}`,
    );
  const more = failed.size - lines.length;
  return [
    `*${escaped(say("page.leftOut", { count: failed.size }))}*`,
    [...lines, ...(more ? [`- ${escaped(say("page.leftOutMore", { count: more }))}`] : [])].join(
      "\n",
    ),
  ];
}

/** The page as it is saved. `at`: its project's address and its folder in it; a document of another
 * project is linked by its whole address. */
export function pageOf(o: {
  made: Omit<Made, "text" | "csv">;
  draft: Draft;
  /** The units left out, each with why. */
  failed: ReadonlyMap<number, string>;
  facts: readonly Fact[];
  /** A document's address, by its path. */
  addresses: ReadonlyMap<string, string>;
  at: { project: string; folder: string };
  notes: readonly string[];
  say: Say;
}): { text: string; csv?: string } | undefined {
  const { draft, failed, say, at } = o;
  const byId = new Map(o.facts.map((f) => [f.id, f]));
  /** The document of a fact, at the section that holds it. */
  const linkOf = ({ path, section }: Fact) => {
    const uri = o.addresses.get(path) ?? "";
    const to = uri.startsWith(`${at.project}/`)
      ? linkTo(at.folder, plainUri(uri).slice(plainUri(at.project).length + 1))
      : uri.replace(/[\s()'<>#]/g, (c) => `%${c.charCodeAt(0).toString(16)}`);
    return section ? `${to}#${addressOf(section)}` : to;
  };
  const numbers = new Map<string, number>();
  const { body, csv } = bodyOf(
    o.made.title,
    draft,
    new Set(failed.keys()),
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
          return `[${n}](${linkOf(fact)} "${title}")`;
        })
        .join(" "),
    { answers: say("page.answers"), sources: say("page.sources"), leftOut: say("page.cell") },
  );
  if (!body) return undefined;
  const sources = [...numbers].map(([id, n]) => {
    const fact = byId.get(id) as Fact;
    const where = placeOf(fact.place, say);
    const name = escaped(`${fact.path}${where ? `, ${where}` : ""}`);
    return `${n}. [${name}](${linkOf(fact)}): “${escaped(shown(fact))}”`;
  });
  const text = [
    `# ${escaped(o.made.title)}`,
    body,
    `## ${say("page.sources")}`,
    sources.join("\n"),
    ...leftOutOf(draft, failed, say),
    ...o.notes.map((note) => `*${escaped(note)}*`),
  ].join("\n\n");
  const table = csv === undefined ? {} : { csv: hashOf(csv) };
  return {
    text: `${text}\n\n${lineOf({ ...o.made, text: hashOf(text.trim()), ...table })}\n`,
    ...(csv !== undefined && { csv }),
  };
}
