// What every reader of a file's content shares (the `MarkdownAdapter`s of this fragment and of
// others): why a file can't be read, a document made of its sections, and the sections' keys.

import { MAX_TITLE, sectionKeys } from "../addresses.js";
import type {
  ContentBlock,
  ContentDocument,
  DocumentSection,
  FileContent,
  NotEditedCode,
  UnreadableReason,
} from "../api.js";

export { MAX_TITLE, sectionKeys };

const NEVER_TEXT =
  /\.(png|jpe?g|jfif|gif|webp|avif|hei[cf]|bmp|ico|tiff?|psd|raw|mp[34]|m4[av]|mov|avi|mkv|webm|wav|flac|og[agv]|opus|aac|zip|gz|tgz|bz2|xz|zst|7z|rar|tar|jar|war|iso|dmg|exe|dll|so|dylib|bin|o|a|class|pyc|wasm|woff2?|ttf|otf|eot|sqlite3?|db|parquet|safetensors|onnx)$/i;
/** Whether a file is, by its name, of a kind that holds no text (a picture, a film, an archive, a
 * program): it needs not be read to know. */
export const neverText = (path: string) => NEVER_TEXT.test(path);

/** The longest text read as a document, in characters. */
export const MAX_CONTENT = 2_000_000;

/** A file that can't be read as a document, and why. Known by its name: each fragment has its own
 * copy of this module. */
export class Unreadable extends Error {
  readonly reason: UnreadableReason;
  constructor(reason: UnreadableReason) {
    super(`The file can't be read as text (${reason})`);
    this.name = "Unreadable";
    this.reason = reason;
  }
}
/** Why reading failed; undefined for a failure of another kind. */
export const unreadableReason = (e: unknown): UnreadableReason | undefined =>
  e instanceof Error && e.name === "Unreadable" ? (e as Unreadable).reason : undefined;

/** Why a document was left as it is: a code and the data of an error of `EditDocument`. Known by its
 * name, as `Unreadable`. */
export class NotEdited extends Error {
  readonly code: NotEditedCode;
  readonly data: { edit: number; [field: string]: string | number };
  constructor(code: NotEditedCode, data: NotEdited["data"]) {
    super(`The document was not changed (${code})`);
    this.name = "NotEdited";
    this.code = code;
    this.data = data;
  }
}
/** The refusal in `e`; undefined for a failure of another kind. */
export const notEdited = (e: unknown): NotEdited | undefined =>
  e instanceof Error && e.name === "NotEdited" ? (e as NotEdited) : undefined;

/** A file's bytes, refused before they are read when there are more than `limit`; undefined when
 * there is no file. */
export async function readBytes(
  content: FileContent,
  limit = MAX_CONTENT * 4,
): Promise<Uint8Array | undefined> {
  const stats = await content.files.stats(content.path);
  if (stats?.kind === "file" && stats.size > limit) throw new Unreadable("too-large");
  return content.bytes();
}

/** A file's bytes as text: UTF-8, UTF-16 with its mark, else Windows-1252. */
export function decodeText(bytes: Uint8Array): string {
  // at most four bytes a character: no need to decode what is too long
  if (bytes.length > MAX_CONTENT * 4) throw new Unreadable("too-large");
  const utf16 =
    bytes[0] === 0xff && bytes[1] === 0xfe
      ? "utf-16le"
      : bytes[0] === 0xfe && bytes[1] === 0xff
        ? "utf-16be"
        : undefined;
  if (!utf16 && bytes.subarray(0, 8192).includes(0)) throw new Unreadable("not-text");
  let text: string;
  try {
    text = new TextDecoder(utf16 ?? "utf-8", { fatal: !utf16 }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  if (text.length > MAX_CONTENT) throw new Unreadable("too-large");
  return text.replace(/\r\n?/g, "\n");
}

/** A section and how its content is made, when it is asked for. */
export interface SectionSource extends DocumentSection {
  /** Its blocks, their keys made by `key`. */
  blocks(key: () => string): ContentBlock[];
  markdown(): string;
}

/** The document `sources` make, one after another; `whole`, its Markdown when that is not theirs
 * joined. */
export function documentOf(
  sources: readonly SectionSource[],
  whole?: () => string,
): ContentDocument {
  const made = new Map<SectionSource, ContentBlock[]>();
  const blocksOf = (source: SectionSource, i: number) => {
    let blocks = made.get(source);
    if (!blocks) {
      let n = 0;
      blocks = source.blocks(() => `${i}-${n++}`);
      made.set(source, blocks);
    }
    return blocks;
  };
  const places = new Map(sources.map(({ key }, i) => [key, i]));
  const only = (section: string) => {
    const i = places.get(section) ?? -1;
    const source = sources[i];
    if (!source) throw new Error(`No section "${section}"`);
    return { source, i };
  };
  return {
    sections: sources.map(({ key, title, level, place, code }) => ({
      key,
      title: title.slice(0, MAX_TITLE),
      level,
      place,
      ...(code ? { code } : {}),
    })),
    blocks(section) {
      if (section === undefined) return sources.flatMap(blocksOf);
      const { source, i } = only(section);
      return blocksOf(source, i);
    },
    markdown(section) {
      if (section !== undefined) return only(section).source.markdown();
      return whole
        ? whole()
        : sources
            .map((s) => s.markdown().trim())
            .filter(Boolean)
            .join("\n\n");
    },
  };
}
