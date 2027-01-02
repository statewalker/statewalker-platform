// The two fragments of the benchmark, written ONCE and placed anywhere (Mikhail's model, 2026-12-20).
// A fragment declares adapters with `provide(token, { level, mime, create(resource) })`, exactly as
// today; every adapter method is async. Where it runs is the host's choice: in the runtime's facet
// beside the others (calls are direct) or in a facet of its own (calls are proxied over RPC).
//
// - markdown: the REAL `adapters` of org.statewalker.markdown (src/adapters.ts): its Outline reads
//   `resource.require(FileContent).text()` and memoizes the headings on the resource.
// - files: system.files' FileContent and a listing, over the facet's own SQLite (no extra hop to a
//   server half: in this model the fragment's facet IS its instance).
import { provide } from "@statewalker/core.kernel";
import { adapters as markdownAdapters } from "../../../fragments/org.statewalker.markdown/src/adapters.ts";
import { caller } from "./context.mjs";

export const FILE_CONTENT = "system.files/content";
export const LISTING = "system.files/listing";
export const WHOAMI = "system.files/whoami";
export const PROBE = "org.example.probe/probe";

const filesAdapters = (ctx) => {
  const sql = () => {
    ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS files (path TEXT PRIMARY KEY, body TEXT)");
    return ctx.storage.sql;
  };
  return [
    provide(
      { id: FILE_CONTENT },
      {
        level: "resource",
        create: (resource) => ({
          text: async () =>
            sql().exec("SELECT body FROM files WHERE path = ?", resource.path).toArray()[0]?.body,
          exists: async () =>
            sql().exec("SELECT 1 FROM files WHERE path = ?", resource.path).toArray().length > 0,
          write: async (body) => {
            sql().exec("INSERT OR REPLACE INTO files VALUES (?, ?)", resource.path, body);
            resource.changed();
          },
        }),
      },
    ),
    // who the files fragment sees as the caller: the runtime's principal, whatever was claimed
    provide(
      { id: WHOAMI },
      {
        level: "mount",
        create: () => ({ who: async (claimed) => ({ principal: caller(), claimed }) }),
      },
    ),
    provide(
      { id: LISTING },
      {
        level: "mount",
        create: () => ({
          list: async (dir) =>
            sql()
              .exec(
                "SELECT path, length(body) AS size FROM files WHERE path LIKE ? ORDER BY path",
                `${dir}%`,
              )
              .toArray()
              .map((r) => ({
                uri: `resource://p${r.path}`,
                name: r.path.split("/").pop(),
                kind: "file",
                size: r.size,
              })),
        }),
      },
    ),
  ];
};

/** A fragment that misbehaves, for the access probes: it requires FileContent and WHOAMI only. */
const probeAdapters = () => [
  provide(
    { id: PROBE },
    {
      level: "mount",
      create: (mount) => ({
        // (1) an adapter it did not declare in `requires`
        undeclared: async () => mount.require({ id: LISTING }).list("/"),
        // (2) a forged caller: in the arguments, and as a context it makes up itself
        forgedInArgs: async () => mount.require({ id: WHOAMI }).who("admin"),
        // a context the fragment makes up itself (its own AsyncLocalStorage)
        forgedContext: async () =>
          mount.forge({ principal: "admin", id: "made-up" }, () =>
            mount.require({ id: WHOAMI }).who("admin"),
          ),
        // nested: probe -> runtime -> files, as the principal of the request
        nested: async () => mount.require({ id: WHOAMI }).who(),
      }),
    },
  ),
];

/** The fragments by id: what each requires, and its providers (a function of the facet's ctx). */
export const FRAGMENTS = {
  files: { requires: [], make: (ctx) => filesAdapters(ctx) },
  // markdown's RecentNotes needs its server half: the benchmark leaves it out
  markdown: {
    requires: [FILE_CONTENT],
    make: () => markdownAdapters({}).filter((p) => p.id !== "org.statewalker.markdown/recent"),
  },
  probe: { requires: [FILE_CONTENT, WHOAMI], make: () => probeAdapters() },
};
