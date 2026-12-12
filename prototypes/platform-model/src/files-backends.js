// PROTOTYPE: FilesApi backends, registered per host. A project names one in its declaration
// (`{ name, files: { backend, root } }`); the files fragment's instance opens it. Nothing else sees
// a FilesApi: resources reach content only through the files fragment's adapters.
//
//   kv     every host: the fragment instance's own storage (Durable Object SQLite)   (below)
//   node   CellB on Node, the in-process host: a directory   (hosts/node.js, webrun-files-node)
//   opfs   CellB in a browser: an OPFS directory              (hosts/browser.js, webrun-files-browser)
//   local  CellB in a browser: a folder the user picked (File System Access API)  (hosts/browser.js)
//
// Sources: files.core's mount table and `files/mount-types` extension point (a mount type = a
// factory of FilesApi from a JSON spec): statewalker-platform packages/files.core/src/{mounts,
// mount-types}.ts; apps/files fragments/files/client/files.ts (storages per mount) and
// fragments/s3 (an S3 mount type). Simplified: one module-level map, filled by the host's entry
// module before the Worker runs (the backends are host code, not fragment code); no mount table
// UI; a project has exactly one storage.

const backends = new Map();

/** @param {string} name @param {(spec: object, ctx: { kv: object }) => any | Promise<any>} open */
export function registerFilesBackend(name, open) {
  backends.set(name, open);
}

export const filesBackends = () => [...backends.keys()];

/** The FilesApi for a project's `files` spec. */
export async function openFiles(spec, ctx) {
  const open = backends.get(spec.backend);
  if (!open)
    throw new Error(
      `No files backend "${spec.backend}" on this host (have: ${filesBackends().join(", ")})`,
    );
  return open(spec, ctx);
}

// ---- kv: a FilesApi over the instance's kv, the one every host has ------------------------------
// Only what the files fragment uses (read, write, list, stats, exists, remove, mkdir), files only:
// folders are implied by paths. Content is base64 in the JSON kv. A real one: webrun-files-sqlite
// over the Durable Object's SQLite.

registerFilesBackend("kv", ({ root = "" }, { kv }) => kvFilesApi(kv, `files/${root}`));

const b64 = {
  encode: (bytes) => btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join("")),
  decode: (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)),
};

function kvFilesApi(kv, prefix) {
  const key = (path) => `${prefix}/${path.replace(/^\/+/, "")}`;
  return {
    async *read(path) {
      const v = kv.get(key(path));
      if (v !== undefined) yield b64.decode(v.data);
    },
    async write(path, content) {
      const chunks = [];
      for await (const c of content) chunks.push(...c);
      kv.put(key(path), { data: b64.encode(chunks), lastModified: Date.now() });
    },
    async *list(path, { recursive = false } = {}) {
      const base = key(path).replace(/\/+$/, "");
      const seen = new Set();
      for (const [k, v] of kv.list(`${base}/`)) {
        const rel = k.slice(base.length + 1);
        const [first, ...rest] = rel.split("/");
        const entryPath = `${path.replace(/\/+$/, "")}/${recursive ? rel : first}`;
        if (recursive || !rest.length) {
          yield {
            kind: "file",
            name: entryPath.split("/").pop(),
            path: entryPath,
            size: b64.decode(v.data).length,
            lastModified: v.lastModified,
          };
        } else if (!seen.has(first)) {
          seen.add(first);
          yield { kind: "directory", name: first, path: entryPath };
        }
      }
    },
    async stats(path) {
      const v = kv.get(key(path));
      if (v) return { kind: "file", size: b64.decode(v.data).length, lastModified: v.lastModified };
      return kv.list(`${key(path)}/`).length ? { kind: "directory" } : undefined;
    },
    async exists(path) {
      return (await this.stats(path)) !== undefined;
    },
    async remove(path) {
      const had = (await this.stats(path)) !== undefined;
      kv.delete(key(path));
      for (const [k] of kv.list(`${key(path)}/`)) kv.delete(k);
      return had;
    },
    async mkdir() {},
  };
}
