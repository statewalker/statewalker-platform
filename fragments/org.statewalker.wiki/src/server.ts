// The wiki fragment's server half: every wiki's index, kept in the fragment's instance (one per app
// runtime), so it survives the runtime's sleep and is only brought up to date, never rebuilt. A
// document is one key (`doc/<wiki>/<path>`: its hash, mtime, size and sections). A search answers
// only what the caller may read (`access.check`); the runtime drops a hidden URI again.

import { defineServer, type FragmentLink, type Kv } from "@statewalker/core.kernel";
import { type IndexedDoc, rank, type Section } from "./index-core.js";

/** What the index keeps of a document. */
export interface StoredDoc {
  path: string;
  hash: string;
  mtime?: number;
  size?: number;
  sections: Section[];
}

const docKey = (wiki: string, path: string) => `doc/${wiki}/${path}`;
const docsOf = (kv: Kv, wiki: string): StoredDoc[] =>
  kv.list(`doc/${wiki}/`).map(([, v]) => v as StoredDoc);
const uriOf = (wiki: string, path: string) => `resource://${wiki}/${path}`;

export const server = defineServer({
  /** A wiki's documents as the scan compares them: no sections. */
  docs: ({ kv }, wiki: string): Omit<StoredDoc, "sections">[] =>
    docsOf(kv, wiki).map(({ path, hash, mtime, size }) => ({ path, hash, mtime, size })),
  put: ({ kv }, wiki: string, doc: StoredDoc): void => kv.put(docKey(wiki, doc.path), doc),
  /** A document touched, not changed: its mtime and size only. */
  touch: ({ kv }, wiki: string, path: string, mtime?: number, size?: number): void => {
    const doc = kv.get<StoredDoc>(docKey(wiki, path));
    if (doc) kv.put(docKey(wiki, path), { ...doc, mtime, size });
  },
  remove: ({ kv }, wiki: string, paths: string[]): void => {
    for (const path of paths) kv.delete(docKey(wiki, path));
  },
  scanned: ({ kv }, wiki: string, at: number): void => kv.put(`indexed/${wiki}`, at),
  stats: ({ kv }, wikis: string[]) =>
    wikis.map((id) => {
      const docs = docsOf(kv, id);
      return {
        id,
        documents: docs.length,
        sections: docs.reduce((n, d) => n + d.sections.length, 0),
        indexed: kv.get<number>(`indexed/${id}`),
      };
    }),
  /** Which of `uris` the caller may read. */
  visible: async ({ access }, uris: string[]): Promise<string[]> => {
    const allowed = await access.check(uris);
    return uris.filter((u) => allowed[u] !== "hidden");
  },
  /** A document's section, for a citation; undefined when the caller may not read it. */
  section: async ({ kv, access }, wiki: string, path: string, key: string) => {
    const doc = kv.get<StoredDoc>(docKey(wiki, path));
    const section = doc?.sections.find((s) => s.key === key) ?? doc?.sections[0];
    if (!doc || !section) return undefined;
    const uri = uriOf(wiki, path);
    if ((await access.check([uri]))[uri] === "hidden") return undefined;
    return { uri, path, ...section };
  },
  search: async ({ kv, access }, wikis: string[], query: string, limit: number) => {
    const docs: (IndexedDoc & { wiki: string })[] = wikis.flatMap((wiki) =>
      docsOf(kv, wiki).map((d) => ({ wiki, uri: uriOf(wiki, d.path), ...d })),
    );
    const allowed = await access.check(docs.map((d) => d.uri));
    const visible = docs.filter((d) => allowed[d.uri] !== "hidden");
    const wikiOf = new Map(visible.map((d) => [d.uri, d.wiki]));
    return rank(visible, query, limit).map((hit) => ({ ...hit, wiki: wikiOf.get(hit.uri) ?? "" }));
  },
});

export type Link = FragmentLink<typeof server>;
