// The editors of a resource: every "editor" view a fragment provides for it (by MIME type or by
// name: `provide(…, { view: Editor, mime, extensions, title })`), best first. None is known here:
// the Markdown editor, the rich-text editor, the image and PDF viewers each declare themselves,
// and this fragment's text editor takes any file, last. Which one opens a file: an association
// (a setting), else for Markdown the setting "Markdown editor", else the best.

import type { Ctx, Provider, Resource, Workspace } from "@statewalker/core.sdk";
import { ResourceView, Settings, Views } from "@statewalker/core.sdk";
import { Editor, fileRef, Inline } from "@statewalker/core.sdk/a2ui";
import type { ViewRef } from "@statewalker/core.sdk/views";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { childUri } from "./addresses.js";
import { ID as FILES } from "./api.js";
import { Refusal, resourceAt } from "./failures.js";
import { FILE_LINK, RENDITION_VIEWER } from "./views.js";

/** "*.md=system.files/text-editor, image/*=org.statewalker.image/viewer": the editor of each pattern. */
export const ASSOCIATIONS = `${FILES}/associations`;
/** What a Markdown file opens in. */
export const MARKDOWN_EDITOR = `${FILES}/markdown-editor`;

/** The editors that take a resource, best first, one per provider id. */
export const editorsOf = (resource: Resource): Provider[] => [
  ...new Map(
    resource.registry
      .match(resource)
      .filter((p) => p.view === Editor.id)
      .map((p) => [p.id, p]),
  ).values(),
];

/** An editor's name as people say it: its provider's `title`, in the interface language (its
 * fragment's message `providers.<id>`); its id when it has none. */
export async function editorName(workspace: Workspace, editor: Provider): Promise<string> {
  const t = await workspace.require(L10n).translator(editor.source);
  return editor.title ? t(`providers.${editor.id}`, editor.title) : editor.id;
}

/** The editors of a resource, as a setting's choices. */
export const editorChoices = async (workspace: Workspace, resource: Resource) =>
  Promise.all(
    editorsOf(resource).map(async (e) => ({ value: e.id, label: await editorName(workspace, e) })),
  );

export const parseAssociations = (value: unknown) =>
  String(value ?? "")
    .split(",")
    .map((s) => s.split("=").map((x) => x.trim()))
    .filter((p): p is [string, string] => p.length === 2 && !!p[0] && !!p[1]);

/** The default editor of a resource: an association (a name glob, else a MIME type), else for
 * Markdown the setting "Markdown editor", else the best editor. A choice naming an editor that
 * does not take the file is passed over. */
export async function defaultEditor(workspace: Workspace, resource: Resource) {
  const editors = editorsOf(resource);
  const name = resource.path.split("/").pop() ?? "";
  const associations = parseAssociations(await workspace.require(Settings).get(ASSOCIATIONS));
  const matches = (pattern: string) =>
    pattern.startsWith("*.")
      ? name.endsWith(pattern.slice(1))
      : pattern === resource.mime ||
        (pattern.endsWith("/*") && resource.mime.startsWith(pattern.slice(0, -1)));
  const byName = associations.filter(([p]) => p.startsWith("*."));
  const byMime = associations.filter(([p]) => !p.startsWith("*."));
  for (const [pattern, editor] of [...byName, ...byMime])
    if (matches(pattern) && editors.some((e) => e.id === editor)) return editor;
  if (resource.mime === "text/markdown") {
    const chosen = await workspace.require(Settings).get(MARKDOWN_EDITOR);
    if (editors.some((e) => e.id === chosen)) return chosen as string;
  }
  return editors[0]?.id;
}

/** Brings an editor to the front where it was asked for: on the page the call came from, else on
 * its member's pages; on every page when nobody's (the runtime's own work). Each page keeps its own
 * tabs. */
function bringForward(ctx: Ctx, id: string) {
  const user = ctx.caller ? ctx.runtime.principal({ caller: ctx.caller }).user : undefined;
  ctx
    .get(Workbench)
    .focus(id, user ? { user, ...(ctx.page ? { page: ctx.page } : {}) } : undefined);
}

/** What a fragment opens a file in names it by `resource.uri`, the name as it is; the view then
 * reads that as an address, and "a#1.txt" would open, and be saved, as "a". So the ref names it by
 * its address. */
function addressed(resource: Resource, ref: ViewRef): ViewRef {
  const { uri } = resource;
  const address = childUri(resource.mount.root, resource.path);
  if (address === uri) return ref;
  const params = Object.entries(ref.params ?? {}).map(([k, v]) => [k, v === uri ? address : v]);
  return { ...ref, id: ref.id.replace(uri, () => address), params: Object.fromEntries(params) };
}

/** Opens `uri` in `editor` (else its default) and, unless `focus` is false, brings it to the
 * front; its surface id. One not the default is its own object (`editor:<uri>#<editor>`), beside
 * the default's. */
