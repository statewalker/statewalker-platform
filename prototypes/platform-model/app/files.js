// PROTOTYPE fragment: files. The storage behind resources. Its instance opens the project's FilesApi
// (the backend the project declares, src/files-backends.js: kv, node, opfs, local) and does the
// I/O; its adapters give every resource content and every project a listing, so nothing else in
// the runtime ever sees a FilesApi or a path. It also contributes the fallback "editor" view (plain
// text, below every other editor) and its save command.
//
// Replaces (for the prototype): files.core FilesApi + mount table, workspace.core's ContentRead/
// ContentWrite/Text adapters and files:* commands; apps/files fragments/files' storages (NOTES.md §2).
import { tryReadFile, tryReadText, writeText } from "@statewalker/webrun-files";
import { bind, button, column, data, field, row, surface, text } from "../src/a2ui.js";
import { defineFragment } from "../src/fragment.js";

const LIST_LIMIT = 500; // a project mounted on a big folder lists its first 500 files

/** The storage a project declares; a project with none keeps its files in this instance. */
const storageOf = (project) => project.options.files ?? { backend: "kv", root: project.name };

export default defineFragment({
  id: "org.example.files",
  version: "1.0.0",
  title: "Files",

  server: {
    read: async ({ files }, spec, path) => tryReadText(await files(spec), path),
    write: async ({ files }, spec, path, content) => writeText(await files(spec), path, content),
    // Binary content crosses RPC and the JSON API as base64 (PDFs, images).
    readBase64: async ({ files }, spec, path) => {
      const bytes = await tryReadFile(await files(spec), path);
      return bytes && btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join(""));
    },
    remove: async ({ files }, spec, path) => (await files(spec)).remove(path),
    list: async ({ files }, spec) => {
      const paths = [];
      for await (const e of (await files(spec)).list("/", { recursive: true })) {
        if (e.kind === "file" && !e.path.split("/").some((s) => s.startsWith(".")))
          paths.push(e.path.slice(1));
        if (paths.length >= LIST_LIMIT) break;
      }
      return paths;
    },
  },

  adapters: [
    {
      id: "files/content",
      level: "resource",
      create: (resource, f) => {
        const spec = storageOf(resource.project);
        const path = `/${resource.path}`;
        return {
          read: () => resource.memo("files/text", () => f.call("read", spec, path)),
          base64: () => resource.memo("files/base64", () => f.call("readBase64", spec, path)),
          write: async (content) => {
            await f.call("write", spec, path, content);
            resource.changed(); // every derived view recomputes
          },
          remove: async () => {
            await f.call("remove", spec, path);
            resource.changed();
          },
          exists: async () => (await f.call("read", spec, path)) !== undefined,
        };
      },
    },
    {
      id: "files/folder",
      level: "project",
      create: (project, f) => ({
        list: async () =>
          (await f.call("list", storageOf(project))).map((p) => `resource://${project.name}/${p}`),
        storage: () => storageOf(project),
      }),
    },
    {
      // The editor of last resort: any resource as plain text.
      id: "files/text-editor",
      level: "resource",
      view: "editor",
      priority: -10,
      create: (resource) => ({
        open: async () =>
          surface(
            "editor",
            [
              column("root", ["title", "body", "actions", "status"]),
              text("title", bind("/title"), "h3"),
              field("body", "Text", bind("/text"), "longText"),
              row("actions", ["save"]),
              button(
                "save",
                "Save",
                "files/save",
                { uri: bind("/uri"), text: bind("/text") },
                "primary",
              ),
              text("status", bind("/status"), "caption"),
            ],
            {
              uri: resource.uri,
              title: `${resource.path} (${resource.mime})`,
              text: (await resource.require("files/content").read()) ?? "",
              status: "",
            },
          ),
      }),
    },
  ],

  commands: {
    "files/save": {
      title: "Save",
      run: async ({ workspace }, { uri, text: content }) => {
        await workspace.resolve(uri).require("files/content").write(content);
        return [data("editor", "/status", `Saved ${uri}`)];
      },
    },
  },
});
