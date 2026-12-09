// Byte streams over a FilesApi (statewalker/statewalker-root#629): a 200 MB file goes from one mount
// to another, as a `ReadableStream` the `read` command returns and the `write` command takes, and
// by the composite's own copy, in bounded chunks: the source makes each chunk only when asked, the
// target keeps none, and at no time is more than a few chunks in flight.

import type { ReadOptions } from "@statewalker/webrun-files";
import { MemFilesApi } from "@statewalker/webrun-files-mem";
import { describe, expect, it } from "vitest";
import { chunksOf, composeFiles, STREAM_CHUNK, streamOf } from "../src/index.js";

const SIZE = 200 * 1024 * 1024;
const MADE_CHUNK = 4 * 1024 * 1024;

/** The bytes a test checks: produced, consumed, and the most produced and not yet consumed. */
class Flow {
  produced = 0;
  consumed = 0;
  inFlight = 0;
  largest = 0;
  chunks = 0;
  sum = 0;
  take(chunk: Uint8Array): void {
    this.consumed += chunk.length;
    this.chunks += 1;
    this.largest = Math.max(this.largest, chunk.length);
    this.sum = (this.sum + (chunk[0] ?? 0) + (chunk[chunk.length - 1] ?? 0)) % 1_000_003;
  }
  made(length: number): void {
    this.produced += length;
    this.inFlight = Math.max(this.inFlight, this.produced - this.consumed);
  }
}

/** A mount holding `/big.bin`, SIZE bytes made chunk by chunk when read (nothing stored). */
class Source extends MemFilesApi {
  constructor(readonly flow: Flow) {
    super();
  }
  override async *read(path: string, options?: ReadOptions): AsyncIterable<Uint8Array> {
    if (path !== "/big.bin") {
      yield* super.read(path, options);
      return;
    }
    for (let offset = 0; offset < SIZE; offset += MADE_CHUNK) {
      const chunk = new Uint8Array(Math.min(MADE_CHUNK, SIZE - offset)).fill((offset >> 22) % 251);
      this.flow.made(chunk.length);
      yield chunk;
    }
  }
  override async stats(path: string) {
    const stats = await super.stats(path);
    return stats && path === "/big.bin" ? { ...stats, size: SIZE } : stats;
  }
}

/** A mount whose `/big.bin` write takes every chunk and keeps none. */
class Sink extends MemFilesApi {
  constructor(readonly flow: Flow) {
    super();
  }
  override async write(
    path: string,
    content: Iterable<Uint8Array> | AsyncIterable<Uint8Array>,
  ): Promise<void> {
    if (path !== "/big.bin") return super.write(path, content);
    for await (const chunk of content as AsyncIterable<Uint8Array>) this.flow.take(chunk);
    await super.write(path, []);
  }
}

async function mounts() {
  const flow = new Flow();
  const source = new Source(flow);
  await source.write("/big.bin", [new Uint8Array(1)]);
  const files = composeFiles([
    { id: "a", files: source },
    { id: "b", files: new Sink(flow) },
  ]);
  return { flow, files };
}

/** The checksum Flow computes, for the bytes Source makes. */
function expectedSum(chunk: number): number {
  let sum = 0;
  for (let offset = 0; offset < SIZE; offset += chunk) {
    const v = (offset >> 22) % 251;
    sum = (sum + 2 * v) % 1_000_003;
  }
  return sum;
}

describe("byte streams over a FilesApi", () => {
  it("copies 200 MB between two mounts as a read stream written into the other, in bounded chunks", async () => {
    const { flow, files } = await mounts();
    const stream = streamOf(files.read("/a/big.bin"));
    await files.write("/b/big.bin", chunksOf(stream));
    expect(flow.consumed).toBe(SIZE);
    expect(flow.largest).toBe(STREAM_CHUNK);
    expect(flow.chunks).toBe(SIZE / STREAM_CHUNK);
    expect(flow.sum).toBe(expectedSum(STREAM_CHUNK));
    // At most the chunk being handed on and the one the stream holds ahead: never the file.
    expect(flow.inFlight).toBeLessThanOrEqual(2 * MADE_CHUNK);
  });

  it("copies 200 MB between two mounts by the composite's copy, chunk by chunk", async () => {
    const { flow, files } = await mounts();
    expect(await files.copy("/a/big.bin", "/b/big.bin")).toBe(true);
    expect(flow.consumed).toBe(SIZE);
    expect(flow.largest).toBe(MADE_CHUNK);
    expect(flow.sum).toBe(expectedSum(MADE_CHUNK));
    expect(flow.inFlight).toBeLessThanOrEqual(MADE_CHUNK);
  });

  it("splits a large chunk into views of it, and passes small ones whole", async () => {
    const big = new Uint8Array(10).map((_, i) => i);
    async function* source() {
      yield big;
      yield new Uint8Array([42]);
    }
    const out: Uint8Array[] = [];
    for await (const chunk of chunksOf(streamOf(source(), { maxChunk: 4 }))) out.push(chunk);
    expect(out.map((c) => [...c])).toEqual([[0, 1, 2, 3], [4, 5, 6, 7], [8, 9], [42]]);
    expect(out[0]?.buffer).toBe(big.buffer);
  });

  it("reads nothing before the stream is pulled, and closes the source when cancelled", async () => {
    let made = 0;
    let closed = false;
    async function* source() {
      try {
        for (let i = 0; i < 100; i++) {
          made += 1;
          yield new Uint8Array([i]);
        }
      } finally {
        closed = true;
      }
    }
    const stream = streamOf(source());
    await Promise.resolve();
    expect(made).toBeLessThanOrEqual(1);
    const reader = stream.getReader();
    expect((await reader.read()).value).toEqual(new Uint8Array([0]));
    await reader.cancel();
    expect(closed).toBe(true);
    expect(made).toBeLessThan(5);
  });

  it("cancels the stream when the writer stops early", async () => {
    let cancelled = false;
    const Stream = (globalThis as unknown as { ReadableStream: typeof ReadableStream })
      .ReadableStream;
    let i = 0;
    const stream = new Stream<Uint8Array>({
      pull(controller) {
        controller.enqueue(new Uint8Array([i++]));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const chunk of chunksOf(stream)) if (chunk[0] === 3) break;
    expect(cancelled).toBe(true);
  });

  it("errors the stream when the source fails", async () => {
    async function* source() {
      yield new Uint8Array([1]);
      throw new Error("disk gone");
    }
    const chunks = chunksOf(streamOf(source()));
    await expect(
      (async () => {
        for await (const _ of chunks);
      })(),
    ).rejects.toThrow("disk gone");
  });
});
