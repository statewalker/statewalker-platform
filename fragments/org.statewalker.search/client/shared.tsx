// What the search fragment's panels share: how they ask the runtime as the page's member, their texts
// filled in, where a section is in its file, and the files an index left out.

import { type ClientContext, clock, type FoundText } from "@statewalker/core.sdk/client";
import {
  Button,
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Icon,
} from "@statewalker/core.ui.view-shadcn";
import type { Block, UnreadFiles } from "../src/api.js";

export type Labels = Record<string, string>;

/** Runs a command as the page's member; held from the page's start. */
let runCommand: ClientContext["run"] | undefined;
export const asMember = () => runCommand;
export const startAsking = (run: ClientContext["run"]) => {
  runCommand = run;
};

/** `{name}` in a label, filled. */
export const fill = (label: string | undefined, params: Record<string, unknown>) =>
  String(label ?? "").replace(/\{(\w+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );

/** What the words of a search look like in a text, to mark them there: each with the end it may have
 * ("window" marks "windows"), or inside other words when `parts` are found. Short words ("the") are
 * marked only when there is no other. */
export function wordsPattern(query: string, parts = false): RegExp | undefined {
  const words = query.match(/[\p{L}\p{N}_]+/gu) ?? [];
  const long = words.filter((word) => word.length > 3);
  const marked = [...new Set(long.length ? long : words)].join("|");
  if (!marked) return undefined;
  return new RegExp(parts ? marked : `(?<![\\p{L}\\p{N}_])(?:${marked})[\\p{L}\\p{N}_]*`, "giu");
}

/** What is marked in a text here, for the document it opens to mark there. */
export const foundAs = (pattern: RegExp | undefined, near: string): { found?: FoundText } =>
  pattern
    ? { found: { pattern: pattern.source, flags: pattern.flags.replace("g", ""), near } }
    : {};

/** The months as English, German and French texts write them, by their first three letters. */
const MONTHS = [
  "J[au][nil]",
  "F[eé][bv]",
  "M[aä][rity]",
  "A[pvuo][rgû]",
  "Sep",
  "O[ck]t",
  "Nov",
  "D[eé][cz]",
];

/** Patterns ready to use, which `refusedPattern` takes: a date is written with the months of
 * `language` or of `MONTHS`, whatever language the page is in, or with digits. */
export function readyPatterns(language?: string): Record<"date" | "amount" | "email", string> {
  const months = Array.from({ length: 12 }, (_, month) => {
    const parts = new Intl.DateTimeFormat(language || undefined, {
      day: "numeric",
      month: "long",
    }).formatToParts(new Date(2024, month, 14));
    return parts.find((part) => part.type === "month")?.value.slice(0, 3) ?? "";
  });
  const known = new RegExp(MONTHS.join("|"), "i");
  return {
    date: [
      "[0-9][./-][0-9]?[0-9][./-][0-9]",
      ...MONTHS.map((month) => `[0-9.] ${month}`),
      ...new Set(months.filter((month) => !known.test(month)).map((month) => `[0-9.] ${month}`)),
    ].join("|"),
    amount: "[0-9] ?[€$£₽]|[€$£] ?[0-9]|[0-9] EUR|[0-9] USD",
    email: "[\\w.-]+@\\w",
  };
}

/** Where a section is in its file: its lines, its page, its slide, its time in a recording,
 * or its sheet and rows. */
export function placeOf(hit: Block, labels: Labels): string[] {
  if (hit.page) return [fill(labels.page, { page: hit.page })];
  if (hit.slide) return [fill(labels.slide, { slide: hit.slide })];
  if (hit.time !== undefined) return [fill(labels.time, { time: clock(hit.time) })];
  if (hit.sheet !== undefined)
    return hit.startRow
      ? [fill(labels.rows, { sheet: hit.sheet, start: hit.startRow, end: hit.endRow })]
      : [hit.sheet];
  return hit.startLine ? [fill(labels.lines, { start: hit.startLine, end: hit.endLine })] : [];
}

/** The files of a project that its index does not hold, each with why. */
export function LeftOut({
  files,
  total,
  partial,
  labels,
}: Pick<UnreadFiles, "files" | "total" | "partial"> & { labels: Labels }) {
  if (!total && !partial) return null;
  return (
    <div className="flex flex-col gap-2 text-sm text-muted-foreground">
      {partial && <p>{labels.partial}</p>}
      {total > 0 && (
        <Collapsible>
          <CollapsibleTrigger asChild>
            <Button type="button" size="sm" variant="outline">
              {fill(labels.unread, { count: total })}
              <Icon name="chevron-down" plain />
            </Button>
          </CollapsibleTrigger>
          <CollapsibleContent>
            <ul className="flex flex-col gap-1 pt-2">
              {files.map((f) => (
                <li key={f.path} className="flex flex-wrap justify-between gap-x-3">
                  <span className="min-w-0 break-all text-foreground">{f.path}</span>
                  <span>{labels[f.reason]}</span>
                </li>
              ))}
              {total > files.length && (
                <li>{fill(labels.more, { count: total - files.length })}</li>
              )}
            </ul>
          </CollapsibleContent>
        </Collapsible>
      )}
    </div>
  );
}
