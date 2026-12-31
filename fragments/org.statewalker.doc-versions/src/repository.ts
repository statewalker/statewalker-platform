// The versions of one document as the runtime half reaches them: its repository in the fragment's
// server part. Parts go and come by their blob ids, so a part the repository has is never sent,
// and in calls of at most PART bytes.

import type { Parts } from "./api.js";
import {
  type Author,
  type Numbered,
  PART,
  type Piece,
  type Sent,
  type Side,
  type Stored,
  type VersionsServerApi,
} from "./halves.js";
import { storedOf } from "./parts.js";

export interface Repository {
  /** Whether the document has versions. */
  exists(): Promise<boolean>;
  versions(max?: number): ReturnType<VersionsServerApi["versions"]>;
  /** The number and the parts (by path) of a version; undefined when there is no such version. */
  parts(id: string): Promise<{ number: number; parts: Map<string, Stored> } | undefined>;
  /** Parts with their bytes. */
  read(parts: Map<string, Stored>): Promise<Parts>;
  /** Records the parts as a new version, unless they are the newest version's already (`taken`
   * false, its id); then drops the oldest beyond `keep` (0: keep all). */
  save(
    parts: Parts,
    message: string,
    author: Author,
    options: { keep: number; name?: string },
  ): Promise<Numbered & { taken: boolean }>;
  name(version: Numbered, name: string, author: Author): Promise<void>;
  /** The document, or the folder of documents, is at `to` now: the versions follow. */
  moveTo(to: string): Promise<void>;
  diff(path: string, older: Side | undefined, newer: Side | undefined): Promise<string>;
}

/** The blobs cut in pieces, and the pieces in calls of at most `PART` bytes. */
function* calls(blobs: Iterable<Stored>): Generator<(Piece & { size: number })[]> {
  let call: (Piece & { size: number })[] = [];
  let room = PART;
  for (const { id, size } of blobs) {
    let at = 0;
    do {
      const length = Math.min(size - at, room);
      call.push({ id, size, at, length });
      at += length;
      room -= length;
      if (!room) {
        yield call;
        call = [];
        room = PART;
      }
    } while (at < size);
  }
  if (call.length) yield call;
}

/** Each blob once. */
const distinct = (parts: Map<string, Stored>) =>
  new Map([...parts.values()].map((part) => [part.id, part])).values();

export function repositoryOf(server: VersionsServerApi, uri: string): Repository {
  return {
    exists: () => server.has(uri),
    versions: (max = 0) => server.versions(uri, max),
    async parts(id) {
      const found = await server.parts(uri, id);
      return found ? { number: found.number, parts: new Map(found.parts) } : undefined;
    },
    async read(parts) {
      const blobs = new Map<string, Uint8Array>();
      for (const pieces of calls(distinct(parts))) {
        const asked = pieces.map(({ id, at, length }) => ({ id, at, length }));
        const got = await server.read(uri, asked);
        pieces.forEach(({ id, size, at, length }, i) => {
          const bytes = got[i];
          if (bytes?.length !== length) throw new Error("A version's part could not be read");
          const blob = blobs.get(id) ?? new Uint8Array(size);
          blobs.set(id, blob);
          blob.set(bytes, at);
        });
      }
      // by its own names: "__proto__" is a name as any other
      const out: Parts = Object.create(null);
      for (const [path, { id }] of parts) out[path] = blobs.get(id) as Uint8Array;
      return out;
    },
    async save(parts, message, author, { keep, name }) {
      const stored = await storedOf(parts);
      const saving = { parts: [...stored], message, author, keep, ...(name ? { name } : {}) };
      const first = await server.save(uri, saving);
      if (!("missing" in first)) return first;
      const missing = new Set(first.missing);
      const bytesOf = new Map<string, Uint8Array>();
      const blobs: Stored[] = [];
      for (const [path, part] of stored)
        if (missing.delete(part.id)) {
          blobs.push(part);
          bytesOf.set(part.id, parts[path] as Uint8Array);
        }
      for (const pieces of calls(blobs)) {
        const sent = pieces.map(({ id, size, at, length }): Sent => {
          const bytes = bytesOf.get(id) as Uint8Array;
          // a copy: a call carries the whole buffer behind a view
          return { id, size, at, bytes: bytes.slice(at, at + length) };
        });
        await server.write(uri, sent);
      }
      const saved = await server.save(uri, saving);
      if ("missing" in saved) throw new Error("The version's parts could not be stored");
      return saved;
    },
    name: (version, name, author) => server.name(uri, version, name, author),
    moveTo: (to) => server.move(uri, to),
    diff(path, older, newer) {
      // a copy, as in `save`
      const side = newer?.bytes ? { ...newer, bytes: newer.bytes.slice() } : newer;
      return server.diff(uri, path, older ?? null, side ?? null);
    },
  };
}
