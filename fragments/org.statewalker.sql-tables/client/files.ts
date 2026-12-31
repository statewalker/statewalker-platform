// The files of a question in the page: read as its member through the page's content route, and open
// as tables in the page's own engine. They are read again only when one of them changed.

import { PAGE_BYTES } from "../src/engine/kinds.js";
import type { Source } from "../src/sources.js";
import { EngineProblem, type GivenFile, type Opened, PageEngine } from "./engine.js";
import { readFile, statFile } from "./page.js";

/** The size of a source's content, and what tells it from another's; undefined for one that is not
 * there, or that the member may not read. */
const statSource = (source: Source) => statFile(source.uri);
const readSource = (source: Source): Promise<Uint8Array | undefined> =>
  readFile(source.uri).catch(() => undefined);

export interface Reading {
  /** The cells of an Excel file's tables, by the tab's name. */
  cells?: Record<string, string>;
  /** Another number reads the files again though none changed. */
  tries?: number;
  /** They are read now, as they are not those that are open. */
  reads?(): void;
  /** The engine is another one from now on: what ran in the last is ended. */
  replaced?(): void;
}

export class OpenFiles {
  /** The engine that has them; undefined until they are read, and when they could not be. */
  engine: PageEngine | undefined;
  #turn = 0;
  /** What is open, and the bytes read for it. */
  #of = "";
  #bytes = new Map<string, Uint8Array>();

  /** The tables of `sources`: "same" when they are open already; undefined when other files were asked
   * meanwhile, or none any more. Files that can't be asked are an `EngineProblem`: "no-files",
   * "too-large", "unread", or what the engine says. */
  async read(
    sources: readonly Source[],
    { cells = {}, tries = 0, reads, replaced }: Reading = {},
  ): Promise<Opened | "same" | undefined> {
    const turn = ++this.#turn;
    const live = () => turn === this.#turn;
    try {
      const stats = await Promise.all(sources.map(statSource));
      if (!live()) return;
      if (!sources.length) throw new EngineProblem("no-files", "");
      if (stats.reduce((sum, s) => sum + (s?.size ?? 0), 0) > PAGE_BYTES)
        throw new EngineProblem("too-large", "");
      const of = JSON.stringify([sources, cells, stats.map((s) => s?.stamp), tries]);
      if (this.engine && this.#of === of) return "same";
      reads?.();
      const keys = sources.map((s, i) => `${stats[i]?.stamp} ${s.uri}`);
      const files = await Promise.all(
        sources.map(async (source, i): Promise<GivenFile> => {
          const { uri, name, tables } = source;
          const bytes =
            stats[i] && (this.#bytes.get(keys[i] as string) ?? (await readSource(source)));
          if (!bytes && !tables && sources.length === 1) throw new EngineProblem("unread", "");
          return {
            id: uri,
            name,
            ranges: cells,
            ...(tables && { tables }),
            ...(bytes && { bytes }),
          };
        }),
      );
      if (!live()) return;
      this.engine?.close();
      const next = new PageEngine();
      this.engine = next;
      // none are open until they are read, whatever happens meanwhile
      this.#of = "";
      replaced?.();
      const opened = await next.open(files);
      if (!live()) return void next.close();
      this.#of = of;
      this.#bytes = new Map(
        files.flatMap(({ bytes }, i) => (bytes ? [[keys[i] as string, bytes]] : [])),
      );
      return opened;
    } catch (e) {
      if (!live()) return;
      this.close();
      throw e;
    }
  }

  close(): void {
    this.#turn++;
    this.engine?.close();
    this.engine = undefined;
  }
}
