// Recordings as documents: the search, the wikis and `read-document` read what is said in them, in
// sections of about a minute. One not heard yet waits, and a job of the runtime hears those that wait
// one after the other (org.statewalker.ocr's background.ts). Its text is the one `transcribe` writes.

import { clock, Jobs, type Workspace } from "@statewalker/core.sdk";
import { type Background, resourceAt, work } from "@statewalker/fragment.ocr/background";
import { identify, lending } from "@statewalker/fragment.ocr/ranges";
import { type ContentDocument, FileContent } from "@statewalker/system.files/api";
import { blocksToMarkdown, documentOf, Unreadable } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import { LIMITS } from "./limits.js";
import { ServiceRefused } from "./service.js";
import { Listener, Listening } from "./tokens.js";
import { keyed, serviceFor } from "./way.js";
import { sectionsOf } from "./written.js";

/** The endings of the files that hold sound. */
export const EXTENSIONS = [
  ...["mp3", "m4a", "m4b", "aac", "wav", "ogg", "oga", "opus", "flac"],
  ...["mp4", "m4v", "mov", "webm", "mkv", "mka", "weba"],
].map((its) => `.${its}`);
export const RECORDINGS = new RegExp(`(${EXTENSIONS.join("|").replaceAll(".", "\\.")})$`, "i");

/** A recording by its content; a large one by its date too, as it may be edited where no sample of it
 * is taken: a part that was made silent must not stay in its text. */
export const identified = (content: FileContent) => identify(content);

/** The content's hash, without reading it again while the file is as it was. */
const hashes = new Map<string, string>();
export async function identifiedAs(uri: string, content: FileContent): Promise<string | undefined> {
  const stats = await content.files.stats(content.path);
  if (stats?.kind !== "file") return undefined;
  const key = `${stats.size} ${Number(stats.lastModified ?? 0)} ${uri}`;
  const hash = hashes.get(key) ?? (await identified(content))?.hash;
  hashes.delete(key);
  if (hash) hashes.set(key, hash);
  if (hashes.size > 100) hashes.delete(hashes.keys().next().value as string);
  return hash;
}

export const background = (ws: Workspace): Background => {
  const server = ws.requireFor(Listener, undefined);
  return {
    id: ID,
    server,
    identify: identified,
    async title() {
      const t = await ws.require(L10n).translator(ID);
      return t("listen", "Listen to recordings, for the search");
    },
    async read(key, content, size) {
      let by = await serviceFor(ws, "search");
      try {
        by &&= await keyed(ws, by);
      } catch (e) {
        // the vault is not open: they wait until its owner comes
        if (e instanceof ServiceRefused) return "away";
        throw e;
      }
      return lending(content, size, (file) => server.listen(key, file, undefined, by));
    },
  };
};

/** Whether recordings are heard for the search. */
export const listens = (ws: Workspace) => ws.requireFor(Listening, undefined).on();

/** What is said in the recording at `uri`; undefined when there is no such file. Throws `Unreadable`. */
export async function documentAt(ws: Workspace, uri: string): Promise<ContentDocument | undefined> {
  const content = resourceAt(ws, uri)?.get(FileContent);
  const stats = content && (await content.files.stats(content.path));
  if (!content || stats?.kind !== "file") return undefined;
  if (!ws.registry.has(Jobs.id) || !(await listens(ws))) throw new Unreadable("not-text");
  if (stats.size > LIMITS.size) throw new Unreadable("too-large");
  const its = await identified(content);
  if (!its) return undefined;
  const server = ws.requireFor(Listener, undefined);
  const found = await server.find(uri, its.hash);
  // no model is shipped: recordings are no documents here
  if (!found) throw new Unreadable("not-text");
  if (found.is === "waiting") {
    await work(ws, background(ws), found.job);
    throw new Unreadable("recognizing");
  }
  if (found.is === "failed") throw new Unreadable("not-on-this-host");
  if (found.trouble === "damaged") throw new Unreadable("damaged");
  // music, a film without words: that is no failure to tell of
  if (!found.phrases.length) throw new Unreadable("not-text");
  return documentOf(
    sectionsOf(found.phrases).map(({ start, paragraphs }) => {
      const title = clock(start);
      const blocks = (key: () => string) =>
        [title, ...paragraphs].map((text, i) => ({
          _type: "block" as const,
          _key: key(),
          style: i ? "normal" : "h2",
          markDefs: [],
          children: [{ _type: "span" as const, _key: key(), text, marks: [] }],
        }));
      return {
        key: `at-${Math.floor(start)}`,
        title,
        level: 2,
        place: { time: Math.floor(start) },
        blocks,
        markdown() {
          let n = 0;
          return blocksToMarkdown(blocks(() => `${n++}`));
        },
      };
    }),
  );
}

/** A person had the recording `hash` heard: what reads it as a document is told when its text is a
 * new one. */
export async function changed(ws: Workspace, hash: string): Promise<void> {
  if (!(await listens(ws))) return;
  const its = await ws.requireFor(Listener, undefined).changed(hash);
  if (its) await work(ws, background(ws), its.job);
}