export async function openEditor(ctx: Ctx, uri: string, editor?: string, focus = true) {
  const { workspace } = ctx;
  const resource = resourceAt(workspace, uri);
  const chosen = editor ?? (await defaultEditor(workspace, resource));
  if (!chosen)
    throw new Refusal("no-editor", { uri, mime: resource.mime }, "No editor for {uri} ({mime})");
  if (!editorsOf(resource).some((e) => e.id === chosen))
    throw new Refusal("not-its-editor", { uri, editor: chosen }, "{editor} does not open {uri}");
  const ref = addressed(resource, await resource.view<ViewRef>(Editor).openWith(chosen));
  const isDefault = chosen === (await defaultEditor(workspace, resource));
  const id = await ctx.get(Views).open(isDefault ? ref : { ...ref, id: `${ref.id}#${chosen}` });
  if (focus) bringForward(ctx, id); // open before: its tab comes to the front
  return id;
}

/** The view that shows a file inside another view, only to read: what a fragment provides for it
 * (`Inline`), else its best editor with nothing to type in (a viewer: images, PDF, Office; one whose
 * client half can edit is told not to by the param `reading`), else its name, which opens it. */
export async function inlineRef(workspace: Workspace, uri: string): Promise<ViewRef> {
  const resource = resourceAt(workspace, uri);
  const { registry } = resource;
  if (registry.match(resource).some((p) => p.view === Inline.id))
    return addressed(resource, await resource.view<ViewRef>(Inline).open());
  for (const { id } of editorsOf(resource)) {
    const ref = await resource.view<ViewRef>(Editor).openWith(id);
    const type = registry.viewType(ref.type);
    if (type && !type.fields?.length)
      return addressed(
        resource,
        fileRef(ref.type, resource.uri, { ...ref.params, reading: "yes" }),
      );
  }
  return addressed(resource, fileRef(FILE_LINK, resource.uri));
}

/** Opens a view URI (`resource+<view>://…`) in the read-only rendition viewer, which reloads
 * when the view's file changes; its surface id, `editor:<view uri>`. */
export async function openRendition(ctx: Ctx, uri: string, focus = true) {
  const { workspace } = ctx;
  let view: unknown;
  try {
    view = workspace.resolve(uri);
  } catch {
    throw new Refusal("bad-uri", { uri }, "Not a resource URI of this workspace: {uri}");
  }
  if (!(view instanceof ResourceView))
    throw new Refusal("not-a-view", { uri }, "Not a view URI: {uri}");
  const id = await ctx.get(Views).open({
    id: `editor:${uri}`,
    type: RENDITION_VIEWER,
    params: { uri, source: view.resource.uri },
  });
  if (focus) bringForward(ctx, id);
  return id;
}

/** The ids of the open editors of `uri` and of everything under it. */
async function openEditorsOf(workspace: Workspace, uri: string) {
  const own = `editor:${uri}`;
  return (await workspace.require(Views).list()).filter(
    (id) => id === own || id.startsWith(`${own}#`) || id.startsWith(`${own}/`),
  );
}

/** Closes the views that only show `uri` or what is under it (`fileRef`), in other views too: a page
 * that still names it asks again, and is told that it is not there. */
async function closeShown(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  for (const id of await views.list()) {
    const shown = /^(?:slot:[0-9a-z]+:)?file:([^#]*)/.exec(id)?.[1];
    if (shown === uri || shown?.startsWith(`${uri}/`)) views.close(id);
  }
}

/** Closes the editors of `uri` and of everything under it, and the views that only show them. */
export async function closeEditors(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  for (const id of await openEditorsOf(workspace, uri)) views.close(id);
  await closeShown(workspace, uri);
}

/** The editors of a moved entry follow it: each opens again at the new URI, in the editor it was
 * open in, the tabs that showed it show that one, and the old one closes. */
export async function followEditors(workspace: Workspace, from: string, to: string) {
  const views = workspace.require(Views);
  await closeShown(workspace, from);
  for (const id of await openEditorsOf(workspace, from)) {
    const [old = "", kept] = id.slice("editor:".length).split("#");
    const resource = workspace.resource(old.replace(from, to));
    // a file of another type now may not open in it
    const named = editorsOf(resource).some((e) => e.id === kept) ? kept : undefined;
    const editor = named ?? (await defaultEditor(workspace, resource));
    const ref = editor
      ? await resource
          .view<ViewRef>(Editor)
          .openWith(editor)
          .catch(() => undefined)
      : undefined;
    if (ref) {
      const at = addressed(resource, ref);
      const moved = await views.open(named ? { ...at, id: `${at.id}#${named}` } : at);
      await workspace.require(Workbench).moved(id, moved);
    }
    views.close(id);
  }
}
