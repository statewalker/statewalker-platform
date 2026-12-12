// PROTOTYPE fragment: markdown. Pure views over another fragment's content: its adapters read
// "files/content" in the runtime's process, so its own instance wakes only for its own data
// (the recently opened list). Source of the pattern: do-active-runtime's markdown fragment.
import { defineFragment } from "../src/fragment.js";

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
        headings: () =>
          resource.memo("markdown/outline", async () => {
            const md = (await resource.require("files/content").read()) ?? "";
            return [...md.matchAll(/^(#{1,6})\s+(.*)$/gm)].map((m) => ({ level: m[1].length, text: m[2] }));
          }),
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
      id: "markdown/recent",
      level: "workspace",
      create: (_ws, f) => ({ list: () => f.call("recent"), opened: (uri) => f.call("opened", uri) }),
    },
  ],
});
