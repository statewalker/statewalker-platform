// PROTOTYPE fragment: explorer. A subset of apps/files' Files Explorer, as a fragment of its own:
// the projects of the workspace and their resources, "open" a resource in the best editor its MIME
// type has, "new note", and "mount" a project on one of the host's storages. It holds no data and
// knows no files: it resolves URIs in the workspace, lists through `files/folder` and opens through
// the resource's "editor" view (resource+editor://…), which the markdown, image and files
// fragments contribute. Every reply is A2UI, sent to the page.
//
// Source: statewalker-platform apps/files/fragments/files/client/{commands,explorer,state}.ts (the
// explorer, its open / new-file / mount commands, editors chosen by MIME type from the `editors`
// point). Simplified: a flat list per project instead of a tree, no selection, clipboard, rename,
// move, delete, upload or properties; the `editors` point is the "editor" view of the adapters.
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
} from "../src/a2ui.js";
import { defineFragment } from "../src/fragment.js";

const describeStorage = ({ backend, root, handle }) =>
  `${backend}${root || handle ? `: ${root ?? handle}` : ""}`;

async function explorer({ workspace, runtime }) {
  const projects = [];
  for (const project of workspace.projects()) {
    const folder = project.require("files/folder");
    let resources = [];
    let error = "";
    try {
      resources = (await folder.list()).map((uri) => ({
        uri,
        name: uri.slice(`resource://${project.name}/`.length),
      }));
    } catch (e) {
      error = String(e?.message ?? e); // a local folder whose grant is gone, say
    }
    projects.push({
      name: project.name,
      storage: describeStorage(folder.storage()),
      error,
      resources,
    });
  }
  // Storages a name or folder path is enough for; a picked local folder needs the page (a user
  // gesture), which sends explorer/mount itself (web/app.js).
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
      button("resource", bind("name"), "explorer/open", { uri: bind("uri") }, "borderless"),
      divider("divider"),
      row("new", ["new.uri", "new.go"]),
      field("new.uri", "New note", bind("/newNote")),
      button("new.go", "Create", "explorer/new-note", { uri: bind("/newNote") }),
      row("mount", ["mount.name", "mount.root", ...backends.map((b) => `mount.${b}`)]),
      field("mount.name", "Project", bind("/mount/name")),
      field("mount.root", "Root (folder, OPFS name)", bind("/mount/root")),
      ...backends.map((b) =>
        button(`mount.${b}`, `Mount on ${b}`, "explorer/mount", {
          name: bind("/mount/name"),
          root: bind("/mount/root"),
          backend: b,
        }),
      ),
    ],
    {
      projects: projects.map((p) => ({ ...p, name: `${p.name}  (${p.storage})` })),
      newNote: "resource://notes/untitled.md",
      mount: { name: "", root: "" },
    },
  );
}

export default defineFragment({
  id: "org.example.explorer",
  version: "1.0.0",
  title: "Explorer",

  commands: {
    "explorer/show": { title: "Show the explorer", run: (scope) => explorer(scope) },

    "explorer/open": {
      title: "Open",
      run: async ({ workspace }, { uri }) => {
        const resource = workspace.resolve(uri);
        return resource.view("editor").open();
      },
    },

    "explorer/new-note": {
      title: "New note",
      run: async (scope, { uri }) => {
        const resource = scope.workspace.resolve(uri);
        const content = resource.require("files/content");
        if (!(await content.exists()))
          await content.write(`# ${resource.path.replace(/\.md$/, "")}\n\n`);
        return [...(await explorer(scope)), ...(await resource.view("editor").open())];
      },
    },

    "explorer/mount": {
      title: "Mount a project",
      run: async (scope, { name, backend, root, handle }) => {
        if (!name) return [data("explorer", "/mount/name", "a project name, please")];
        scope.runtime.addProject({
          name,
          files: { backend, ...(root ? { root } : {}), ...(handle ? { handle } : {}) },
        });
        return explorer(scope);
      },
    },
  },
});
