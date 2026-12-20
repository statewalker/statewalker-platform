// The versioned documents' commands (statewalker/statewalker-root#863), for people, agents (MCP)
// and the JSON API: save, versions, parts, compare, reconstruct, download and restore. Each runs
// for its caller (src/documents.ts): what it reports leaves out the parts they may not see.

import { AuthError } from "@statewalker/core.app-runtime/access";
import { Access, type CommandScope, command, toBase64 } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import { type FilesApi, tryReadFile } from "@statewalker/webrun-files";
import {
  CompareVersions,
  DownloadVersion,
  ListParts,
  ListVersions,
  type PartInfo,
  type Parts,
  ReconstructVersion,
  RestoreVersion,
  SaveVersion,
  type Version,
} from "./api.js";
import { follow, ownWrite, ownWriteDropped } from "./auto.js";
import { blobId, partDiff } from "./diff.js";
import {
  assertWhole,
  currentParts,
  type Doc,
  documentOf as docFor,
  keepOf,
  storageOf,
  withStore,
} from "./documents.js";
import type { Link } from "./server.js";
import {
  AUTO,
  type Author,
  bytesOf,
  compareParts,
  partsOfVersion,
  readVersion,
  type Store,
  type Stored,
  saveVersion,
  versionsOf,
} from "./store.js";

/** The most versions listed. */
const MAX_VERSIONS = 1000;

/** Who saves a version: the caller's user (an address of no mailbox); the runtime's own work is
 * `auto` (the change stream). */
export function authorOf(scope: CommandScope): Author {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;
  if (!user) return AUTO;
  const name = user;
  return { name, email: `${name}@users.noreply.statewalker` };
}

/** The parts of a set the caller sees, as `PartInfo`s by path. */
async function infos(doc: Doc, parts: Parts): Promise<Map<string, Stored>> {
  const out = new Map<string, Stored>();
  for (const [path, bytes] of Object.entries(parts))
    if (doc.visible(path)) out.set(path, { id: await blobId(bytes), size: bytes.length });
  return out;
}

const visibleOf = (doc: Doc, parts: Map<string, Stored>) =>
  new Map([...parts].filter(([path]) => doc.visible(path)));

