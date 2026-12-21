// Compile-time checks of the typed tokens, run by `tsc --noEmit` (not by Vitest): every line
// under `@ts-expect-error` must fail to compile, or tsc reports the directive as unused.

import type { Resource } from "@statewalker/core.kernel";
import {
  adapter,
  adapterToken,
  command,
  defineFragment,
  defineServer,
  provide,
  type View,
} from "@statewalker/core.kernel";
import { button, Editor } from "@statewalker/core.kernel/a2ui";
import { Html } from "@statewalker/fragment.markdown/api";
import { FileContent, SaveFile } from "@statewalker/system.files/api";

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

// A view provider's result must match its view token: an "editor" opens to a view object's ref.
const HtmlLike = adapterToken<View<{ mime: string; body: unknown }>>("x/html");
provide(HtmlLike, { level: "resource", view: Html, create: () => undefined });
// @ts-expect-error an html rendition is not an editor surface
provide(HtmlLike, { level: "resource", view: Editor, create: () => undefined });

// A command gets its token's arguments and must reply with its result.
command(SaveFile, async (_scope, { uri, text }) => `${uri}: ${text}`);
// @ts-expect-error SaveFile has no `path` argument
command(SaveFile, async (_scope, { path }) => path);

// A button's context is checked against the command's arguments (literals or bindings).
button("b", "Save", SaveFile, { uri: "resource://p/a.md", text: { "@path": "/text" } });
// @ts-expect-error `text` is missing
button("b", "Save", SaveFile, { uri: "resource://p/a.md" });

// An adapter's `f.server` has the server methods' parameters; `f.setting` the fragment's own keys.
const echoServer = defineServer({ echo: (_ctx, text: string) => text });
const Echo = adapterToken<{ echo(text: string): Promise<string> }>("x/echo");
defineFragment({
  id: "x",
  settings: { theme: "plain" },
  server: echoServer,
  contributes: [
    adapter<{ echo(text: string): Promise<string> }, typeof echoServer, { theme: string }>(
      Echo,
      (f) => {
        void f.server.echo("hi");
        // @ts-expect-error echo takes a string
        void f.server.echo(42);
        void f.setting("theme");
        // @ts-expect-error not a setting of this fragment
        void f.setting("colour");
        return { echo: (text) => f.server.echo(text) };
      },
    ),
  ],
});
