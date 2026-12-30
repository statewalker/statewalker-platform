// Three folders as one: two versions over the base they come from, each any FilesApi. The overlay
// is a FilesApi itself, read-only: it lists every file that any of the three has, a deleted one
// too, and each entry says what became of it on either side (`Compared`). Two plain folders are
// compared with the base being the right one. No platform code: it runs wherever a FilesApi does.
//
// A file is the same when its bytes are, whatever its times say. One changed on both sides is
// merged line by line as git does: it is a conflict only where git would find one.

import { mergeLines } from "@statewalker/vcs-utils/diff";
import { makeProjectIgnore } from "@statewalker/webrun-builder";
import {
  comparePaths,
  type FileEntryInfo,
  type FileEntryStats,
  type FileInfo,
  type FileStats,
  type FilesApi,
  type ListOptions,
  type ReadOptions,
  tryReadFile,
  tryReadText,
} from "@statewalker/webrun-files";

/** What became of a file of the base on one side. */
export type SideState = "same" | "changed" | "new" | "deleted";
/** What became of it on both together. */
export type OverlayState = SideState | "conflict";

export interface Compared {
  /** The file's path in the folders, without a slash at the start. */
  path: string;
  state: OverlayState;
  left: SideState;
  right: SideState;
  /** Changed on both sides, in different places: git would merge it by itself. */
  merges?: true;
}
/** An entry of the overlay's listing: a file says what became of it. */
export type OverlayInfo = FileInfo & { compared?: Compared };

/** The files at one path. */
export interface Row {
  path: string;
  left?: FileEntryStats;
  base?: FileEntryStats;
  right?: FileEntryStats;
  /** The places that have a folder there. */
  folders?: Set<Place>;
  /** Those whose folder has files that the base has not. */
  made?: Set<Place>;
}

export interface OverlayOptions {
  left: FilesApi;
  right: FilesApi;
  /** The version both come from; the right one when absent. */
  base?: FilesApi;
  /** Answers from memory what comparing a file told, or finds it out: whether it is the same in two
   * places, or whether its versions in all three merge. */
  recall?: (row: Row, places: readonly Place[], find: () => Promise<boolean>) => Promise<boolean>;
  /** The most files it takes (20,000 when absent): with more, `TooMany` is thrown. */
  most?: number;
}
export class TooMany extends Error {
  constructor(readonly most: number) {
    super(`There are more than ${most} files to compare`);
  }
}
export type Place = "left" | "base" | "right";
const PLACES: readonly Place[] = ["left", "base", "right"];

/** Folders never looked into: a repository's own data, and installed packages. */
const LEFT_OUT = new Set([".git", "node_modules"]);
/** A larger file is not merged (bytes): both sides changed it, so it is a conflict. A
 * merge holds up everything else: this much takes up to 3 s where most lines are alike. */
const MAX_MERGED = 200_000;
/** After every path of a folder, in a listing's order. */
const LAST = "\u{10FFFF}";

const clean = (path: string) => path.replace(/^\/+|\/+$/g, "");
const isBinary = (bytes: Uint8Array) => bytes.subarray(0, 8192).includes(0);

/** Whether two streams give the same bytes, however they are cut. */
export async function sameBytes(
  one: AsyncIterable<Uint8Array>,
  other: AsyncIterable<Uint8Array>,
): Promise<boolean> {
  const streams = [one, other].map((s) => ({
    it: s[Symbol.asyncIterator](),
    have: new Uint8Array() as Uint8Array,
    done: false,
  })) as [Cut, Cut];
  type Cut = { it: AsyncIterator<Uint8Array>; have: Uint8Array; done: boolean };
  const fill = async (s: Cut) => {
    while (!s.have.length && !s.done) {
      const next = await s.it.next();
      if (next.done) s.done = true;
      else s.have = next.value;
    }
  };
  const [a, b] = streams;
  try {
    for (;;) {
      await Promise.all([fill(a), fill(b)]);
      if (!a.have.length || !b.have.length) return a.have.length === b.have.length;
      const n = Math.min(a.have.length, b.have.length);
      for (let i = 0; i < n; i++) if (a.have[i] !== b.have[i]) return false;
      a.have = a.have.subarray(n);
      b.have = b.have.subarray(n);
    }
  } finally {
    // (the one that was not read to its end lets go of its file)
    await Promise.all(streams.map((s) => (s.done ? undefined : s.it.return?.())));
  }
}

