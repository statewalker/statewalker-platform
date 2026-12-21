// The editors of a resource: every "editor" view a fragment provides for it (by MIME type or by
// name: `provide(…, { view: Editor, mime, extensions, title })`), best first. None is known here:
// the Markdown editor, the rich-text editor, the image and PDF viewers each declare themselves,
// and this fragment's text editor takes any file, last. Which one opens a file: an association
// (a setting), else for Markdown the setting "Markdown editor", else the best.

import type { Ctx, Provider, Resource, Workspace } from "@statewalker/core.kernel";
import { ResourceView, Settings, Views } from "@statewalker/core.kernel";
import { Editor } from "@statewalker/core.kernel/a2ui";
import type { ViewRef } from "@statewalker/core.kernel/views";
import { L10n } from "@statewalker/system.l10n/api";
import { Workbench } from "@statewalker/system.workbench/api";
import { ID as FILES } from "./api.js";
import { Refusal, resourceAt } from "./failures.js";
import { RENDITION_VIEWER } from "./views.js";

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

/** Opens `uri` in `editor` (else its default) and brings it to the front; its surface id. One
 * not the default is its own object (`editor:<uri>#<editor>`), beside the default's. */
export async function openEditor(ctx: Ctx, uri: string, editor?: string) {
  const { workspace } = ctx;
  const resource = resourceAt(workspace, uri);
  const chosen = editor ?? (await defaultEditor(workspace, resource));
  if (!chosen)
    throw new Refusal("no-editor", { uri, mime: resource.mime }, "No editor for {uri} ({mime})");
  if (!editorsOf(resource).some((e) => e.id === chosen))
    throw new Refusal("not-its-editor", { uri, editor: chosen }, "{editor} does not open {uri}");
  const ref = await resource.view<ViewRef>(Editor).openWith(chosen);
  const isDefault = chosen === (await defaultEditor(workspace, resource));
  const id = await ctx.get(Views).open(isDefault ? ref : { ...ref, id: `${ref.id}#${chosen}` });
  ctx.get(Workbench).focus(id); // open before: its tab comes to the front
  return id;
}

/** Opens a view URI (`resource+<view>://…`) in the read-only rendition viewer, which reloads
 * when the view's file changes; its surface id, `editor:<view uri>`. */
export async function openRendition(ctx: Ctx, uri: string) {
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
  ctx.get(Workbench).focus(id);
  return id;
}
