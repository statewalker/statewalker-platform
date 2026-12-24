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
  access: "read",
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
  access: "read",
  input: {
    view: s.optional(s.string({ description: "An open view's id; the contents when absent" })),
  },
  output: Shown,
});
