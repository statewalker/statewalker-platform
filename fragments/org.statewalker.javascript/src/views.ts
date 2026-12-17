// The views of a JavaScript or TypeScript file, each made from another through the view context
// (a chain): text (the files fragment) -> ast -> javascript, minified, markdown. Every one is
// cached by the kernel: it depends on the file alone.

import type { Rendition, View } from "@statewalker/core.kernel";
import { adapterToken, provide } from "@statewalker/core.kernel";
import { Text } from "@statewalker/system.files/api";
import { AstView, ID, JavaScriptView, MarkdownView, MinifiedView, type SyntaxNode } from "./api.js";
import { declarations, minify, parse, stripTypes } from "./syntax.js";

const SOURCES = ["text/typescript", "text/javascript"];
const EXTENSIONS = [".ts", ".mts", ".cts", ".js", ".mjs", ".cjs"];

type Of<T> = Rendition & { body: T };
const Ast = adapterToken<View<Of<SyntaxNode>>>(`${ID}/ast`);
const JavaScript = adapterToken<View<Of<string>>>(`${ID}/javascript`);
const Minified = adapterToken<View<Of<string>>>(`${ID}/minified`);
const Markdown = adapterToken<View<Of<string>>>(`${ID}/markdown`);

const on = { level: "resource", mime: SOURCES, extensions: EXTENSIONS, cache: true } as const;

export const views = () => [
  provide(Ast, {
    ...on,
    view: AstView,
    create: () => ({
      open: async (_params, views) => ({
        mime: "application/vnd.lezer.tree+json",
        body: parse((await views.open(Text)).body),
      }),
    }),
  }),
  provide(JavaScript, {
    ...on,
    view: JavaScriptView,
    create: () => ({
      open: async (_params, views) => {
        const [text, ast] = await Promise.all([views.open(Text), views.open(AstView)]);
        return { mime: "text/javascript", body: stripTypes(text.body, ast.body) };
      },
    }),
  }),
  provide(Minified, {
    ...on,
    view: MinifiedView,
    create: () => ({
      open: async (_params, views) => {
        const [text, ast] = await Promise.all([views.open(Text), views.open(AstView)]);
        return { mime: "text/javascript", body: minify(text.body, ast.body) };
      },
    }),
  }),
  provide(Markdown, {
    ...on,
    view: MarkdownView,
    create: (resource) => ({
      open: async (_params, views) => {
        const [text, ast] = await Promise.all([views.open(Text), views.open(AstView)]);
        const items = declarations(text.body, ast.body).map(
          (d) => `- \`${d.kind} ${d.name}\`${d.doc ? ` — ${d.doc}` : ""}`,
        );
        const name = resource.path.split("/").pop();
        const body = [
          `# ${name}`,
          "",
          "## Declarations",
          "",
          ...(items.length ? items : ["(none)"]),
          "",
          "## Source",
          "",
          `\`\`\`${resource.path.endsWith("ts") ? "ts" : "js"}`,
          text.body.replace(/\n$/, ""),
          "```",
          "",
        ].join("\n");
        return { mime: "text/markdown", body };
      },
    }),
  }),
];