const sideOf = (row: Row, side: "left" | "right", same: boolean): SideState => {
  if (!row.base) return row[side] ? "new" : "same";
  return row[side] ? (same ? "same" : "changed") : "deleted";
};

/** What became of a file, by what is the same as the base; undefined when both sides changed it, so
 * that the two must be compared. */
function settled(row: Row, sameLeft: boolean, sameRight: boolean): Compared | undefined {
  const { path, made } = row;
  const [left, right] = [sideOf(row, "left", sameLeft), sideOf(row, "right", sameRight)];
  // a file on one side where the other put files in a folder: they cannot both be there
  const clash = (is: SideState, other: "left" | "right") =>
    (is === "new" || is === "changed") && made?.has(other);
  if (clash(left, "right") || clash(right, "left")) return { path, state: "conflict", left, right };
  if (left === "same" || right === "same" || !(row.left || row.right))
    return { path, state: left === "same" ? right : left, left, right };
  return undefined;
}

export class OverlayFiles implements FilesApi {
  readonly #files: Record<Place, FilesApi>;
  readonly #recall: NonNullable<OverlayOptions["recall"]>;
  readonly #most: number;
  /** Files left out by the last `rows`, for `.gitignore` or `.projectignore` names them. */
  ignored = 0;

  constructor({ left, right, base = right, recall, most = 20_000 }: OverlayOptions) {
    this.#files = { left, base, right };
    this.#recall = recall ?? ((_row, _places, find) => find());
    this.#most = most;
  }

  // ---- the comparison ----

