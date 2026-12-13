import { data } from "../../src/a2ui/messages.ts";
import { command } from "../../src/model/fragment.ts";
import { FileContent } from "../files/api.ts";
import { outline } from "./adapters.ts";
import { SaveMarkdown } from "./api.ts";

export const commands = () => [
  command(
    SaveMarkdown,
    async ({ workspace }, { uri, text }) => {
      const resource = workspace.resource(uri);
      await resource.require(FileContent).write(text);
      return [
        data("editor", "/outline", await outline(resource)),
        data("editor", "/status", `Saved ${uri}`),
      ];
    },
    "Save",
  ),
];
