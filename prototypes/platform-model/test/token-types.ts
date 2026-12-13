// Compile-time checks of the typed tokens, run by `tsc --noEmit` (not by Vitest): every line
// under `@ts-expect-error` must fail to compile, or tsc reports the directive as unused.

import { FileContent, SaveFile } from "../fragments/files/api.ts";
import { Html } from "../fragments/markdown/api.ts";
import { button, data } from "../src/a2ui/messages.ts";
import { Editor } from "../src/a2ui/views.ts";
import { command, defineFragment, defineServer, provide } from "../src/model/fragment.ts";
import { adapterToken, type View } from "../src/model/tokens.ts";
import type { Resource } from "../src/model/workspace.ts";

declare const resource: Resource;

// A lookup returns the token's type.
const content: FileContent = resource.require(FileContent);
// @ts-expect-error a FileContent has no `read` (it is `text`)
content.read();

// A provider must create what its token promises.
provide(FileContent, {
  level: "resource",
  // @ts-expect-error a string is not a FileContent
  create: () => "not a FileContent",
});

// A view provider's result must match its view token: an "editor" opens to A2UI messages.
const HtmlLike = adapterToken<View<{ mime: string; body: unknown }>>("x/html");
provide(HtmlLike, { level: "resource", view: Html, create: () => undefined });
// @ts-expect-error an html rendition is not an editor surface
provide(HtmlLike, { level: "resource", view: Editor, create: () => undefined });

// A command gets its token's arguments and must reply with its result.
command(SaveFile, async (_scope, { uri, text }) => [data("editor", "/status", `${uri}: ${text}`)]);
// @ts-expect-error SaveFile has no `path` argument
command(SaveFile, async (_scope, { path }) => [path]);

// A button's context is checked against the command's arguments (literals or bindings).
button("b", "Save", SaveFile, { uri: "resource://p/a.md", text: { "@path": "/text" } });
// @ts-expect-error `text` is missing
button("b", "Save", SaveFile, { uri: "resource://p/a.md" });

// `f.server` has the server methods' parameters; `f.setting` the fragment's own keys.
defineFragment({
  id: "x",
  version: "1",
  settings: { theme: "plain" },
  server: defineServer({ echo: (_ctx, text: string) => text }),
  contributes: (f) => {
    void f.server.echo("hi");
    // @ts-expect-error echo takes a string
    void f.server.echo(42);
    void f.setting(resource, "theme");
    // @ts-expect-error not a setting of this fragment
    void f.setting(resource, "colour");
    return [];
  },
});
