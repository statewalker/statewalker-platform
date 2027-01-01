// The texts the runtime writes, in the workspace's language: the pages' own words, the jobs'
// titles, and the shipped recipes' names.

import type { Workspace } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { SHIPPED } from "./recipes.js";

export const TEXTS: Record<string, string> = {
  "page.sources": "Sources",
  "page.answers": "Answers",
  "page.leftOut": "Left out, because the documents do not clearly say it: {count}.",
  "page.leftOutMore": "and {count} more",
  "page.cell": "left out",
  "page.unread": "Documents that hold no text to read: {count}.",
  "page.cut": "Documents read only in part, because there is too much text: {count}.",
  "page.more": "The collection has more documents: only the first {count} were read.",
  "page.notForAll":
    "Documents left out, because not everyone who can read this page may read them: {count}.",
  "place.page": "page {page}",
  "place.slide": "slide {slide}",
  "place.time": "at {time}",
  "place.sheet": "{sheet}, rows {from} to {to}",
  "place.lines": "lines {from} to {to}",
  "job.make": "{recipe}: {collection}",
  ...Object.fromEntries(
    SHIPPED.flatMap((r) => [
      [`recipe.${r.id}`, r.title],
      [`recipe.${r.id}.about`, r.description ?? ""],
    ]),
  ),
};

export type Say = (key: string, vars?: Record<string, string | number>) => string;

export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key, vars = {}) => {
    const english = TEXTS[key] ?? key;
    return t
      ? t(key, english, vars)
      : english.replace(/\{(\w+)\}/g, (whole, name) => String(vars[name] ?? whole));
  };
}
