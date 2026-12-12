// PROTOTYPE fragment: files. The storage behind resources: its instance keeps the bytes (here text)
// per project in its own kv; its adapters give every resource content and every project a listing.
// Replaces (for the prototype): files.core FilesApi + mount table, workspace.core's ContentRead/
// ContentWrite/Text adapters and files:* commands (NOTES.md §2). Mounts (S3, OPFS, peers) would be
// more providers of the same "files/content" id with a `when` on the project's mount.
import { defineFragment } from "../src/fragment.js";

export default defineFragment({
  id: "org.example.files",
  version: "1.0.0",
  title: "Files",

  server: {
    read: ({ kv }, path) => kv.get(`file/${path}`),
    write: ({ kv }, path, text) => kv.put(`file/${path}`, text),
    remove: ({ kv }, path) => kv.delete(`file/${path}`),
    list: ({ kv }, prefix) => kv.list(`file/${prefix}`).map(([k]) => k.slice(5)),
  },

  adapters: [
    {
      id: "files/content",
      level: "resource",
      create: (resource, f) => {
        const key = `${resource.project.name}/${resource.path}`;
        return {
          read: () => resource.memo("files/text", () => f.call("read", key)),
          write: async (text) => {
            await f.call("write", key, text);
            resource.changed(); // every derived view recomputes
          },
          exists: async () => (await f.call("read", key)) !== undefined,
        };
      },
    },
    {
      id: "files/folder",
      level: "project",
      create: (project, f) => ({
        list: async () => (await f.call("list", `${project.name}/`)).map((p) => `resource://${p}`),
      }),
    },
  ],
});