const listOf = (parts: Map<string, Stored>): PartInfo[] =>
  [...parts]
    .map(([path, p]) => ({ path, size: p.size, id: p.id }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

/** The version `id` of the document: its number (1 the first); an Error for an unknown one. */
async function numberOf(store: Store | undefined, doc: Doc, id: string): Promise<number> {
  const found = store && (await versionsOf(store)).find((v) => v.id === String(id));
  if (!found) throw new Error(`No version "${id}" of ${doc.name}`);
  return found.number;
}

/** Where `reconstruct` writes: `to`, a path beside the document ("old/first.docx") or a URI in
 * the document's own mount, never outside it (an absolute path, `..`, `\`, another mount);
 * beside the document as "report (v3).docx" by default. */
export function targetOf(doc: Doc, to: unknown, n: number): string {
  const dir = doc.uri.slice(0, doc.uri.lastIndexOf("/"));
  if (to === undefined || to === null || to === "") return `${dir}/${versionName(doc.name, n)}`;
  const given = String(to);
  const root = doc.resource.mount.root;
  let uri: string;
  if (given.startsWith("resource://")) uri = given;
  else if (given.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(given))
    throw new Error("A target is a path beside the document or a URI in its project");
  else uri = `${dir}/${given}`;
  if (!uri.startsWith(`${root}/`))
    throw new Error("A version is reconstructed in the document's own project");
  const path = uri.slice(root.length + 1);
  if (path.includes("\\") || path.split("/").some((x) => x === "" || x === "." || x === ".."))
    throw new Error("A target is a plain path (no `..`, `.`, `\\` or empty segment)");
  return uri;
}

/** "report.docx" -> "report (v3).docx" */
const versionName = (name: string, n: number) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (v${n})${name.slice(dot)}` : `${name} (v${n})`;
};

export const commands = (f: Link) => {
  const storage = storageOf(f);
  /** The document for the caller; from now on the workspace's change stream is followed. */
  const documentOf = (scope: CommandScope, uri: unknown, need: "read" | "write") => {
    follow(scope.workspace, f, storage);
    return docFor(scope, uri, need);
  };
  return [
    command(
      SaveVersion,
      async (scope, { uri, message }) => {
        const doc = documentOf(scope, uri, "write");
        const parts = await currentParts(doc);
        const keep = await keepOf(f, scope.workspace);
        return withStore(storage, doc, true, (store) =>
          saveVersion(store as Store, parts, String(message ?? ""), authorOf(scope), { keep }),
        );
      },
      "Versions: Save a Version",
    ),
    command(
      ListVersions,
      async (scope, { uri, max }) => {
        const doc = documentOf(scope, uri, "read");
        const n = Math.max(1, Math.min(Number(max) || 100, MAX_VERSIONS));
        const now = await currentParts(doc).catch(() => undefined);
        return withStore(storage, doc, false, async (store) => {
          if (!store) return { versions: [] as Version[], changed: now !== undefined };
          const all = await versionsOf(store);
          const versions: Version[] = [];
          for (const { id, number } of all.slice(0, n)) {
            const c = await store.history.commits.load(id);
            if (!c) continue;
            versions.push({
              id,
              number,
              message: c.message.trim(),
              author: c.author.name,
              at: c.author.timestamp * 1000,
            });
          }
          const head = all[0]?.id;
          const changed =
            !!now &&
            (!head ||
              compareParts(visibleOf(doc, await partsOfVersion(store, head)), await infos(doc, now))
                .length > 0);
          return { versions, changed };
        });
      },
      "Versions: List",
    ),
    command(
      ListParts,
      async (scope, { uri, id }) => {
        const doc = documentOf(scope, uri, "read");
        if (!id) return { parts: listOf(await infos(doc, await currentParts(doc))) };
        return withStore(storage, doc, false, async (store) => {
          await numberOf(store, doc, id);
          return { parts: listOf(visibleOf(doc, await partsOfVersion(store as Store, id))) };
        });
      },
      "Versions: Parts",
    ),
    command(
      CompareVersions,
      async (scope, { uri, from, to, path }) => {
        const doc = documentOf(scope, uri, "read");
        const now = to ? undefined : await currentParts(doc);
        return withStore(storage, doc, false, async (s) => {
          await numberOf(s, doc, from);
          if (to) await numberOf(s, doc, to);
          const store = s as Store;
          const older = visibleOf(doc, await partsOfVersion(store, from));
          const newer = now
            ? await infos(doc, now)
            : visibleOf(doc, await partsOfVersion(store, to as string));
          const changes = compareParts(older, newer);
          if (!path) return { changes };
          const part = String(path);
          const a = older.get(part);
          const b = newer.get(part);
          if (!a && !b) throw new AuthError(404, `No part "${part}" in ${doc.name}`);
          const bytes = async (p: Stored | undefined, fromNow: boolean) =>
            !p ? undefined : fromNow && now ? now[part] : bytesOf(store, p.id);
          const diff =
            a?.id === b?.id
              ? ""
              : await partDiff(
                  store.history.blobs,
                  part,
                  await bytes(a, false),
                  await bytes(b, true),
                );
          return { changes, diff };
        });
      },
      "Versions: Compare",
    ),
    command(
      ReconstructVersion,
      async (scope, { uri, id, to }) => {
        const doc = documentOf(scope, uri, "read");
        const { parts, n } = await withStore(storage, doc, false, async (store) => {
          const n = await numberOf(store, doc, id);
          const parts = await readVersion(store as Store, id);
          assertWhole(doc, Object.keys(parts));
          return { parts, n };
        });
        const target = targetOf(doc, to, n);
        if (scope.caller)
          scope.workspace.require(Access).assert(target, "write", { caller: scope.caller });
        const content = scope.workspace.resource(target).require(FileContent);
        if (await content.exists()) throw new Error(`${target} exists`);
        const bytes = await doc.format.reconstruct(parts);
        await ownWrite(scope.workspace, target, bytes);
        await content.write(bytes);
        return { uri: target };
      },
      "Versions: Reconstruct",
    ),
    command(
      DownloadVersion,
      async (scope, { uri, id }) => {
        const doc = documentOf(scope, uri, "read");
        return withStore(storage, doc, false, async (store) => {
          const n = await numberOf(store, doc, id);
          const parts = await readVersion(store as Store, id);
          assertWhole(doc, Object.keys(parts));
          return {
            name: versionName(doc.name, n),
            base64: toBase64(await doc.format.reconstruct(parts)),
          };
        });
      },
      "Versions: Download",
    ),
    command(
      RestoreVersion,
      async (scope, { uri, id }) => {
        const doc = documentOf(scope, uri, "write");
        const author = authorOf(scope);
        const keep = await keepOf(f, scope.workspace);
        // the present state is saved first, and the restored one written only while the file is
        // still what was saved: a write from outside in between (it takes no lock) is saved too,
        // never overwritten unsaved (#379). A file that keeps changing is left as it is.
        // the version to restore, read once: a retry's save of the present state may prune it
        const target = await withStore(storage, doc, false, async (s) => {
          const n = await numberOf(s, doc, id);
          const parts = await readVersion(s as Store, id);
          assertWhole(doc, Object.keys(parts));
          return { n, parts };
        });
        for (let attempt = 0; attempt < RESTORE_ATTEMPTS; attempt++) {
          const done = await restoreOnce(storage, doc, target, author, keep);
          if (done) return done;
        }
        throw new Error(
          `${doc.name} kept changing while it was restored: it is left as it is, try again`,
        );
      },
      "Versions: Restore",
    ),
  ];
};

/** How many times a restore starts again when the file changed under it. */
const RESTORE_ATTEMPTS = 3;

const sameBytes = (a: Uint8Array | undefined, b: Uint8Array | undefined) =>
  a === b || (!!a && !!b && a.length === b.length && a.every((x, i) => x === b[i]));

/** One restore of version `target` (its number and parts): the present state saved, then the
 * restored one written, unless the file changed since it was read (then undefined: nothing
 * written, start again). */
async function restoreOnce(
  storage: FilesApi,
  doc: Doc,
  { n, parts }: { n: number; parts: Parts },
  author: Author,
  keep: number,
): Promise<{ before: string; id: string } | undefined> {
  // a file there that cannot be taken apart (damaged, too large) is refused, never overwritten:
  // nothing would keep it
  const { files, path } = doc.resource.require(FileContent);
  const present = await tryReadFile(files, path);
  const now = present
    ? await doc.format.decompose(present).catch(() => {
        throw new Error(
          `${doc.name} as it is now cannot be taken apart, so it cannot be saved before a restore: keep a copy of it, then remove it, and restore`,
        );
      })
    : undefined;
  return withStore(storage, doc, false, async (s) => {
    const store = s as Store;
    if (now) assertWhole(doc, Object.keys(now));
    const before = now
      ? await saveVersion(store, now, `Before restoring version ${n}`, author, { keep })
      : { id: (await store.head()) as string };
    const bytes = await doc.format.reconstruct(parts);
    // the change stream reports this write: the fragment's own, no version of its own. Marked
    // first, so that nothing is awaited between the check below and the write
    await ownWrite(doc.workspace, doc.uri, bytes);
    // the file is still what was saved: else start again (compare and write, as close as the
    // files layer allows)
    if (!sameBytes(await tryReadFile(files, path), present)) {
      ownWriteDropped(doc.workspace, doc.uri);
      return undefined;
    }
    await doc.resource.require(FileContent).write(bytes);
    const restored = await saveVersion(store, parts, `Restored version ${n}`, author, { keep });
    return { before: before.id, id: restored.id };
  });
}
