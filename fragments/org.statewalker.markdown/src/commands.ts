import { Access, command } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { L10n } from "@statewalker/system.l10n/api";
import { outline } from "./adapters.js";
import { ID as MARKDOWN, Outline, OutlineOf, RecentOf, SaveMarkdown } from "./api.js";
import type { Link } from "./server.js";

export const commands = (f: Link) => [
  command(RecentOf, async (scope) => f.for(scope.caller).server.recent(), "Recent notes"),
  command(
    OutlineOf,
    async ({ workspace }, { uri }) => workspace.resource(uri).require(Outline).headings(),
    "Outline",
  ),
  command(
    SaveMarkdown,
    async ({ workspace, caller }, { uri, text }) => {
      workspace.require(Access).assert(uri, "write", { caller });
      const resource = workspace.resource(uri);
      await resource.require(FileContent).write(text);
      const t = await workspace.require(L10n).translator(MARKDOWN);
      return {
        outline: await outline(resource),
        status: t("editor.saved", "Saved {uri}", { uri }),
      };
    },
    "Save",
  ),
];
