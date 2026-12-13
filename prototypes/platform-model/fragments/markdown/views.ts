// Two views of a note: "html" (an article, themed by the fragment's setting) and "editor" (an
// A2UI surface: the text, a Save button, the outline). Source of the editor: statewalker-platform
// apps/files/fragments/markdown (a CodeMirror editor contributed to the files fragment's
// `editors` point); here the page draws a plain long text field.

import {
  type A2uiMessage,
  bind,
  button,
  column,
  divider,
  field,
  list,
  row,
  surface,
  text,
} from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { provide } from "../../src/model/fragment.ts";
import { adapterToken, type Rendition, type View } from "../../src/model/tokens.ts";
import { FileContent } from "../files/api.ts";
import { outline } from "./adapters.ts";
import { Html, RecentNotes, SaveMarkdown } from "./api.ts";
import type { Link } from "./server.ts";

const HtmlView = adapterToken<View<Rendition>>("markdown/html");
const EditorView = adapterToken<View<A2uiMessage[]>>("markdown/editor");

const toHtml = (md: string) =>
  md
    .split(/\n{2,}/)
    .map((block) => {
      const h = block.match(/^(#{1,6})\s+(.*)$/);
      return h ? `<h${h[1].length}>${h[2]}</h${h[1].length}>` : `<p>${block.trim()}</p>`;
    })
    .join("");

export const views = (f: Link) => [
  provide(HtmlView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Html,
    create: (resource) => ({
      open: async () => {
        const theme = await f.setting(resource.project, "theme");
        const html = await resource.memo("markdown/html", async () =>
          toHtml((await resource.require(FileContent).text()) ?? ""),
        );
        return { mime: "text/html", body: `<article class="theme-${theme}">${html}</article>` };
      },
    }),
  }),
  provide(EditorView, {
    level: "resource",
    mime: ["text/markdown"],
    view: Editor,
    create: (resource) => ({
      open: async () => {
        await resource.workspace.require(RecentNotes).opened(resource.uri);
        return surface(
          "editor",
          [
            column("root", [
              "title",
              "body",
              "actions",
              "status",
              "divider",
              "outline.title",
              "outline",
            ]),
            text("title", bind("/title"), "h3"),
            field("body", "Markdown", bind("/text"), "longText"),
            row("actions", ["save"]),
            button(
              "save",
              "Save",
              SaveMarkdown,
              { uri: bind("/uri"), text: bind("/text") },
              "primary",
            ),
            text("status", bind("/status"), "caption"),
            divider("divider"),
            text("outline.title", "Outline", "h4"),
            list("outline", "heading", "/outline"),
            text("heading", bind("label")),
          ],
          {
            uri: resource.uri,
            title: resource.path,
            text: (await resource.require(FileContent).text()) ?? "",
            status: "",
            outline: await outline(resource),
          },
        );
      },
    }),
  }),
];
