// The versioned documents' commands (statewalker/statewalker-root#863), for people, agents (MCP)
// and the JSON API: save, versions, parts, compare, reconstruct, download and restore. Each runs
// for its caller (src/documents.ts): what it reports leaves out the parts they may not see.

import {
  Access,
  adapter,
  type CommandScope,
  type Ctx,
  command,
  fail,
  toBase64,
} from "@statewalker/core.sdk";
import { AuthError } from "@statewalker/core.sdk/access";
import { FileContent } from "@statewalker/system.files/api";
import { tryReadFile } from "@statewalker/webrun-files";
import {
  CompareVersions,
  DownloadVersion,
  ListParts,
  ListParts as ListPartsToken,
  ListVersions,
  MAX_VERSIONS,
  NameVersion,
  type PartInfo,
  type Parts,
  ReconstructVersion,
  RestoreVersion,
  SaveVersion,
  type Version,
} from "./api.js";
import { follow, ownWrite, ownWriteDropped } from "./auto.js";
import {
  announce,
  assertWhole,
  currentParts,
  type Doc,
  documentOf as docFor,
  keepOf,
  type Settings,
  VersionStorage,
  type VersionStore,
  withVersions,
} from "./documents.js";
import {
  AUTO,
  type Author,
  MAX_DIFF,
  type Side,
  type Stored,
  type VersionsServerApi,
} from "./halves.js";
import { compareParts, storedOf } from "./parts.js";
import { type Repository, repositoryOf } from "./repository.js";

/** Who saves a version: the caller's user (an address of no mailbox); the runtime's own work is
 * `auto` (the change stream). */
export function authorOf(scope: CommandScope): Author {
  const user = scope.caller ? scope.runtime.principal({ caller: scope.caller }).user : undefined;
  if (!user) return AUTO;
  const name = user;
  return { name, email: `${name}@users.noreply.statewalker` };
}

/** Whether the document's parts as they are `now` differ from the newest version's, as far as the
 * caller sees them; so they do when there is no version. */
export async function differs(store: Repository, doc: Doc, now: Parts, head?: string) {
  if (!head) return true;
  const { parts } = await versionIn(store, doc, head);
  return compareParts(visibleOf(doc, parts), await infos(doc, now)).length > 0;
}

/** The parts of a set the caller sees, by path. */
const infos = (doc: Doc, parts: Parts): Promise<Map<string, Stored>> =>
  storedOf(Object.fromEntries(Object.entries(parts).filter(([path]) => doc.visible(path))));

const visibleOf = (doc: Doc, parts: Map<string, Stored>) =>
  new Map([...parts].filter(([path]) => doc.visible(path)));

const listOf = (parts: Map<string, Stored>): PartInfo[] =>
  [...parts]
    .map(([path, p]) => ({ path, size: p.size, id: p.id }))
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

/** The version `id` of the document: its number (1 the first) and its parts; the declared error
 * `unknown-version` for an unknown one (every command naming a version declares it). */
async function versionIn(store: Repository, doc: Doc, id: string) {
  const found = await store.parts(id);
  return found ?? fail(ListPartsToken, "unknown-version", { id, name: doc.name });
}

/** The version `id` with its parts' bytes; refused while it holds parts the caller may not read. */
async function wholeVersion(store: Repository, doc: Doc, id: string) {
  const { number, parts } = await versionIn(store, doc, id);
  assertWhole(doc, parts.keys());
  return { number, parts: await store.read(parts) };
}

/** What the fragment itself writes as the message of the versions a restore saves. */
const RESTORES = { before: "Before restoring version", restored: "Restored version" } as const;

/** How a version came to be, by the message and the author it was saved with. */
export function cameFrom(message: string, author: string): Pick<Version, "kind" | "of"> {
  for (const kind of ["before", "restored"] as const) {
    const of = message.startsWith(`${RESTORES[kind]} `)
      ? Number(message.slice(RESTORES[kind].length))
      : 0;
    if (of > 0) return { kind, of };
  }
  return { kind: author === AUTO.name ? "auto" : "saved" };
}

/** Where `reconstruct` writes: `to`, a path beside the document ("old/first.docx") or a URI in
 * the document's own mount, never outside it (an absolute path, `..`, `\`, another mount);
 * beside the document as "report (v3).docx" by default. */
