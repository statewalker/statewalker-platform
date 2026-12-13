import { data } from "../../src/a2ui/messages.ts";
import { command } from "../../src/model/fragment.ts";
import { FileContent, SaveFile } from "./api.ts";

export const commands = () => [
  command(
    SaveFile,
    async ({ workspace }, { uri, text }) => {
      await workspace.resource(uri).require(FileContent).write(text);
      return [data("editor", "/status", `Saved ${uri}`)];
    },
    "Save",
  ),
];
