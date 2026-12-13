// What the explorer's commands do to files, over `ProjectFiles` (a real FilesApi per project):
// locating a URI, free names, copying and moving entries within a project or across projects
// (streamed), and keeping the open editors in step with a move or a delete.
//
// Source: statewalker-platform apps/files fragments/files/client/commands.ts (copy-to, move-to,
// clashes, free names, a folder never into itself, open tabs following) and packages/files.core
// (the composite's cross-mount copy). Simplified: one dialog per clash (no "apply to all").

import type { FilesApi } from "@statewalker/webrun-files";
import { Editor } from "../../src/a2ui/views.ts";
import { Views } from "../../src/model/runtime-api.ts";
import type { Resource, Workspace } from "../../src/model/workspace.ts";
import { ProjectFiles } from "../files/api.ts";
import { L10n } from "../l10n/api.ts";
import { Workbench } from "../workbench/api.ts";
import { EXPLORER, type OnClash } from "./api.ts";

export interface Located {
  uri: string;
  resource: Resource;
  files: FilesApi;
  /** "/" for a project's root, else "/docs/a.md". */
  path: string;
  /** The last segment, or the project's name for its root. */
  name: string;
}

/** A resource URI's project, FilesApi and path. A trailing slash is dropped. */
export function locate(workspace: Workspace, uri: string): Located {
  const resource = workspace.resource(uri.replace(/\/+$/, ""));
  return {
    uri: resource.path ? resource.uri : resource.project.root,
    resource,
    files: resource.project.require(ProjectFiles).files,
    path: `/${resource.path}`,
    name: resource.path.split("/").pop() || resource.project.name,
  };
}

export const isRoot = (l: Located) => l.path === "/";
export const parentUri = (uri: string) => uri.replace(/\/+$/, "").replace(/\/[^/]*$/, "");
export const childUri = (folder: string, name: string) => `${folder.replace(/\/+$/, "")}/${name}`;
export const within = (uri: string, folder: string) =>
  uri === folder || uri.startsWith(`${folder}/`);
export const nameOf = (uri: string) => uri.replace(/\/+$/, "").split("/").pop() ?? "";

export async function kindOf(l: Located): Promise<"file" | "directory" | undefined> {
  if (isRoot(l)) return "directory";
  return (await l.files.stats(l.path))?.kind;
}

/** `name`, else "name copy", "name copy 2", … : the first not taken in `folder`. */
export async function freeName(workspace: Workspace, folder: string, name: string) {
  const dot = name.lastIndexOf(".");
  const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
  for (let i = 0; ; i++) {
    const candidate = i === 0 ? name : `${base} copy${i > 1 ? ` ${i}` : ""}${ext}`;
    const { files, path } = locate(workspace, childUri(folder, candidate));
    if (!(await files.exists(path))) return candidate;
  }
}

/** The ids of the open editors of `uri` and of everything under it. */
async function editorsOf(workspace: Workspace, uri: string) {
  const own = `editor:${uri}`;
  return (await workspace.require(Views).list()).filter(
    (id) => id === own || id.startsWith(`${own}#`) || id.startsWith(`${own}/`),
  );
}

/** Closes the editors of `uri` and of everything under it. */
export async function closeEditors(workspace: Workspace, uri: string) {
  const views = workspace.require(Views);
  for (const id of await editorsOf(workspace, uri)) views.close(id);
}

/** The editors of a moved entry follow it: each closes and opens again at the new URI. */
export async function followEditors(workspace: Workspace, from: string, to: string) {
  const views = workspace.require(Views);
  for (const id of await editorsOf(workspace, from)) {
    views.close(id);
    const moved = id.slice("editor:".length).replace(from, to).replace(/#.*$/, "");
    const ref = await workspace
      .resource(moved)
      .view(Editor)
      .open()
      .catch(() => undefined);
    if (ref) await views.open(ref);
  }
}

/** Every file and folder under a folder, deepest last (folders before their files). */
async function* walk(files: FilesApi, path: string) {
  for await (const e of files.list(path, { recursive: true })) yield e;
}

/** Copies an entry to another FilesApi (or the same one, where its own `copy` is used). */
async function copyEntry(from: Located, to: Located, kind: "file" | "directory") {
  if (from.files === to.files) {
    if (!(await from.files.copy(from.path, to.path)))
      throw new Error(`Cannot copy ${from.uri} to ${to.uri}`);
    return;
  }
  if (kind === "file") {
    await to.files.write(to.path, from.files.read(from.path));
    return;
  }
  await to.files.mkdir(to.path);
  for await (const e of walk(from.files, from.path)) {
    const target = `${to.path}${e.path.slice(from.path === "/" ? 0 : from.path.length)}`;
    if (e.kind === "directory") await to.files.mkdir(target);
    else await to.files.write(target, from.files.read(e.path));
  }
}

/**
 * Copies or moves each entry of `from` into the folder `to`. Returns the URIs written. A name
 * taken in `to` is `onClash`'s, or asked; a copy into its own folder takes a free name; a move
 * into its own folder does nothing; a folder never goes into itself.
 */
export async function transfer(
  workspace: Workspace,
  sources: string[],
  to: string,
  move: boolean,
  onClash?: OnClash,
): Promise<string[]> {
  const t = await workspace.require(L10n).translator(EXPLORER);
  const folder = locate(workspace, to);
  if ((await kindOf(folder)) !== "directory")
    throw new Error(t("error.notFolder", "{uri} is not a folder", { uri: to }));
  const done: string[] = [];
  for (const uri of sources) {
    const from = locate(workspace, uri);
    if (isRoot(from)) throw new Error(`${from.uri} is a project's root`);
    const kind = await kindOf(from);
    if (!kind) throw new Error(`No ${from.uri}`);
    const sameProject = from.resource.project === folder.resource.project;
    if (kind === "directory" && sameProject && `${folder.path}/`.startsWith(`${from.path}/`))
      throw new Error(
        t("error.intoItself", "Cannot put {name} inside itself", { name: from.name }),
      );
    let name = from.name;
    if (parentUri(from.uri) === folder.uri) {
      if (move) continue;
      name = await freeName(workspace, folder.uri, name);
    }
    let target = locate(workspace, childUri(folder.uri, name));
    if (await target.files.exists(target.path)) {
      const choice =
        onClash ??
        ((
          await workspace.require(Workbench).ask({
            title: t("clash.title", '"{name}" exists', { name }),
            message: t(
              "clash.message",
              '{folder} already has "{name}". Replace it, keep both, or skip {uri}?',
              { folder: folder.uri, name, uri: from.uri },
            ),
            choices: [
              { id: "replace", label: t("clash.replace", "Replace"), variant: "destructive" },
              { id: "keep", label: t("clash.keep", "Keep Both"), variant: "primary" },
              { id: "skip", label: t("clash.skip", "Skip") },
            ],
          })
        ).choice as OnClash | "cancel");
      if (choice === "skip" || choice === "cancel") continue;
      if (choice === "keep")
        target = locate(
          workspace,
          childUri(folder.uri, await freeName(workspace, folder.uri, name)),
        );
      else {
        await target.files.remove(target.path);
        await closeEditors(workspace, target.uri);
      }
    }
    if (move && sameProject) {
      if (!(await from.files.move(from.path, target.path)))
        throw new Error(`Cannot move ${from.uri} to ${target.uri}`);
    } else {
      await copyEntry(from, target, kind);
      if (move) await from.files.remove(from.path);
    }
    if (move) await followEditors(workspace, from.uri, target.uri);
    from.resource.changed();
    target.resource.changed();
    done.push(target.uri);
  }
  return done;
}
