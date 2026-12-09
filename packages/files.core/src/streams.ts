// Byte streams for the files commands (statewalker/statewalker-root#629): a FilesApi's chunks as a
// web `ReadableStream`, pulled one chunk at a time, and a `ReadableStream` as the chunks a FilesApi
// writes. Neither buffers the whole file: a chunk is read only when the consumer asks for the next
// one, and a chunk larger than `maxChunk` is handed on in views of it (no copy).

/** The default largest chunk a stream hands on: 1 MiB. */
export const STREAM_CHUNK = 1024 * 1024;

/** What the helpers need of a reader: the web `ReadableStreamDefaultReader<Uint8Array>`. */
export interface ByteStreamReader {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(reason?: unknown): Promise<void>;
  releaseLock(): void;
}

/**
 * A stream of bytes: the web `ReadableStream<Uint8Array>`, described by what the helpers use (the
 * package compiles without the DOM library, so no other DOM API creeps in).
 */
export interface ByteStream {
  getReader(): ByteStreamReader;
  cancel(reason?: unknown): Promise<void>;
}

interface PullSource {
  pull(controller: {
    enqueue(chunk: Uint8Array): void;
    close(): void;
    error(reason: unknown): void;
  }): Promise<void>;
  cancel(reason?: unknown): Promise<void>;
}

type StreamConstructor = new (
  source: PullSource,
  strategy: { highWaterMark: number },
) => ByteStream;

/** Whether `value` is a stream of bytes (a `ReadableStream`). */
export function isByteStream(value: unknown): value is ByteStream {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { getReader?: unknown }).getReader === "function"
  );
}

/**
 * `chunks` as a `ReadableStream<Uint8Array>`: the next chunk is read only when the stream is pulled
 * (a high-water mark of one chunk), each handed on in views of at most `maxChunk` bytes;
 * cancelling the stream ends the iteration (a FilesApi read closes its file).
 */
export function streamOf(
  chunks: AsyncIterable<Uint8Array>,
  options: { readonly maxChunk?: number } = {},
): ByteStream {
  const maxChunk = Math.max(1, options.maxChunk ?? STREAM_CHUNK);
  const Stream = (globalThis as unknown as { ReadableStream: StreamConstructor }).ReadableStream;
  let iterator: AsyncIterator<Uint8Array> | undefined;
  let pending: Uint8Array | undefined;
  return new Stream(
    {
      async pull(controller) {
        try {
          while (pending === undefined || pending.length === 0) {
            iterator ??= chunks[Symbol.asyncIterator]();
            const next = await iterator.next();
            if (next.done) {
              controller.close();
              return;
            }
            pending = next.value;
          }
          const chunk = pending.length > maxChunk ? pending.subarray(0, maxChunk) : pending;
          pending = pending.length > maxChunk ? pending.subarray(maxChunk) : undefined;
          controller.enqueue(chunk);
        } catch (error) {
          controller.error(error);
        }
      },
      async cancel() {
        pending = undefined;
        await iterator?.return?.();
      },
    },
    { highWaterMark: 1 },
  );
}

/**
 * The chunks of `stream`, as a FilesApi's `write` takes them: read one at a time as the writer
 * asks; leaving the loop early (the write failed) cancels the stream.
 */
export async function* chunksOf(stream: ByteStream): AsyncGenerator<Uint8Array> {
  const reader = stream.getReader();
  let finished = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        finished = true;
        return;
      }
      if (value !== undefined && value.length > 0) yield value;
    }
  } finally {
    if (!finished) await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
