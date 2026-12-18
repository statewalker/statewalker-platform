// The versioned documents' commands (statewalker/statewalker-root#863), for people, agents (MCP)
// and the JSON API: save, versions, parts, compare, reconstruct, download and restore. Each runs
// for its caller (src/documents.ts): what it reports leaves out the parts they may not see.

import { AuthError } from "@statewalker/core.access";
import { Access, type CommandScope, command, toBase64 } from "@statewalker/core.kernel";
import { FileContent } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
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
import { blobId, partDiff } from "./diff.js";
import { assertWhole, currentParts, type Doc, documentOf, serial, storageOf } from "./documents.js";
import type { Link } from "./server.js";
import {
  type Author,
  bytesOf,
  compareParts,
  openStore,
  partsOfVersion,
  readVersion,
  type Store,
  type Stored,
  saveVersion,
  versionIds,
} from "./store.js";

/** The most versions listed. */
const MAX_VERSIONS = 1000;

/** Who saves a version: the caller's user (an address of no mailbox); the runtime's own work is
 * `auto` (the change stream). */
export function authorOf(scope: CommandScope): Author {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;
  const name = user || "auto";
  return { name, email: `${name}@users.noreply.statewalker` };
}

/** Runs `fn` on the document's repository (made when `create`), one operation at a time. */
export function withStore<T>(
  storage: FilesApi,
  doc: Doc,
  create: boolean,
  fn: (store: Store | undefined) => Promise<T>,
): Promise<T> {
  return serial(doc.workspace, doc.uri, async () => {
    const store = await openStore(storage, doc.uri, create);
    try {
      return await fn(store);
    } finally {
      await store?.close();
    }
  });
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
  const ids = store ? await versionIds(store) : [];
  const at = ids.indexOf(String(id));
  if (at < 0) throw new Error(`No version "${id}" of ${doc.name}`);
  return ids.length - at;
}

/** Records the parts as a version; its id, whether it was taken, its number. */
export async function save(store: Store, parts: Parts, message: string, author: Author) {
  const r = await saveVersion(store, parts, message, author);
  return { ...r, number: (await versionIds(store)).length };
}

/** "report.docx" -> "report (v3).docx" */
const versionName = (name: string, n: number) => {
  const dot = name.lastIndexOf(".");
  return dot > 0 ? `${name.slice(0, dot)} (v${n})${name.slice(dot)}` : `${name} (v${n})`;
};

export const commands = (f: Link) => {
  const storage = storageOf(f);
  return [
    command(
      SaveVersion,
      async (scope, { uri, message }) => {
        const doc = documentOf(scope, uri, "write");
        const parts = await currentParts(doc);
        return withStore(storage, doc, true, (store) =>
          save(store as Store, parts, String(message ?? ""), authorOf(scope)),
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
          const ids = await versionIds(store);
          const versions: Version[] = [];
          for (const [i, id] of ids.slice(0, n).entries()) {
            const c = await store.history.commits.load(id);
            if (!c) continue;
            versions.push({
              id,
              number: ids.length - i,
              message: c.message.trim(),
              author: c.author.name,
              at: c.author.timestamp * 1000,
            });
          }
          const head = ids[0];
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
        const target = to
          ? String(to)
          : `${doc.uri.slice(0, doc.uri.lastIndexOf("/"))}/${versionName(doc.name, n)}`;
        if (scope.caller)
          scope.workspace.require(Access).assert(target, "write", { caller: scope.caller });
        const content = scope.workspace.resource(target).require(FileContent);
        if (await content.exists()) throw new Error(`${target} exists`);
        await content.write(await doc.format.reconstruct(parts));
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
        const now = await currentParts(doc).catch(() => undefined);
        const author = authorOf(scope);
        return withStore(storage, doc, false, async (s) => {
          const n = await numberOf(s, doc, id);
          const store = s as Store;
          const parts = await readVersion(store, id);
          assertWhole(doc, Object.keys(parts));
          if (now) assertWhole(doc, Object.keys(now));
          const before = now
            ? await saveVersion(store, now, `Before restoring version ${n}`, author)
            : { id: (await store.head()) as string };
          await doc.resource.require(FileContent).write(await doc.format.reconstruct(parts));
          const restored = await saveVersion(store, parts, `Restored version ${n}`, author);
          return { before: before.id, id: restored.id };
        });
      },
      "Versions: Restore",
    ),
  ];
};
