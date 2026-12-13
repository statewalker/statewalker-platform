// The editor of last resort: any resource as plain text, below every other editor.

import type { A2uiMessage } from "../../src/a2ui/messages.ts";
import { bind, button, column, field, row, surface, text } from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { provide } from "../../src/model/fragment.ts";
import { adapterToken, type View } from "../../src/model/tokens.ts";
import { FileContent, SaveFile } from "./api.ts";

const TextEditor = adapterToken<View<A2uiMessage[]>>("files/text-editor");

export const views = () => [
  provide(TextEditor, {
    level: "resource",
    view: Editor,
    priority: -10,
    create: (resource) => ({
      open: async () =>
        surface(
          "editor",
          [
            column("root", ["title", "body", "actions", "status"]),
            text("title", bind("/title"), "h3"),
            field("body", "Text", bind("/text"), "longText"),
            row("actions", ["save"]),
            button("save", "Save", SaveFile, { uri: bind("/uri"), text: bind("/text") }, "primary"),
            text("status", bind("/status"), "caption"),
          ],
          {
            uri: resource.uri,
            title: `${resource.path} (${resource.mime})`,
            text: (await resource.require(FileContent).text()) ?? "",
            status: "",
          },
        ),
    }),
  }),
];
