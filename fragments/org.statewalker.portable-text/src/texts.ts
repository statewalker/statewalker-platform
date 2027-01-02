// The texts the editor's page half draws (client/i18n.ts), which has no translator of its own: the
// view sends it those of the interface language. The names of the tools are the workbench's, as its
// menus have them: one name for one thing.

import type { Ctx } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";

export const TEXTS: Readonly<Record<string, string>> = {
  "block.add": "Add a block below",
  "block.menu": "Drag to move, click for more",
  "block.turn": "Turn into",
  "block.actions": "Block",
  "block.hint": "Write, or type / to insert",
  "bar.label": "Text",
  "callout.kind": "Change the kind of block",
  "cells.pin": "Keep the code in view",
  "cells.unpin": "Show the code only while it is edited",
  "cells.hidden": "Hide the result",
  "cells.hide": "Hide code",
  "cells.show": "Show code",
  "cells.nowhere": "This site has no separate address to run cells on, so they don't run here",
  "cells.running": "The note's cells",
  "cells.run": "Run the cells of this note",
  "cells.result": "Result",
  "links.new": "New note",
  "task.done": "Done",
  "task.todo": "To do",
  "code.language": "Language",
  "code.label": "code",
  "code.code": "Code",
  "schema.block.html": "HTML",
  "schema.block.source": "Markdown",
  "schema.block.properties": "Properties",
  "properties.empty": "Empty",
  "properties.remove-item": "Remove {item}",
  "properties.new": "New property",
  "properties.name": "Property name",
  "properties.remove": "Remove {key}",
  "property.title": "Title",
  "property.address": "Address",
  "property.read": "Read on",
  "property.added": "Added on",
  "property.sources": "Sources",
  "property.when-files-change": "When files change",
  "embed.missing": "Not found",
  "embed.more": "There is more in this note",
  "suggest.links": "Notes and files",
  "suggest.pictures": "Pictures and notes",
  "suggest.blocks": "Blocks",
  "suggest.words": "Links and pictures",
  "suggest.link": "Link to a note",
  "suggest.picture": "Picture or note",
  "link.address": "Link",
  "link.placeholder": "A note, a file or a web address",
  "link.remove": "Remove link",
  "link.missing": "{name} isn't there yet",
  "link.create": "Create note",
  "table.delete": "Delete table",
};

/** The tools the page half names itself, in the menu of a block and after a `/`. */
export const TOOLS = [
  ...["paragraph", "heading-1", "heading-2", "heading-3", "heading-4", "heading-5", "heading-6"],
  ...[
    "bulleted-list",
    "numbered-list",
    "task-list",
    "quote",
    "code-block",
    "table",
    "cell",
    "rule",
  ],
  ...["note", "tip", "important", "warning", "caution"],
  ...["bold", "italic", "strikethrough", "code", "link"],
  ...["move-up", "move-down", "duplicate", "delete-block"],
] as const;

/** Those that are not the English inline at their use, as JSON: a component's props are texts. */
export async function pageTexts(ctx: Ctx): Promise<string> {
  const found: Record<string, string> = {};
  for (const [key, english] of Object.entries(TEXTS)) {
    const text = await ctx.t(key, english);
    if (text !== english) found[key] = text;
  }
  const workbench = await ctx.get(L10n).translator("system.workbench");
  for (const tool of TOOLS) {
    const text = workbench(`page.tools.${tool}`, "");
    if (text) found[`tools.${tool}`] = text;
  }
  return JSON.stringify(found);
}
