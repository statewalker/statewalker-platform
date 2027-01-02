// A store for big files (statewalker/statewalker-root#1368): what does not fit a Durable Object's
// storage, such as a map of a country. Every host gives one, with the interface of Cloudflare's R2:
// an R2 bucket on Cloudflare, workerd's and CellB's own R2 elsewhere, in the host's data folder or
// in a browser's files. A fragment that declares `bindings: { bigFiles: true }` reaches its own
// files as `ctx.bigFiles`, and in its Workflows as `this.env.bigFiles`.
//
// The files are the fragment's on this host: every app runtime and every user of the host sees the
// same ones, and removing an app runtime leaves them. So the fragment decides who may read, add and
// delete them, and keeps nothing there that is one person's.
//
// A file appears whole or not at all: it is written at once (`put`), or in parts that nobody can
// read before `complete`. `./big-files` (big-files-download.ts) has the Workflow that downloads one.

/** The least size of a part, but the last one. */
export const MIN_PART = 5 * 2 ** 20;
/** The largest part, and the most that one `read` answers. */
export const MAX_PART = 64 * 2 ** 20;
/** The most parts of a file. */
export const MAX_PARTS = 10_000;

/** What is known of a stored file. */
export interface BigFileInfo {
  name: string;
  size: number;
  /** Changes whenever the file is written. */
  etag: string;
  uploaded: Date;
  /** What its writer noted with it. */
  metadata: Record<string, string>;
}

/** A part that was put: `complete` takes them all. */
export interface BigFilePart {
  partNumber: number;
  etag: string;
}

/** A fragment's big files (`ctx.bigFiles`). A name is a path, such as `maps/paris.pmtiles`. */
export interface BigFiles {
  /** What is known of a file; undefined when there is none. */
  head(name: string): Promise<BigFileInfo | undefined>;
  /** The files whose name starts with `prefix`, by name; one that begins with a dot, as the notes
   * of a download do, only when `prefix` does too. */
  list(prefix?: string): Promise<BigFileInfo[]>;
  /** The file's bytes, or `length` of them from `offset` (fewer at its end), at most 64 MiB;
   * undefined when there is no such file. */
  read(
    name: string,
    range?: { offset: number; length: number },
  ): Promise<Uint8Array<ArrayBuffer> | undefined>;
  /** Writes a small file at once, in place of the one of that name. */
  put(name: string, bytes: Uint8Array, metadata?: Record<string, string>): Promise<BigFileInfo>;
  /** Starts writing a file in parts; answers the upload's id. */
  begin(name: string, metadata?: Record<string, string>): Promise<string>;
  /** Puts part `partNumber` (from 1). All parts but the last have one size, from 5 to 64 MiB. */
  putPart(
    name: string,
    upload: string,
    partNumber: number,
    bytes: Uint8Array,
  ): Promise<BigFilePart>;
  /** Makes the file of its parts, in place of the one of that name. */
  complete(name: string, upload: string, parts: readonly BigFilePart[]): Promise<BigFileInfo>;
  /** Drops an upload and its parts. One nobody ends is dropped by the host after a day or more. */
  abort(name: string, upload: string): Promise<void>;
  /** Deletes files; those that are not there are passed over. */
  delete(names: string | readonly string[]): Promise<void>;
}

/** An object of a bucket, as R2 describes it. */
export interface BucketObject {
  key: string;
  size: number;
  etag: string;
  uploaded: Date;
  customMetadata?: Record<string, string>;
}

/** What the platform uses of an R2 bucket: a host's binding `BIG_FILES`. */
export interface BigFilesBucket {
  head(key: string): Promise<BucketObject | null>;
  get(
    key: string,
    options?: { range?: { offset: number; length: number } },
  ): Promise<(BucketObject & { arrayBuffer(): Promise<ArrayBuffer> }) | null>;
  put(
    key: string,
    value: Uint8Array,
    options?: { customMetadata?: Record<string, string> },
  ): Promise<BucketObject | null>;
  delete(keys: string | string[]): Promise<void>;
  list(options?: {
    prefix?: string;
    cursor?: string;
    include?: string[];
  }): Promise<{ objects: BucketObject[]; truncated: boolean; cursor?: string }>;
  createMultipartUpload(
    key: string,
    options?: { customMetadata?: Record<string, string> },
  ): Promise<{ uploadId: string }>;
  resumeMultipartUpload(
    key: string,
    uploadId: string,
  ): {
    uploadPart(partNumber: number, value: Uint8Array): Promise<BigFilePart>;
    complete(parts: BigFilePart[]): Promise<BucketObject>;
    abort(): Promise<void>;
  };
}

