import { command } from "@statewalker/core.kernel";
import { FileContent } from "../system.files/api.ts";
import { L10n } from "../system.l10n/api.ts";
import { outline } from "./adapters.ts";
import { ID as MARKDOWN, Outline, OutlineOf, SaveMarkdown } from "./api.ts";

export const commands = () => [
  command(
    OutlineOf,
    async ({ workspace }, { uri }) => workspace.resource(uri).require(Outline).headings(),
    "Outline",
  ),
  command(
    SaveMarkdown,
    async ({ workspace }, { uri, text }) => {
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
