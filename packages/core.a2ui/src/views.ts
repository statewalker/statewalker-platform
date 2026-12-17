// PROTOTYPE: the views every UI fragment agrees on. "editor": what a resource opens in, chosen per
// MIME type (markdown, image, pdf; files as the fallback). It opens to a view object's ref: the
// runtime publishes that object (src/views), and every connection gets its surface.

import { viewToken } from "@statewalker/core.kernel";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { act, row, text } from "./messages.js";
import type { Bound, Component } from "./types.js";

export const Editor = viewToken<ViewRef>("editor");

/** The ref of resource `uri`'s editor object, of view type `type`: one editor per resource, its
 * surface id `editor:<uri>`, shared by every connection. */
export const editorRef = (type: string, uri: string): ViewRef => ({
  id: `editor:${uri}`,
  type,
  params: { uri },
});

/** An editor watches its own resource: a write from anywhere reloads it. */
export const watchesOwn = (object: { params: { uri?: string } }, uri: string) =>
  object.params.uri === uri;

/** The head every editor surface starts with: its title and a Close button (the "close" action
 * every view object has). Ids `head`, `head.title`, `head.close`. */
export const editorHead = (title: Bound<string>): Component[] => [
  row("head", ["head.title", "head.close"], { justify: "spaceBetween" }),
  text("head.title", title, "h3"),
  ...act("head.close", "Close", "close", {}, "borderless"),
];
