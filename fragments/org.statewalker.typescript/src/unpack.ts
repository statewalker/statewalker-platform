// A package's archive (a compressed tar) read as it comes, from a registry nobody here vouches for:
// what is not wanted is passed over and never held, and there is a limit to what it unpacks to.

/** Where an archive is over a limit. */
export const TOO_LARGE = "too large";

/** The most bytes an archive may unpack to, wanted or not. */
const MAX_UNPACKED = 150_000_000;
/** The most bytes of what the archive says about its own entries (a long path). */
const MAX_HEADER = 65_536;
const BLOCK = 512;

/** `body`, or an error once it is over `limit` bytes. */
export const atMost = (limit: number) => {
  let size = 0;
  return new TransformStream<Uint8Array<ArrayBuffer>, Uint8Array<ArrayBuffer>>({
    transform(chunk, controller) {
      size += chunk.length;
      if (size > limit) throw new Error(TOO_LARGE);
      controller.enqueue(chunk);
    },
  });
};

/** Takes exactly so many bytes of a stream at a time. */
function reading(stream: ReadableStream<Uint8Array>) {
  const reader = stream.getReader();
  let chunk = new Uint8Array(0);
  /** The next `size` bytes, given to `keep` piece by piece; false where the stream ends before. */
  const pass = async (size: number, keep?: (part: Uint8Array) => void): Promise<boolean> => {
    for (let left = size; left > 0; ) {
      if (!chunk.length) {
        const { done, value } = await reader.read();
        if (done) return false;
        chunk = value as Uint8Array<ArrayBuffer>;
        continue;
      }
      const part = chunk.subarray(0, left);
      chunk = chunk.subarray(part.length);
      left -= part.length;
      keep?.(part);
    }
    return true;
  };
  return {
    pass,
    async take(size: number): Promise<Uint8Array | undefined> {
      const all = new Uint8Array(size);
      let at = 0;
      const whole = await pass(size, (part) => {
        all.set(part, at);
        at += part.length;
      });
      return whole ? all : undefined;
    },
    cancel: () => reader.cancel().catch(() => undefined),
  };
}

const textOf = (bytes: Uint8Array) => {
  const end = bytes.indexOf(0);
  return new TextDecoder().decode(end < 0 ? bytes : bytes.subarray(0, end));
};

/** The files of a compressed tar, each path without the one folder an archive of npm holds, and the
 * text of those `wanted`. */
export async function* unpack(
  archive: ReadableStream<Uint8Array<ArrayBuffer>>,
  wanted: (path: string, size: number) => boolean,
): AsyncGenerator<{ path: string; text?: string }> {
  const { take, pass, cancel } = reading(
    archive.pipeThrough(new DecompressionStream("gzip")).pipeThrough(atMost(MAX_UNPACKED)),
  );
  try {
    let long: string | undefined;
    for (;;) {
      const head = await take(BLOCK);
      // the end: an empty block, or no more
      if (!head?.[0]) return;
      const field = (from: number, size: number) => textOf(head.subarray(from, from + size));
      const digits = field(124, 12).trim();
      if (!/^[0-7]*$/.test(digits)) throw new Error("Not an archive");
      const size = Number.parseInt(digits || "0", 8);
      const rest = (BLOCK - (size % BLOCK)) % BLOCK;
      const kind = String.fromCharCode(head[156] ?? 0);
      if (kind === "x" || kind === "L") {
        // the path of the next entry, too long for its header
        if (size > MAX_HEADER) throw new Error(TOO_LARGE);
        const said = await take(size);
        if (!said || !(await pass(rest))) throw new Error("Not an archive");
        const path =
          kind === "L" ? textOf(said) : /(?:^|\n)\d+ path=(.*)\n/.exec(textOf(said))?.[1];
        long = path ?? long;
        continue;
      }
      const prefix = field(257, 6) === "ustar" ? field(345, 155) : "";
      const whole = long ?? (prefix ? `${prefix}/${field(0, 100)}` : field(0, 100));
      if (kind !== "g") long = undefined;
      const path = whole.replace(/^(?:\.\/)?[^/]*\//, "");
      const isFile = (kind === "0" || kind === "\0") && path !== "";
      if (isFile && wanted(path, size)) {
        const bytes = await take(size);
        if (!bytes) throw new Error("Not an archive");
        yield { path, text: new TextDecoder().decode(bytes) };
      } else {
        if (!(await pass(size))) throw new Error("Not an archive");
        if (isFile) yield { path };
      }
      if (!(await pass(rest))) return;
    }
  } finally {
    await cancel();
  }
}