/** The most keys one `delete` of R2 takes. */
const DELETE_AT_ONCE = 1000;
const encoder = new TextEncoder();

/** `name`, checked: a path whose segments are neither empty nor `.` or `..`. */
function checked(name: string): string {
  if (
    typeof name !== "string" ||
    // biome-ignore lint/suspicious/noControlCharactersInRegex: none may be in a name
    /[\u0000-\u001f\u007f\\]/.test(name) ||
    name.split("/").some((s) => s === "" || s === "." || s === "..") ||
    encoder.encode(name).length > 800
  )
    throw new Error(`${JSON.stringify(name)} is not a big file's name`);
  return name;
}

/** `fragmentId`'s files in the host's bucket: under its id, and no others. */
export function bigFilesIn(bucket: BigFilesBucket, fragmentId: string): BigFiles {
  const root = `${fragmentId}/`;
  const keyOf = (name: string) => root + checked(name);
  const infoOf = (o: BucketObject): BigFileInfo => ({
    name: o.key.slice(root.length),
    size: o.size,
    etag: o.etag,
    uploaded: o.uploaded,
    metadata: { ...o.customMetadata },
  });
  const upload = (name: string, id: string) => bucket.resumeMultipartUpload(keyOf(name), id);
  const files: BigFiles = {
    async head(name) {
      const found = await bucket.head(keyOf(name));
      return found ? infoOf(found) : undefined;
    },
    async list(prefix = "") {
      const out: BigFileInfo[] = [];
      const own = prefix.startsWith(".");
      let cursor: string | undefined;
      do {
        const page = await bucket.list({
          prefix: root + prefix,
          include: ["customMetadata"],
          ...(cursor ? { cursor } : {}),
        });
        out.push(...page.objects.map(infoOf).filter((f) => own || !f.name.startsWith(".")));
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return out;
    },
    async read(name, range) {
      const key = keyOf(name);
      if (range && !(range.offset >= 0 && range.length >= 0 && range.length <= MAX_PART))
        throw new RangeError(`${name}: at most 64 MiB are read at once`);
      const get = async (part: { offset: number; length: number }) => {
        const body = await bucket.get(key, { range: part });
        return body ? new Uint8Array(await body.arrayBuffer()) : undefined;
      };
      if (range?.length)
        try {
          return await get(range);
        } catch (e) {
          // a range that starts at the file's end or beyond is an error of R2's
          const found = await bucket.head(key);
          if (found && range.offset < found.size) throw e;
          return found ? new Uint8Array(0) : undefined;
        }
      const found = await bucket.head(key);
      if (!found) return undefined;
      if (range || !found.size) return new Uint8Array(0);
      if (found.size > MAX_PART) throw new RangeError(`${name}: at most 64 MiB are read at once`);
      return get({ offset: 0, length: found.size });
    },
    async put(name, bytes, metadata) {
      const key = keyOf(name);
      const made = await bucket.put(key, bytes, metadata && { customMetadata: metadata });
      if (!made) throw new Error(`${name} was not written`);
      return { ...infoOf(made), metadata: { ...metadata } };
    },
    begin: async (name, metadata) =>
      (await bucket.createMultipartUpload(keyOf(name), metadata && { customMetadata: metadata }))
        .uploadId,
    async putPart(name, id, partNumber, bytes) {
      if (bytes.byteLength > MAX_PART) throw new RangeError(`${name}: a part is at most 64 MiB`);
      const part = await upload(name, id).uploadPart(partNumber, bytes);
      return { partNumber: part.partNumber, etag: part.etag };
    },
    complete: async (name, id, parts) =>
      infoOf(
        await upload(name, id).complete(
          parts.map(({ partNumber, etag }) => ({ partNumber, etag })),
        ),
      ),
    abort: async (name, id) => upload(name, id).abort(),
    async delete(names) {
      const keys = (typeof names === "string" ? [names] : names).map(keyOf);
      for (let i = 0; i < keys.length; i += DELETE_AT_ONCE)
        await bucket.delete(keys.slice(i, i + DELETE_AT_ONCE));
    },
  };
  return files;
}
