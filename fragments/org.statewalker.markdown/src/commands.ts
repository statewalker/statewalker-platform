import { Access, command } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { outline } from "./adapters.js";
import { Outline, OutlineOf, RecentNotes, RecentOf, SaveMarkdown } from "./api.js";

export const commands = () => [
  command(RecentOf, async (ctx) => ctx.get(RecentNotes).list()),
  command(OutlineOf, async ({ workspace }, { uri }) =>
    workspace.resource(uri).require(Outline).headings(),
  ),
  command(SaveMarkdown, async (ctx, { uri, text }) => {
    ctx.get(Access).assert(uri, "write", ctx);
    const resource = ctx.workspace.resource(uri);
    await resource.require(FileContent).write(text);
    return {
      outline: await outline(resource),
      status: await ctx.t("editor.saved", "Saved {uri}", { uri }),
    };
  }),
];
