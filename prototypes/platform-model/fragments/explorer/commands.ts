// The explorer: the projects of the workspace and their resources; "open" a resource in the best
// editor its MIME type has; "new note"; "mount" a project on one of the host's storages. It holds
// no data and knows no files: it resolves URIs in the workspace, lists through `ProjectFiles` and
// opens through the resource's "editor" view, which the markdown, image, pdf and files fragments
// contribute. Every reply is A2UI, sent to the page.
//
// Source: statewalker-platform apps/files/fragments/files/client/{commands,explorer,state}.ts.
// Simplified: a flat list per project instead of a tree, no selection, clipboard, rename, move,
// delete, upload or properties; the `editors` point is the "editor" view of the adapters.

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
} from "../../src/a2ui/messages.ts";
import { Editor } from "../../src/a2ui/views.ts";
import { type CommandScope, command } from "../../src/model/fragment.ts";
import { FileContent, type FilesSpec, ProjectFiles } from "../files/api.ts";
import { Mount, NewNote, OpenResource, ShowExplorer } from "./api.ts";

const describeStorage = ({ backend, root, handle }: FilesSpec) =>
  `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;

async function explorer({ workspace, runtime }: CommandScope) {
  const projects = [];
  for (const project of workspace.projects()) {
    const storage = project.require(ProjectFiles);
    let resources: { uri: string; name: string }[] = [];
    let error = "";
    try {
      resources = (await storage.list()).map((uri) => ({
        uri,
        name: uri.slice(`resource://${project.name}/`.length),
      }));
    } catch (e) {
      error = String((e as Error)?.message ?? e); // a local folder whose grant is gone, say
    }
    projects.push({
      name: `${project.name}  (${describeStorage(storage.spec)})`,
      error,
      resources,
    });
  }
  // Storages a name or folder path is enough for; a picked local folder needs the page (a user
  // gesture), which sends Mount itself (web/app.ts).
  const backends = runtime.backends().filter((b) => b !== "local");
  return surface(
    "explorer",
    [
      column("root", ["title", "projects", "divider", "new", "mount"]),
      text("title", `Workspace ${workspace.id}`, "h3"),
      list("projects", "project", "/projects"),
      column("project", ["project.head", "project.error", "project.resources"]),
      text("project.head", bind("name"), "h4"),
      text("project.error", bind("error"), "caption"),
      list("project.resources", "resource", "resources"),
      button("resource", bind("name"), OpenResource, { uri: bind("uri") }, "borderless"),
      divider("divider"),
      row("new", ["new.uri", "new.go"]),
      field("new.uri", "New note", bind("/newNote")),
      button("new.go", "Create", NewNote, { uri: bind("/newNote") }),
      row("mount", ["mount.name", "mount.root", ...backends.map((b) => `mount.${b}`)]),
      field("mount.name", "Project", bind("/mount/name")),
      field("mount.root", "Root (folder, OPFS name)", bind("/mount/root")),
      ...backends.map((b) =>
        button(`mount.${b}`, `Mount on ${b}`, Mount, {
          name: bind("/mount/name"),
          root: bind("/mount/root"),
          backend: b,
        }),
      ),
    ],
    { projects, newNote: "resource://notes/untitled.md", mount: { name: "", root: "" } },
  );
}

export const commands = () => [
  command(ShowExplorer, explorer, "Show the explorer"),

  command(
    OpenResource,
    async ({ workspace }, { uri }) => workspace.resource(uri).view(Editor).open(),
    "Open",
  ),

  command(
    NewNote,
    async (scope, { uri }) => {
      const resource = scope.workspace.resource(uri);
      const content = resource.require(FileContent);
      if (!(await content.exists()))
        await content.write(`# ${resource.path.replace(/\.md$/, "")}\n\n`);
      return [...(await explorer(scope)), ...(await resource.view(Editor).open())];
    },
    "New note",
  ),

  command(
    Mount,
    async (scope, { name, backend, root, handle }) => {
      if (!name) return [data("explorer", "/mount/name", "a project name, please")];
      scope.runtime.addProject({
        name,
        files: { backend, ...(root ? { root } : {}), ...(handle ? { handle } : {}) },
      });
      return explorer(scope);
    },
    "Mount a project",
  ),
];
