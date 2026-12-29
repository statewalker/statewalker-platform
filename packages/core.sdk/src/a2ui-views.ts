// PROTOTYPE: the views every UI fragment agrees on. "editor": what a resource opens in, chosen per
// MIME type (markdown, image, pdf; files as the fallback). It opens to a view object's ref: the
// runtime publishes that object (src/views), and every connection gets its surface.

import { conflictBanner } from "@statewalker/webrun-views/declarative";
import { bind } from "./a2ui-messages.js";
import type { Bound, Component } from "./a2ui-types.js";
import { viewToken } from "./index.js";
import type { ViewRef } from "./views.js";

export const Editor = viewToken<ViewRef>("editor");

/** A file shown inside another view, only to read (`system.files/show-file`): the view object of
 * `fileRef`. A file with none is shown by its best editor that has nothing to type in. */
export const Inline = viewToken<ViewRef>("inline");

/** The ref of file `uri` shown to read, by view type `type`; `params` say which part of it. */
export const fileRef = (
  type: string,
  uri: string,
  params: Record<string, string> = {},
): ViewRef => ({
  id: `file:${uri}`,
  type,
  params: { uri, ...params },
});

/** The ref of resource `uri`'s editor object, of view type `type`: one editor per resource, its
 * surface id `editor:<uri>`, shared by every connection. */
export const editorRef = (type: string, uri: string): ViewRef => ({
  id: `editor:${uri}`,
  type,
  params: { uri },
});

/** An editor watches its own resource: a write from anywhere reloads it. A change names the file as
 * it is; the editor's address has what a URI would read otherwise ("a #1.md") escaped. */
export const watchesOwn = (object: { params: { uri?: string } }, uri: string) =>
  object.params.uri === uri || object.params.uri === uri.replace(/[%#?]/g, encodeURIComponent);

/** The head every editor surface starts with: its title, which the page draws where no tab says it
 * (the editor shown in another view) and tells a screen reader anywhere. Id `head`. */
export const editorHead = (title: Bound<string>): Component[] => [
  { id: "head", component: "EditorHead", text: title },
];

/** The conflict an editor shows when its file changed elsewhere while typing was not yet saved
 * (statewalker-root#906): autosave stops, and a banner, drawn only then, offers "Keep mine" (the
 * typing is saved over the change) and "Take theirs" (the typing is dropped). Its texts are the
 * editor's `/labels/conflict`, `/labels/keepMine` and `/labels/takeTheirs`. Id `conflict`: put it
 * among the editor's children. */
export const editorConflict = (): Component[] =>
  conflictBanner("conflict", {
    message: bind("/labels/conflict"),
    keep: bind("/labels/keepMine"),
    take: bind("/labels/takeTheirs"),
  }) as Component[];
