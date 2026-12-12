// PROTOTYPE fragment: markdown. Pure views over another fragment's content: its adapters read
// "files/content" in the runtime's process, so its own instance wakes only for its own data
// (the recently opened list). Source of the pattern: do-active-runtime's markdown fragment.
// Its "editor" view is an A2UI surface (the text, a Save button, the outline); "markdown/save"
// writes through files/content and sends back the new outline. Source of the editor:
// statewalker-platform apps/files/fragments/markdown (a CodeMirror editor contributed to the
// files fragment's `editors` point); here the page draws a plain long text field.
import {
  bind,
  button,
  column,
  data,
  divider,
  field,
  list,
  row,
  surface,
  text,
} from "../src/a2ui.js";
import { defineFragment } from "../src/fragment.js";

const outline = (resource) =>
  resource.memo("markdown/outline", async () => {
    const md = (await resource.require("files/content").read()) ?? "";
    return [...md.matchAll(/^(#{1,6})\s+(.*)$/gm)].map((m) => ({
      level: m[1].length,
      text: m[2],
      label: `${"  ".repeat(m[1].length - 1)}${m[2]}`,
    }));
  });

const toHtml = (md) =>
  md
    .split(/\n{2,}/)
    .map((block) => {
      const h = block.match(/^(#{1,6})\s+(.*)$/);
      return h ? `<h${h[1].length}>${h[2]}</h${h[1].length}>` : `<p>${block.trim()}</p>`;
    })
    .join("");

export default defineFragment({
  id: "org.example.markdown",
  version: "1.0.0",
  title: "Markdown",
  settings: { theme: "plain" },

  server: {
    opened: ({ kv }, uri) => {
      const recent = [uri, ...(kv.get("recent") ?? []).filter((u) => u !== uri)].slice(0, 5);
      kv.put("recent", recent);
      return recent;
    },
    recent: ({ kv }) => kv.get("recent") ?? [],
  },

  adapters: [
    {
      id: "markdown/outline",
      level: "resource",
      mime: ["text/markdown"],
      create: (resource) => ({
        headings: async () => (await outline(resource)).map(({ level, text }) => ({ level, text })),
      }),
    },
    {
      id: "markdown/html",
      level: "resource",
      mime: ["text/markdown"],
      view: "html",
      create: (resource, f) => ({
        open: async () => {
          const theme = await f.setting(resource.project, "theme");
          const html = await resource.memo("markdown/html", async () =>
            toHtml((await resource.require("files/content").read()) ?? ""),
          );
          return { mime: "text/html", body: `<article class="theme-${theme}">${html}</article>` };
        },
      }),
    },
    {
      id: "markdown/editor",
      level: "resource",
      mime: ["text/markdown"],
      view: "editor",
      create: (resource) => ({
        open: async () => {
          await resource.workspace.require("markdown/recent").opened(resource.uri);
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
                "markdown/save",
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
              text: (await resource.require("files/content").read()) ?? "",
              status: "",
              outline: await outline(resource),
            },
          );
        },
      }),
    },
    {
      id: "markdown/recent",
      level: "workspace",
      create: (_ws, f) => ({
        list: () => f.call("recent"),
        opened: (uri) => f.call("opened", uri),
      }),
    },
  ],

  commands: {
    "markdown/save": {
      title: "Save",
      run: async ({ workspace }, { uri, text: md }) => {
        const resource = workspace.resolve(uri);
        await resource.require("files/content").write(md);
        return [
          data("editor", "/outline", await outline(resource)),
          data("editor", "/status", `Saved ${uri}`),
        ];
      },
    },
  },
});
