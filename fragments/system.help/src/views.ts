// The Help window, one per member (`params.user`): the contents, a page with the commands it
// explains and its related pages, or what a search found. Its data is the whole of what it shows, in
// the interface language; the client half (../client/client.tsx) draws it.

import { type Ctx, viewType } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID as WORKBENCH } from "@statewalker/system.workbench/api";
import { HelpIndex } from "./adapter.js";
import { HELP_PANEL, HELP_TYPE } from "./api.js";
import { gather, type Help, summary, type Topic } from "./gather.js";

/** A page in a list. */
export interface TopicItem {
  id: string;
  title: string;
  summary: string;
}

/** A command a page explains, where a person finds it. */
export interface CommandItem {
  title: string;
  /** The menu's title, for one of the menu bar's. */
  menu?: string;
  key?: string;
}

export interface TermItem {
  term: string;
  definition: string;
}

/** The view's data. */
export interface HelpModel {
  contents: { id: string; title: string; topics: TopicItem[] }[];
  vocabulary: TermItem[];
  /** The page shown (its id is what opens it); null: the contents. */
  topic: string | null;
  page: {
    id: string;
    title: string;
    text: string;
    commands: CommandItem[];
    related: TopicItem[];
  } | null;
  /** What is searched; what it found, null without a search. */
  query: string;
  found: { query: string; topics: TopicItem[]; terms: TermItem[] } | null;
  labels: Record<string, string>;
}

const BAR: Record<string, string> = { file: "File", edit: "Edit", view: "View", help: "Help" };
const item = ({ id, title, text }: Topic): TopicItem => ({ id, title, summary: summary(text) });
const termItem = ({ term, definition }: TermItem): TermItem => ({ term, definition });

/** The menu items of a page's commands, the menu bar's first; a command in no menu is left out. */
async function commandsOf(ctx: Ctx, topic: Topic): Promise<CommandItem[]> {
  const l10n = ctx.get(L10n);
  const t = await l10n.translator(WORKBENCH);
  const items = await l10n.menus(ctx.workspace.registry.menus());
  return topic.commands.flatMap((command) => {
    const own = items.filter((i) => i.command === command);
    const shown = own.find((i) => i.menu in BAR) ?? own[0];
    if (!shown) return [];
    const { menu, title } = shown;
    const key = own.find((i) => i.key)?.key;
    return [
      {
        title,
        ...(menu in BAR ? { menu: t(`menus.${menu}.title`, BAR[menu] ?? menu) } : {}),
        ...(key ? { key } : {}),
      },
    ];
  });
}

async function show(data: Record<string, unknown>, help: Help, ctx: Ctx): Promise<void> {
  const model = data as unknown as HelpModel;
  const index = ctx.get(HelpIndex);
  // a page is gone with its fragment
  const topic = help.topics.find((o) => o.id === model.topic);
  model.topic = topic?.id ?? null;
  model.page = topic
    ? {
        id: topic.id,
        title: topic.title,
        text: topic.text,
        commands: await commandsOf(ctx, topic),
        related: (await index.related(help, topic)).map(item),
      }
    : null;
  if (!model.query.trim()) model.found = null;
  else {
    const found = await index.search(help, model.query);
    model.found = {
      query: model.query,
      topics: found.topics.map(item),
      terms: found.terms.map(termItem),
    };
  }
}

export const views = () => [
  viewType({
    type: HELP_TYPE,
    title: "Help",
    icon: "circle-help",
    // over the work it is about, which stays in use; a tab's menu docks it
    place: { zone: "floating", corner: "top-end", width: 440, height: 600 },
    data: ["contents", "vocabulary", "topic", "page", "query", "found", "labels"],
    async load(object, ctx) {
      const { data } = object;
      const help = await gather(ctx.workspace);
      data.contents = help.groups.map(({ id, title }) => ({
        id,
        title,
        topics: help.topics.filter((o) => o.group === id).map(item),
      }));
      data.vocabulary = help.terms
        .map(termItem)
        .sort((a, b) => a.term.localeCompare(b.term, help.locale));
      data.topic ??= null;
      data.query ??= "";
      data.labels = {
        search: await ctx.t("view.search", "Search the help"),
        contents: await ctx.t("view.contents", "Contents"),
        back: await ctx.t("view.back", "Back"),
        vocabulary: await ctx.t("view.vocabulary", "Vocabulary"),
        commands: await ctx.t("view.commands", "Commands"),
        inMenu: await ctx.t("view.inMenu", "{menu} menu"),
        related: await ctx.t("view.related", "Related"),
        none: await ctx.t("view.none", "Nothing found for “{query}”."),
      };
      await show(data, help, ctx);
    },
    components: () => [{ id: "root", component: HELP_PANEL }],
    actions: {
      /** Shows a page (`{ topic }`), or the contents. */
      async open({ object, input, ctx }) {
        object.data.topic = input.topic ? String(input.topic) : null;
        object.data.query = "";
        await show(object.data, await gather(ctx.workspace), ctx);
      },
      async search({ object, input, ctx }) {
        object.data.query = String(input.query ?? "").slice(0, 200);
        await show(object.data, await gather(ctx.workspace), ctx);
      },
    },
  }),
];
