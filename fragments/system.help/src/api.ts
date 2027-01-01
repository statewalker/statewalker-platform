// The help fragment's public contract: the commands that open the Help window, on a page or on
// what the view in front needs. What a fragment adds to the help is the workbench's `HelpSource`
// (@statewalker/system.workbench/api), so a contributor needs nothing of this fragment.

import { declare, s } from "@statewalker/core.sdk/schema";

export const ID = "system.help";
const { command, key } = declare(ID);

/** The Help window: one per member (`params.user`), served to them alone. */
export const HELP_TYPE = key("view");
export const HELP_VIEW_PREFIX = "help-";
export const helpView = (user: string) => `${HELP_VIEW_PREFIX}${encodeURIComponent(user)}`;
/** The client half's component, which draws the view's data. */
export const HELP_PANEL = "HelpPanel";

const Shown = s.object({
  surfaceId: s.string({ description: "The Help window's view" }),
  topic: s.optional(s.string({ description: "The page it shows; none: the contents" })),
});

/** Opens the help: on a page, on its contents, or on a search. The window itself moves by it, not by
 * actions of its view: a member who may only read runs none. */
export const ShowHelp = command("show", {
  title: "Help",
  description: "The help, on a page or on a search",
  categories: ["Workspace"],
  tags: ["help"],
  access: "read",
  embed: "at-once",
  input: {
    topic: s.optional(
      s.string({ description: 'A page, "<fragment id>/<page>"; the contents when absent' }),
    ),
    query: s.optional(
      s.string({ description: "Words to search for, over what the window shows", maxLength: 200 }),
    ),
  },
  output: Shown,
  errors: {
    "no-topic": s.object({ topic: s.string() }, { description: 'No help page "{topic}"' }),
  },
});

/** Opens the help on the page about a view, or on its contents when no page explains it. */
export const ShowViewHelp = command("show-view", {
  title: "Help on This View",
  categories: ["Workspace"],
  tags: ["help"],
  access: "read",
  input: {
    view: s.optional(s.string({ description: "An open view's id; the contents when absent" })),
  },
  output: Shown,
});

const PageSchema = s.object({
  id: s.string({ description: 'The page, "<fragment id>/<page>"' }),
  title: s.string(),
  summary: s.string({ description: "Its first sentence" }),
});
/** Finds pages of the help, for agents and MCP clients, which have no Help window: what the window's
 * search finds, in the interface language. */
export const FindHelp = command("find", {
  title: "Help: Find a Page",
  description:
    "Finds the help pages that answer how something is done in this application. With no words, all of them.",
  categories: ["Workspace"],
  tags: ["help.read"],
  keywords: ["how", "manual", "documentation", "explain", "learn", "start", "guide"],
  access: "read",
  expose: ["agent", "mcp"],
  input: {
    query: s.optional(s.string({ description: "What to find, in a few words", maxLength: 200 })),
  },
  output: s.object({
    pages: s.array(PageSchema, { description: "The best first" }),
    terms: s.array(s.object({ term: s.string(), definition: s.string() }), {
      description: "The words of this application that were named",
    }),
  }),
});
/** Reads a page of the help. */
export const ReadHelp = command("read", {
  title: "Help: Read a Page",
  description: "Reads one page of this application's help, as Markdown.",
  categories: ["Workspace"],
  tags: ["help.read"],
  access: "read",
  expose: ["agent", "mcp"],
  input: { topic: s.string({ description: "The page's id, as it was found" }) },
  output: s.object({
    id: s.string(),
    title: s.string(),
    text: s.string({ description: "Markdown; a link `help:<id>` is another page" }),
    commands: s.array(s.string(), { description: "The ids of the commands it explains" }),
    related: s.array(PageSchema),
  }),
  errors: {
    "no-topic": s.object({ topic: s.string() }, { description: 'No help page "{topic}"' }),
  },
});
