// The help as a whole: what every fragment's `HelpSource` gives, in the interface language (each
// text by its contributor's messages, English without one), its ids made full. Pure data: the
// index and the view read it.

import type { Workspace } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import {
  type HelpContribution,
  HelpSource,
  type HelpSourceApi,
} from "@statewalker/system.workbench/api";

export interface Topic {
  /** "<fragment id>/<id>". */
  id: string;
  group: string;
  order: number;
  title: string;
  text: string;
  keywords: string[];
  views: readonly string[];
  commands: readonly string[];
  /** Full ids. */
  related: string[];
}

export interface Term {
  id: string;
  term: string;
  definition: string;
  synonyms: string[];
}

export interface Help {
  locale: string;
  /** In order, those with pages only. */
  groups: { id: string; title: string }[];
  /** In the order of the contents. */
  topics: Topic[];
  terms: Term[];
}

const full = (source: string, id: string) => (id.includes("/") ? id : `${source}/${id}`);

/** The links of a page's text, their ids made full. */
const fullLinks = (source: string, text: string) =>
  text.replace(/\]\(help:([\w./-]+)\)/g, (_, id: string) => `](help:${full(source, id)})`);

const words = (list: string) =>
  list
    .split(",")
    .map((word) => word.trim())
    .filter(Boolean);

export async function gather(workspace: Workspace): Promise<Help> {
  const l10n = workspace.require(L10n);
  const groups = new Map<string, { title: string; order: number }>();
  const topics: Topic[] = [];
  const terms: Term[] = [];
  for (const provider of workspace.registry.match(workspace, HelpSource.id)) {
    const { source } = provider;
    let given: HelpContribution;
    try {
      given = await (provider.create(workspace) as HelpSourceApi).help();
    } catch (e) {
      // the others' pages still show
      console.error(`The help of ${source} is missing:`, e);
      continue;
    }
    const t = await l10n.translator(source);
    for (const g of given.groups ?? [])
      if (!groups.has(g.id))
        groups.set(g.id, { title: t(`help.groups.${g.id}`, g.title), order: g.order ?? 0 });
    for (const o of given.topics ?? []) {
      const key = `help.${o.id}`;
      topics.push({
        id: full(source, o.id),
        group: o.group,
        order: o.order ?? 0,
        title: t(`${key}.title`, o.title),
        text: fullLinks(source, t(`${key}.text`, o.text)),
        keywords: words(t(`${key}.keywords`, (o.keywords ?? []).join(", "))),
        views: o.views ?? [],
        commands: o.commands ?? [],
        related: (o.related ?? []).map((id) => full(source, id)),
      });
    }
    for (const o of given.terms ?? []) {
      const key = `help.terms.${o.id}`;
      terms.push({
        id: full(source, o.id),
        term: t(`${key}.term`, o.term),
        definition: t(`${key}.definition`, o.definition),
        synonyms: words(t(`${key}.synonyms`, (o.synonyms ?? []).join(", "))),
      });
    }
  }
  // a group no one declares comes last, by its id
  const rank = (id: string) => groups.get(id)?.order ?? Number.MAX_SAFE_INTEGER;
  const used = [...new Set(topics.map((o) => o.group))].sort(
    (a, b) => rank(a) - rank(b) || a.localeCompare(b),
  );
  return {
    locale: await l10n.locale(),
    groups: used.map((id) => ({ id, title: groups.get(id)?.title ?? id })),
    topics: used.flatMap((id) =>
      topics.filter((o) => o.group === id).sort((a, b) => a.order - b.order),
    ),
    terms,
  };
}

/** A page's text without its marks, for a line of a list. */
export const plain = (text: string) =>
  text
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^\s*(#{1,6}|[-*])\s+/gm, "")
    .replace(/[*`]/g, "")
    .replace(/\s+/g, " ")
    .trim();

/** Its first sentence. */
export const summary = (text: string) => {
  const line = plain(text.split("\n").find((l) => l.trim() && !l.startsWith("#")) ?? "");
  return /^.+?[.!?](?=\s|$)/.exec(line)?.[0] ?? line;
};