export function targetOf(doc: Doc, to: unknown, n: number): string {
  const dir = doc.uri.slice(0, doc.uri.lastIndexOf("/"));
  if (to === undefined || to === null || to === "") return `${dir}/${versionName(doc.name, n)}`;
  const given = String(to);
  const root = doc.resource.mount.root;
  const refused = () => fail(ReconstructVersion, "bad-target", { to: given });
  let uri: string;
  if (given.startsWith("resource://")) uri = given;
  else if (given.startsWith("/") || /^[a-z][a-z0-9+.-]*:/i.test(given)) return refused();
  else uri = `${dir}/${given}`;
  // in the document's own project, a plain path
  if (!uri.startsWith(`${root}/`)) return refused();
  const path = uri.slice(root.length + 1);
  if (path.includes("\\") || path.split("/").some((x) => x === "" || x === "." || x === ".."))
    return refused();
  return uri;
}

/** "report.docx" -> "report (v3).docx", its second copy "report (v3, 2).docx" */
export const versionName = (name: string, n: number, copy = 1) => {
  const dot = name.lastIndexOf(".");
  const mark = copy > 1 ? ` (v${n}, ${copy})` : ` (v${n})`;
  return dot > 0 ? `${name.slice(0, dot)}${mark}${name.slice(dot)}` : `${name}${mark}`;
};

/** The version `id` of the document put together again, and its number; refused while it holds
 * parts the caller may not read. */
export const versionOf = (versions: VersionStore, doc: Doc, id: string) =>
  withVersions(versions, doc, async (store) => {
    const { number, parts } = await wholeVersion(store, doc, id);
    return { number, bytes: await doc.format.reconstruct(parts) };
  });