  /** The files of the three folders by their paths, not compared yet; those of `path` alone, a
   * folder, when it is given. A file only one of the places has is left out when an ignore file
   * at the top of any of them names it: what a build made is no change. */
  async rows(path = ""): Promise<Row[]> {
    const rows = new Map<string, Row>();
    const { base, right } = this.#files;
    const places = PLACES.filter((p) => p !== "base" || base !== right);
    await Promise.all(
      places.map(async (place) => {
        for await (const info of this.#list(place, clean(path))) {
          if (info.kind !== "file") continue;
          const key = clean(info.path);
          let row = rows.get(key);
          if (!row) {
            if (rows.size >= this.#most) throw new TooMany(this.#most);
            row = { path: key };
            rows.set(key, row);
          }
          row[place] = { kind: "file", size: info.size, lastModified: info.lastModified };
        }
      }),
    );
    if (base === right) for (const row of rows.values()) if (row.right) row.base = row.right;
    const ignores = await this.#ignores();
    this.ignored = 0;
    const kept = [...rows.values()].filter((row) => {
      const alone = places.filter((place) => row[place]).length === 1;
      const out = alone && ignores.some((ignored) => ignored(row.path));
      if (out) this.ignored++;
      return !out;
    });
    for (const row of kept)
      for (let at = row.path.lastIndexOf("/"); at > 0; at = row.path.lastIndexOf("/", at - 1)) {
        const above = rows.get(row.path.slice(0, at));
        if (!above) continue;
        above.folders ??= new Set();
        for (const place of PLACES) {
          if (!row[place]) continue;
          above.folders.add(place);
          if (!row.base) above.made = new Set(above.made).add(place);
        }
      }
    return kept.sort((a, b) => comparePaths(a.path, b.path));
  }

  async #ignores() {
    const files = [...new Set(Object.values(this.#files))];
    const texts = await Promise.all(
      files.flatMap((f) =>
        ["/.gitignore", "/.projectignore"].map((path) => tryReadText(f, path).catch(() => "")),
      ),
    );
    return [...new Set(texts.filter(Boolean))].map((text) => makeProjectIgnore(text));
  }

  /** A place's entries under a folder; what is left out is passed over, not read. */
  async *#list(place: Place, folder: string): AsyncGenerator<FileInfo> {
    let after: string | undefined;
    for (;;) {
      let out: string | undefined;
      const options = { recursive: true, ...(after ? { after } : {}) };
      for await (const info of this.#files[place].list(`/${folder}`, options)) {
        const names = clean(info.path).split("/");
        const at = names.findIndex((name) => LEFT_OUT.has(name));
        if (at < 0) yield info;
        // (the folder's own entry comes before others that sort ahead of what is in it)
        else if (at < names.length - 1) {
          out = `/${names.slice(0, at + 1).join("/")}/${LAST}`;
          break;
        }
      }
      if (out === undefined) return;
      after = out;
    }
  }

  /** The files at `path`, looked up alone. */
  async row(path: string): Promise<Row> {
    const at = clean(path);
    const row: Row = { path: at };
    await Promise.all(
      PLACES.map(async (place) => {
        const stats = await this.#files[place].stats(`/${at}`);
        if (stats?.kind === "file") row[place] = stats;
        else if (stats) row.folders = new Set(row.folders).add(place);
      }),
    );
    for (const [side, other] of [
      ["left", "right"],
      ["right", "left"],
    ] as const)
      if (row[side] && row.folders?.has(other) && (await this.#makes(other, at)))
        row.made = new Set(row.made).add(other);
    return row;
  }

  /** Whether a side's folder has a file that the base has not. */
  async #makes(side: Place, folder: string): Promise<boolean> {
    const { base } = this.#files;
    if (this.#files[side] === base) return false;
    for await (const { kind, path } of this.#list(side, folder))
      if (kind === "file" && (await base.stats(path))?.kind !== "file") return true;
    return false;
  }

  /** What is told of a file without reading it; undefined when its bytes must say. */
  glance(row: Row): Compared | undefined {
    const left = this.#glance(row, "left");
    const right = this.#glance(row, "right");
    if (left === undefined || right === undefined) return undefined;
    return settled(row, left, right);
  }

  /** Whether a side has the base's bytes, where the sizes say it. */
  #glance(row: Row, place: Place, other: Place = "base"): boolean | undefined {
    const [one, two] = [row[place], row[other]];
    if (!one || !two) return one === two;
    if (this.#files[place] === this.#files[other]) return true;
    if (one.size !== two.size) return false;
    return one.size === 0 ? true : undefined;
  }

  async #is(row: Row, place: Place, other: Place = "base"): Promise<boolean> {
    const known = this.#glance(row, place, other);
    if (known !== undefined) return known;
    const at = `/${row.path}`;
    return this.#recall(row, [place, other], () =>
      sameBytes(this.#files[place].read(at), this.#files[other].read(at)),
    );
  }

  /** What became of a file, its bytes read where nothing else says it. */
  async compare(row: Row): Promise<Compared> {
    const [l, r] = await Promise.all([this.#is(row, "left"), this.#is(row, "right")]);
    const told = settled(row, l, r);
    if (told) return told;
    const { path } = row;
    const [left, right] = [sideOf(row, "left", l), sideOf(row, "right", r)];
    // both changed it: to the same?
    if (await this.#is(row, "left", "right")) return { path, state: left, left, right };
    const merges = await this.#recall(row, PLACES, async () => {
      const merged = await this.#merge(row);
      return !!merged && !merged.conflicts;
    });
    return merges
      ? { path, state: "changed", left, right, merges: true }
      : { path, state: "conflict", left, right };
  }

  /** The two versions of a file both sides changed, as git merges them, with its marks around what
   * conflicts; undefined where there are no lines to merge. */
  async #merge(row: Row) {
    if (!row.left || !row.right) return undefined;
    if (PLACES.some((p) => (row[p]?.size ?? 0) > MAX_MERGED)) return undefined;
    const [left, base, right] = (await Promise.all(
      PLACES.map(async (p) =>
        row[p] ? await tryReadFile(this.#files[p], `/${row.path}`) : new Uint8Array(),
      ),
    )) as (Uint8Array | undefined)[];
    if (!left || !base || !right || [left, base, right].some(isBinary)) return undefined;
    return mergeLines(base, left, right, { oursLabel: "left", theirsLabel: "right" });
  }

  // ---- the FilesApi ----

  /** The bytes a file has here: the changed version's; of one both sides changed, the merged ones
   * (the left one's where there are no lines to merge); of a deleted one, the base's. */
  async #content(row: Row, compared: Compared): Promise<Place | Uint8Array> {
    const { left, right } = compared;
    const both = left !== "same" && right !== "same";
    if (both && (compared.merges || compared.state === "conflict")) {
      const merged = await this.#merge(row);
      if (merged) return merged.content;
    }
    const at = left === "same" ? "right" : "left";
    if (row[at]) return at;
    return row.right && right !== "same" ? "right" : "base";
  }

  async #stats(row: Row, compared: Compared): Promise<FileEntryStats> {
    const content = await this.#content(row, compared);
    if (typeof content === "string") return row[content] as FileEntryStats;
    const times = [row.left, row.right].map((s) => s?.lastModified ?? 0);
    return { kind: "file", size: content.length, lastModified: Math.max(...times) };
  }

  async *list(path: string, { recursive, after }: ListOptions = {}): AsyncIterable<OverlayInfo> {
    const folder = clean(path);
    const under = folder && `${folder}/`;
    const found = new Map<string, Row | undefined>();
    for (const row of await this.rows(folder)) {
      const names = row.path.slice(under.length).split("/");
      for (let i = 1; i < names.length; i++) {
        const at = `/${under}${names.slice(0, i).join("/")}`;
        if (recursive || i === 1) found.set(at, undefined);
      }
      // (where another place has a folder, the folder is listed)
      if ((recursive || names.length === 1) && !row.folders?.size) found.set(`/${row.path}`, row);
    }
    for (const [at, row] of [...found].sort(([a], [b]) => comparePaths(a, b))) {
      if (after !== undefined && comparePaths(at, after) <= 0) continue;
      const name = at.slice(at.lastIndexOf("/") + 1);
      if (!row) yield { kind: "directory", name, path: at };
      else {
        const compared = await this.compare(row);
        const stats = await this.#stats(row, compared);
        yield { ...stats, name, path: at, compared } as FileEntryInfo & { compared: Compared };
      }
    }
  }

  async stats(path: string): Promise<(FileStats & { compared?: Compared }) | undefined> {
    const kinds = await Promise.all(PLACES.map((p) => this.#files[p].stats(`/${clean(path)}`)));
    if (kinds.some((s) => s?.kind === "directory")) return { kind: "directory" };
    if (!kinds.some(Boolean)) return undefined;
    const row = await this.row(path);
    const compared = await this.compare(row);
    return { ...(await this.#stats(row, compared)), compared };
  }

  async exists(path: string): Promise<boolean> {
    return (await this.stats(path)) !== undefined;
  }

  async *read(path: string, options?: ReadOptions): AsyncIterable<Uint8Array> {
    const row = await this.row(path);
    if (!PLACES.some((p) => row[p])) return;
    const content = await this.#content(row, await this.compare(row));
    if (typeof content === "string") yield* this.#files[content].read(`/${row.path}`, options);
    else {
      const start = options?.start ?? 0;
      yield content.subarray(
        start,
        options?.length === undefined ? undefined : start + options.length,
      );
    }
  }

  #refused = (): Promise<never> =>
    Promise.reject(
      new Error("A comparison of folders is read-only: change the folders themselves"),
    );
  // (each refuses whatever it is given)
  write: FilesApi["write"] = this.#refused;
  mkdir: FilesApi["mkdir"] = this.#refused;
  remove: FilesApi["remove"] = this.#refused;
  move: FilesApi["move"] = this.#refused;
  copy: FilesApi["copy"] = this.#refused;
}
