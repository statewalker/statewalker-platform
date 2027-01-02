// Reads over webrun-files-rpc in one call for a small file. Its client opens a stream, asks for the
// chunks and waits for the stream to close: three round trips, with a browser at the other end.
// Here the open's answer brings the first chunks when the client says that it takes them, and a
// stream read to its end is closed there.

/** One chunk of a read stream, and whether it is the last (webrun-files-rpc's `ReadResult`). */
interface ReadResult {
  data: Uint8Array;
  done: boolean;
}

/** The calls of webrun-files-rpc's `FilesRpc` that matter here. */
interface ReadCalls {
  stats(path: string): Promise<unknown>;
  exists(path: string): Promise<boolean>;
  openRead(path: string, options?: object): Promise<{ streamId: string }>;
  readChunk(streamId: string, chunkId: number): Promise<ReadResult>;
  closeRead(streamId: string): Promise<void>;
}

/** What `quickReads` adds to an open's options: it takes the first chunks with the answer. */
interface Asking {
  first?: boolean;
}

/** An open's answer: the first chunks of the stream, when the other end sends them. */
interface Opened {
  streamId: string;
  first?: ReadResult[];
}

/** Chunks sent with the open hold at most about so many bytes (one chunk may be longer), and are so
 * many at most: a server forgets those far behind the last one asked. */
const AHEAD = 128 * 1024;
const MOST = 4;
const NOTHING = new Uint8Array();

/** `rpc`, a server's calls, whose `openRead` answers the first chunks too, to `quickReads`. */
export function readsAhead<R extends ReadCalls>(rpc: R): R {
  return {
    ...rpc,
    async openRead(path: string, options?: object & Asking): Promise<Opened> {
      const { streamId } = await rpc.openRead(path, options);
      if (!options?.first) return { streamId };
      const first: ReadResult[] = [];
      try {
        for (let size = 0; size < AHEAD && first.length < MOST && !first.at(-1)?.done; ) {
          const chunk = await rpc.readChunk(streamId, first.length);
          first.push(chunk);
          size += chunk.data.byteLength;
          // an empty chunk that is not the last says nothing new
          if (!chunk.data.byteLength) break;
        }
      } catch (e) {
        await rpc.closeRead(streamId).catch(() => {});
        throw e;
      }
      if (first.at(-1)?.done) await rpc.closeRead(streamId);
      return { streamId, first };
    },
  };
}

const CHANGES = new Set<PropertyKey>(
  ["mkdir", "remove", "move", "copy"].concat("openWrite", "closeWrite", "abortWrite"),
);

/** `rpc` as a client calls it: chunks that came with the open are not asked again, nobody waits for
 * a stream to close, and the same question asked while it is on its way (`stats`, `exists`) is
 * asked once. */
export function quickReads<R extends ReadCalls>(rpc: R): R {
  const ready = new Map<string, ReadResult[]>();
  const asked = new Map<string, Promise<unknown>>();
  const once = <T>(method: string, path: string, ask: () => Promise<T>): Promise<T> => {
    const key = `${method} ${path}`;
    const same = asked.get(key) as Promise<T> | undefined;
    if (same) return same;
    const answer = ask();
    asked.set(key, answer);
    const done = () => asked.get(key) === answer && asked.delete(key);
    answer.then(done, done);
    return answer;
  };
  const own: ReadCalls = {
    stats: (path) => once("stats", path, () => rpc.stats(path)),
    exists: (path) => once("exists", path, () => rpc.exists(path)),
    async openRead(path, options) {
      const { streamId, first }: Opened = await rpc.openRead(path, { ...options, first: true });
      if (first?.length) ready.set(streamId, first);
      return { streamId };
    },
    async readChunk(streamId, chunkId) {
      const first = ready.get(streamId);
      const here = first?.[chunkId];
      if (here) return here;
      if (first?.at(-1)?.done) return { data: NOTHING, done: true };
      return rpc.readChunk(streamId, chunkId);
    },
    async closeRead(streamId) {
      const ended = ready.get(streamId)?.at(-1)?.done;
      ready.delete(streamId);
      if (!ended) void rpc.closeRead(streamId).catch(() => {});
    },
  };
  return new Proxy(rpc, {
    get(target, key) {
      const mine = own[key as keyof ReadCalls];
      if (mine) return mine;
      const call = Reflect.get(target, key) as (...args: unknown[]) => Promise<unknown>;
      if (!CHANGES.has(key)) return call;
      // what is asked from now on is not answered by what was asked before the change
      return async (...args: unknown[]) => {
        asked.clear();
        try {
          return await call.apply(target, args);
        } finally {
          asked.clear();
        }
      };
    },
  });
}