export const commands = () => {
  /** The document for the caller and the versions' storage; from now on the workspace's change
   * stream is followed. */
  const documentOf = (ctx: Ctx, uri: unknown, need: "read" | "write") => {
    const versions = ctx.get(VersionStorage);
    follow(ctx.workspace, versions);
    return { doc: docFor(ctx, uri, need), versions };
  };
  return [
    // as the runtime, whoever calls: the change stream's versions are the runtime's work too
    adapter<VersionStore, VersionsServerApi, Settings>(VersionStorage, (link) => {
      const { server } = link.asRuntime();
      return {
        of: (uri) => repositoryOf(server, uri),
        setting: (key) => link.setting(key),
      };
    }),
    command(SaveVersion, async (scope, { uri, message, name }) => {
      const { doc, versions } = documentOf(scope, uri, "write");
      const parts = await currentParts(doc);
      const keep = await keepOf(versions);
      const saved = await withVersions(versions, doc, (store) =>
        store.save(parts, message ?? "", authorOf(scope), {
          keep,
          ...(name ? { name } : {}),
        }),
      );
      announce(doc);
      return saved;
    }),
    command(ListVersions, async (scope, { uri, max }) => {
      const { doc, versions } = documentOf(scope, uri, "read");
      // 1 to MAX_VERSIONS: the input's schema says so
      const n = Math.min(max ?? 100, MAX_VERSIONS);
      let unreadable = false;
      const now = await currentParts(doc).catch((e) => {
        unreadable = (e as { code?: string })?.code === "not-a-document";
        return undefined;
      });
      const damaged = unreadable ? { unreadable } : {};
      return withVersions(versions, doc, async (store) => {
        const listed = await store.versions(n);
        if (!listed) return { versions: [] as Version[], changed: now !== undefined, ...damaged };
        const changed = !!now && (await differs(store, doc, now, listed.all[0]?.id));
        const told = listed.saved.map((v) => ({ ...v, ...cameFrom(v.message, v.author) }));
        return { versions: told, changed, ...damaged };
      });
    }),
    command(NameVersion, async (scope, { uri, id, name }) => {
      const { doc, versions } = documentOf(scope, uri, "write");
      const named = await withVersions(versions, doc, async (store) => {
        const { number } = await versionIn(store, doc, id);
        await store.name({ id, number }, name, authorOf(scope));
        return { id, number };
      });
      announce(doc);
      return named;
    }),
    command(ListParts, async (scope, { uri, id }) => {
      const { doc, versions } = documentOf(scope, uri, "read");
      if (!id) return { parts: listOf(await infos(doc, await currentParts(doc))) };
      return withVersions(versions, doc, async (store) => {
        const { parts } = await versionIn(store, doc, id);
        return { parts: listOf(visibleOf(doc, parts)) };
      });
    }),
    command(CompareVersions, async (scope, { uri, from, to, path }) => {
      const { doc, versions } = documentOf(scope, uri, "read");
      const now = to ? undefined : await currentParts(doc);
      return withVersions(versions, doc, async (store) => {
        const older = visibleOf(doc, (await versionIn(store, doc, from)).parts);
        const newer = now
          ? await infos(doc, now)
          : visibleOf(doc, (await versionIn(store, doc, to as string)).parts);
        const changes = compareParts(older, newer);
        if (!path) return { changes };
        const part = String(path);
        const a = older.get(part);
        const b = newer.get(part);
        if (!a && !b) throw new AuthError(404, `No part "${part}" in ${doc.name}`);
        // the file's own part goes with the call, unless it is too large to be compared
        const bytes = b && b.size <= MAX_DIFF ? now?.[part] : undefined;
        const newerSide: Side | undefined = b && { ...b, ...(bytes ? { bytes } : {}) };
        const diff = a?.id === b?.id ? "" : await store.diff(part, a, newerSide);
        return { changes, diff };
      });
    }),
    command(ReconstructVersion, async (scope, { uri, id, to }) => {
      const { doc, versions } = documentOf(scope, uri, "read");
      const { parts, number } = await withVersions(versions, doc, (store) =>
        wholeVersion(store, doc, id),
      );
      const target = targetOf(doc, to, number);
      if (scope.caller) scope.get(Access).assert(target, "write", { caller: scope.caller });
      const content = scope.workspace.resource(target).require(FileContent);
      if (await content.exists()) fail(ReconstructVersion, "exists", { uri: target });
      const bytes = await doc.format.reconstruct(parts);
      await ownWrite(scope.workspace, target, bytes);
      await content.write(bytes);
      return { uri: target };
    }),
    command(DownloadVersion, async (scope, { uri, id }) => {
      const { doc, versions } = documentOf(scope, uri, "read");
      const { number, bytes } = await versionOf(versions, doc, id);
      return { name: versionName(doc.name, number), base64: toBase64(bytes) };
    }),
    command(RestoreVersion, async (scope, { uri, id }) => {
      const { doc, versions } = documentOf(scope, uri, "write");
      const author = authorOf(scope);
      const keep = await keepOf(versions);
      // the present state is saved first, and the restored one written only while the file is
      // still what was saved: a write from outside in between (it takes no lock) is saved too,
      // never overwritten unsaved (#379). A file that keeps changing is left as it is.
      // the version to restore, read once: a retry's save of the present state may prune it
      const target = await withVersions(versions, doc, (store) => wholeVersion(store, doc, id));
      for (let attempt = 0; attempt < RESTORE_ATTEMPTS; attempt++) {
        const done = await restoreOnce(versions, doc, target, author, keep);
        if (done) {
          announce(doc);
          return done;
        }
      }
      return fail(RestoreVersion, "busy", { name: doc.name });
    }),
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
  versions: VersionStore,
  doc: Doc,
  { number, parts }: { number: number; parts: Parts },
  author: Author,
  keep: number,
): Promise<{ before: string; id: string } | undefined> {
  // a file there that cannot be taken apart (damaged, too large) is refused, never overwritten:
  // nothing would keep it
  const { files, path } = doc.resource.require(FileContent);
  const present = await tryReadFile(files, path);
  const now = present
    ? await doc.format
        .decompose(present)
        .catch(() => fail(RestoreVersion, "unreadable", { name: doc.name }))
    : undefined;
  return withVersions(versions, doc, async (store) => {
    if (now) assertWhole(doc, Object.keys(now));
    const before = now
      ? await store.save(now, `${RESTORES.before} ${number}`, author, { keep })
      : { id: (await store.versions())?.all[0]?.id as string };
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
    const restored = await store.save(parts, `${RESTORES.restored} ${number}`, author, { keep });
    return { before: before.id, id: restored.id };
  });
}
