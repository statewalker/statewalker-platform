// The workerd host's configuration (statewalker/statewalker-root#737): the `.capnp` generated from
// the catalog, the ingress Worker's wrangler.jsonc and each fragment's.
import { describe, expect, it } from "vitest";
import { workerdConfig, workerOf, workersOf } from "../src/workerd.mjs";

const ingress = {
  name: "org-statewalker-app-notes",
  main: "worker.js",
  compatibility_date: "2025-06-01",
  durable_objects: { bindings: [{ name: "APP_RUNTIME", class_name: "AppRuntime" }] },
  migrations: [{ tag: "v1", new_sqlite_classes: ["AppRuntime"] }],
  services: [{ binding: "NOTES", service: "org.statewalker.notes", entrypoint: "NotesEntrypoint" }],
};
const notes = {
  name: "org-statewalker-notes",
  main: "server/index.js",
  compatibility_date: "2025-06-01",
  compatibility_flags: ["nodejs_compat"],
  durable_objects: { bindings: [{ name: "FRAGMENT", class_name: "NotesFragment" }] },
  migrations: [{ tag: "v1", new_classes: ["NotesFragment"] }],
  vars: { MODE: "test" },
};

describe("workerOf", () => {
  it("takes a Worker's Durable Objects, service bindings, flags and vars from its wrangler config", () => {
    expect(workerOf("org.statewalker.notes", notes, "/b/notes.js")).toEqual({
      service: "org.statewalker.notes",
      bundle: "/b/notes.js",
      compatibilityDate: "2025-06-01",
      compatibilityFlags: ["nodejs_compat"],
      durableObjects: [{ binding: "FRAGMENT", className: "NotesFragment", sql: false }],
      services: [],
      vars: { MODE: "test" },
    });
    expect(workerOf("app", ingress, "/b/app.js")).toMatchObject({
      durableObjects: [{ binding: "APP_RUNTIME", className: "AppRuntime", sql: true }],
      services: [
        { binding: "NOTES", service: "org.statewalker.notes", entrypoint: "NotesEntrypoint" },
      ],
    });
  });
});

describe("workersOf", () => {
  it("makes one Worker per catalog fragment with a server half, named by the fragment id", () => {
    const workers = workersOf({
      catalog: {
        fragments: [
          { manifest: { id: "org.statewalker.notes", aspects: { server: {} } } },
          { manifest: { id: "org.statewalker.client-only", aspects: { client: {} } } },
        ],
      },
      ingress: { config: ingress, bundle: "/b/app.js" },
      fragments: { "org.statewalker.notes": { config: notes, bundle: "/b/notes.js" } },
    });
    expect(workers.map((w) => w.service)).toEqual([
      "org-statewalker-app-notes",
      "org.statewalker.notes",
    ]);
  });

  it("refuses a catalog fragment with a server half and no Worker", () => {
    expect(() =>
      workersOf({
        catalog: {
          fragments: [{ manifest: { id: "org.statewalker.notes", aspects: { server: {} } } }],
        },
        ingress: { config: { ...ingress, services: [] }, bundle: "/b/app.js" },
        fragments: {},
      }),
    ).toThrow(/org\.statewalker\.notes.*no Worker/);
  });

  it("refuses a service binding to a Worker the configuration does not have", () => {
    expect(() =>
      workersOf({
        catalog: { fragments: [] },
        ingress: { config: ingress, bundle: "/b/app.js" },
        fragments: {},
      }),
    ).toThrow(/NOTES.*org\.statewalker\.notes/);
  });
});

describe("workerdConfig", () => {
  const config = workerdConfig({
    workers: workersOf({
      catalog: {
        fragments: [{ manifest: { id: "org.statewalker.notes", aspects: { server: {} } } }],
      },
      ingress: { config: ingress, bundle: "/b/app.js" },
      fragments: { "org.statewalker.notes": { config: notes, bundle: "/b/notes.js" } },
    }),
    data: "/data/workerd",
    address: "127.0.0.1:8790",
  });

  it("serves the socket with the ingress, the first Worker", () => {
    expect(config).toContain(
      `sockets = [ (name = "http", address = "127.0.0.1:8790", http = (), service = "org-statewalker-app-notes") ]`,
    );
  });

  it("keeps every Worker's Durable Objects on one disk, each class under a stable key", () => {
    expect(config).toContain(`(name = "disk", disk = (path = "/data/workerd", writable = true))`);
    expect(config).toContain(
      `(className = "AppRuntime", uniqueKey = "org-statewalker-app-notes-AppRuntime", enableSql = true)`,
    );
    expect(config).toContain(
      `(className = "NotesFragment", uniqueKey = "org.statewalker.notes-NotesFragment", enableSql = false)`,
    );
    expect(config.match(/durableObjectStorage = \(localDisk = "disk"\)/g)).toHaveLength(2);
  });

  it("binds the ingress to the fragment's entrypoint, and each Worker to its own namespaces", () => {
    expect(config).toContain(
      `(name = "NOTES", service = (name = "org.statewalker.notes", entrypoint = "NotesEntrypoint"))`,
    );
    expect(config).toContain(`(name = "APP_RUNTIME", durableObjectNamespace = "AppRuntime")`);
    expect(config).toContain(`(name = "FRAGMENT", durableObjectNamespace = "NotesFragment")`);
    expect(config).toContain(`(name = "MODE", text = "test")`);
  });

  it("embeds each Worker's bundle, and quotes what it writes", () => {
    expect(config).toContain(`(name = "worker.js", esModule = embed "/b/app.js")`);
    expect(config).toContain(`compatibilityFlags = [ "nodejs_compat" ]`);
    const odd = workerdConfig({
      workers: [{ ...workerOf("a", notes, '/b/"x".js'), vars: { Q: 'say "hi"\n' } }],
      data: "/d",
      address: "127.0.0.1:1",
    });
    expect(odd).toContain(`embed "/b/\\"x\\".js"`);
    expect(odd).toContain(`(name = "Q", text = "say \\"hi\\"\\n")`);
  });
});
