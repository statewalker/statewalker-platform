// What a host's big files and their download have to do (statewalker/statewalker-root#1368), the same
// on every host: each host's tests give the way to run the test application's command and to stop
// and start the host over the same data. The source is a web server of the test, on this machine.

import { createHash } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "vitest";
import { KEEPS, OTHER, SILENT } from "./big-files-catalog.js";

// biome-ignore lint/suspicious/noExplicitAny: JSON in and out
type Json = any;

export interface BigFilesHost {
  /** Runs operation `op` of `fragment` in `user`'s app runtime. */
  run(user: string, fragment: string, op: string, ...args: Json[]): Promise<Json>;
  /** Ends the host at once and starts it again over the same data. */
  restart(): Promise<void>;
}

const MIB = 2 ** 20;
const PART = 16 * MIB;

/** Byte `i` of the source's file: cheap to make, and different in every place and version. */
function bytesOf(from: number, to: number, seed: number): Buffer {
  const out = Buffer.allocUnsafe(to - from);
  for (let i = from; i < to; i++) out[i - from] = (i * 31 + (i >>> 12) * 17 + seed) & 255;
  return out;
}

/** A web server with one file, which a test makes misbehave. */
export async function startSource() {
  const source = {
    size: 40 * MIB,
    seed: 1,
    /** Answers the whole file whatever is asked. */
    whole: false,
    status: 0,
    /** The byte ranges it was asked for. */
    asked: [] as [number, number][],
    /** Called before an answer: true when the test has answered by itself. */
    before: undefined as
      | ((from: number, to: number, res: ServerResponse) => boolean | Promise<boolean>)
      | undefined,
    url: "",
    close: () => {},
  };
  const server = createServer(async (req, res) => {
    const etag = `"v${source.seed}"`;
    const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? "");
    const from = range ? Number(range[1]) : 0;
    const to = range ? Math.min(Number(range[2]) + 1, source.size) : source.size;
    source.asked.push([from, to]);
    const empty = (status: number) => void res.writeHead(status).end();
    if (source.status) return empty(source.status);
    if (await source.before?.(from, to, res)) return;
    if (req.headers["if-match"] && req.headers["if-match"] !== `"v${source.seed}"`)
      return empty(412);
    if (source.whole) {
      res.writeHead(200, { etag, "content-length": source.size });
      return void res.end(bytesOf(0, source.size, source.seed));
    }
    res.writeHead(206, {
      etag,
      "content-length": to - from,
      "content-range": `bytes ${from}-${to - 1}/${source.size}`,
    });
    // in pieces, so that a large answer takes no memory of its size here
    for (let at = from; at < to && !res.destroyed; at += 4 * MIB)
      if (!res.write(bytesOf(at, Math.min(to, at + 4 * MIB), source.seed)))
        await new Promise((r) => {
          res.once("drain", r);
          res.once("close", r);
        });
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  source.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/file`;
  source.close = () => {
    server.closeAllConnections();
    server.close();
  };
  return source;
}
type Source = Awaited<ReturnType<typeof startSource>>;

const hashesOf = (source: Source, part = PART) =>
  Array.from({ length: Math.ceil(source.size / part) }, (_, k) =>
    createHash("sha256")
      .update(bytesOf(k * part, Math.min(source.size, (k + 1) * part), source.seed))
      .digest("hex"),
  );

const until = async (check: () => Promise<boolean> | boolean, ms = 30_000) => {
  for (const end = Date.now() + ms; !(await check()); ) {
    if (Date.now() > end) throw new Error("waited in vain");
    await new Promise((r) => setTimeout(r, 50));
  }
};

/** Fast again and again, as no connection here is away for long. */
const retries = { limit: 5, delay: 50 };

export function bigFilesChecks(hostOf: () => BigFilesHost): void {
  const withSource = async (run: (source: Source) => Promise<void>) => {
    const source = await startSource();
    try {
      await run(source);
    } finally {
      source.close();
    }
  };
  const keeps = (op: string, ...args: Json[]) => hostOf().run("alice", KEEPS, op, ...args);
  const ended = async (id: string) => {
    let job: Json;
    await until(async () => {
      job = await keeps("job", id);
      return ["complete", "errored", "cancelled"].includes(job.status);
    });
    return job;
  };
  /** Nothing of a download is left: neither the file, nor a note of its parts, nor its plan. */
  const nothingLeft = async (name: string) => {
    expect(await keeps("head", name)).toBeNull();
    await until(async () => (await keeps("names", ".downloads/")).length === 0);
  };

  test("a fragment's files are the same for every user, and no other fragment's", async () => {
    const { run } = hostOf();
    await keeps("put", "fonts/Noto Sans/0-255.pbf", "0123456789", { license: "OFL" });
    expect(await run("bob", KEEPS, "text", "fonts/Noto Sans/0-255.pbf")).toBe("0123456789");
    expect(await keeps("head", "fonts/Noto Sans/0-255.pbf")).toEqual({
      size: 10,
      metadata: { license: "OFL" },
    });
    expect(await run("bob", OTHER, "text", "fonts/Noto Sans/0-255.pbf")).toBeNull();
    expect(await run("bob", OTHER, "names")).toEqual([]);
    expect(await keeps("names", "fonts/")).toEqual(["fonts/Noto Sans/0-255.pbf"]);
    expect(await run("bob", SILENT, "has")).toBe(false);
    for (const name of [`../${OTHER}/x`, "/x", "a//b", "a/./b", "", "a\u0000"])
      await expect(keeps("put", name, "x")).rejects.toThrow();
    await keeps("delete", ["fonts/Noto Sans/0-255.pbf", "missing"]);
    expect(await keeps("names")).toEqual([]);
  });

  test("a range is read, as much of it as there is", async () => {
    await keeps("put", "digits", "0123456789");
    expect(await keeps("text", "digits", 3, 4)).toBe("3456");
    expect(await keeps("text", "digits", 8, 100)).toBe("89");
    expect(await keeps("text", "digits", 10, 5)).toBe("");
    expect(await keeps("text", "digits", 50, 5)).toBe("");
    expect(await keeps("text", "digits", 2, 0)).toBe("");
    expect(await keeps("text", "missing", 0, 5)).toBeNull();
    await expect(keeps("text", "digits", 0, 65 * MIB)).rejects.toThrow();
    await keeps("put", "empty", "");
    expect(await keeps("text", "empty")).toBe("");
    await keeps("delete", ["digits", "empty"]);
  });

  test("a file in parts is there only once it is complete", async () => {
    const upload = await keeps("begin", "parts");
    const parts = [
      await keeps("part", "parts", upload, 1, 5 * MIB),
      await keeps("part", "parts", upload, 2, 100),
    ];
    expect(await keeps("head", "parts")).toBeNull();
    expect(await keeps("names")).toEqual([]);
    expect(await keeps("complete", "parts", upload, parts)).toBe(5 * MIB + 100);
    expect(await keeps("text", "parts", 5 * MIB - 1, 2)).toBe("\u0001\u0002");
    const dropped = await keeps("begin", "dropped");
    await keeps("part", "dropped", dropped, 1, 10);
    await keeps("abort", "dropped", dropped);
    await expect(keeps("part", "dropped", dropped, 2, 10)).rejects.toThrow();
    await keeps("delete", "parts");
  }, 60_000);

  test(
    "a file is downloaded, and a part whose connection breaks is asked for again",
    async () =>
      withSource(async (source) => {
        let broken = 0;
        source.before = (from, to, res) => {
          if (from !== PART || broken++) return false;
          res.writeHead(206, {
            etag: `"v1"`,
            "content-length": to - from,
            "content-range": `bytes ${from}-${to - 1}/${source.size}`,
          });
          res.write(bytesOf(from, from + MIB, 1), () => res.destroy());
          return true;
        };
        const id = await keeps("download", {
          url: source.url,
          to: "copy",
          metadata: { from: "the test" },
          retries,
        });
        const job = await ended(id);
        expect(job).toMatchObject({
          status: "complete",
          progress: { done: source.size, total: source.size },
          output: { name: "copy", size: source.size },
        });
        expect(await keeps("hashes", "copy", PART)).toEqual(hashesOf(source));
        expect(await keeps("head", "copy")).toMatchObject({
          metadata: { from: "the test", download: id },
        });
        expect(source.asked).toEqual([
          [0, 1],
          [0, PART],
          [PART, 2 * PART],
          [PART, 2 * PART],
          [2 * PART, source.size],
        ]);
        expect(await keeps("names", ".downloads/")).toEqual([]);
        await keeps("delete", "copy");
      }),
    60_000,
  );

  test(
    "a host that ends in the middle goes on with the missing parts only",
    async () =>
      withSource(async (source) => {
        let held = false;
        // the second part never comes before the host has ended
        source.before = async (from, _to, res) => {
          if (from !== PART || held) return false;
          held = true;
          await new Promise((r) => res.once("close", r));
          return true;
        };
        const id = await keeps("download", { url: source.url, to: "copy", retries });
        await until(() => held);
        expect(await keeps("head", "copy")).toBeNull();
        await hostOf().restart();
        const job = await ended(id);
        expect(job.status).toBe("complete");
        expect(await keeps("hashes", "copy", PART)).toEqual(hashesOf(source));
        expect(source.asked.filter(([from, to]) => from === 0 && to === PART)).toHaveLength(1);
        await keeps("delete", "copy");
      }),
    90_000,
  );

  test(
    "a source that changes ends the download with a reason, and nothing is mixed",
    async () =>
      withSource(async (source) => {
        source.before = (from) => {
          if (from === PART) source.seed = 2;
          return false;
        };
        const job = await ended(await keeps("download", { url: source.url, to: "copy", retries }));
        expect(job.status).toBe("errored");
        expect(job.error).toMatch(/^The file at 127\.0\.0\.1:\d+ changed while/);
        await nothingLeft("copy");
        // one known by an older version is not begun
        const old = { url: source.url, to: "copy", version: `"v1"`, retries };
        expect((await ended(await keeps("download", old))).error).toMatch(/changed/);
        await nothingLeft("copy");
      }),
    60_000,
  );

  test(
    "a cancelled download leaves nothing, nor one whose host ends before it heard",
    async () =>
      withSource(async (source) => {
        let held = 0;
        source.before = async (from, _to, res) => {
          if (from !== PART) return false;
          held++;
          await new Promise((r) => res.once("close", r));
          return true;
        };
        for (const ends of [false, true]) {
          const before = held;
          const id = await keeps("download", { url: source.url, to: "copy", retries });
          await until(() => held > before);
          expect(await keeps("names", ".downloads/")).toHaveLength(1);
          await keeps("cancel", id);
          if (ends) await hostOf().restart();
          expect((await ended(id)).status).toBe("cancelled");
          await nothingLeft("copy");
        }
        // while it waits to ask again a source that is away
        source.before = (from) => {
          if (from === PART) source.status = 503;
          return false;
        };
        source.seed = 1;
        const slow = { limit: 5, delay: 2000 };
        const id = await keeps("download", { url: source.url, to: "copy", retries: slow });
        await until(() => source.status === 503);
        await new Promise((r) => setTimeout(r, 300));
        await keeps("cancel", id);
        expect((await ended(id)).status).toBe("cancelled");
        await nothingLeft("copy");
      }),
    90_000,
  );

  test(
    "a source that refuses, or gives no parts of a large file, is told",
    async () =>
      withSource(async (source) => {
        const tried = async () =>
          (await ended(await keeps("download", { url: source.url, to: "copy", retries }))).error;
        source.status = 404;
        expect(await tried()).toMatch(/^127\.0\.0\.1:\d+ did not give the file \(answer 404\)/);
        source.status = 0;
        source.whole = true;
        expect(await tried()).toMatch(/gives files as a whole only/);
        // a small one is taken as it comes
        source.size = 3 * MIB;
        expect(await tried()).toBeUndefined();
        expect(await keeps("hashes", "copy", PART)).toEqual(hashesOf(source));
        source.whole = false;
        source.status = 503;
        const id = await keeps("download", { url: source.url, to: "copy", retries });
        await until(() => source.asked.length > 6);
        source.status = 0;
        expect((await ended(id)).status).toBe("complete");
        await keeps("delete", "copy");
      }),
    60_000,
  );

  test(
    "a planned download is made of a front and of chosen ranges",
    async () =>
      withSource(async (source) => {
        const front = "what stands before ";
        // small ranges with small gaps, in another order than the source's; one over a part's end
        const ranges = Array.from({ length: 200 }, (_, i) => ({
          offset: ((i * 7) % 200) * 1000,
          length: 990,
        }));
        ranges.push({ offset: 10 * MIB, length: 20 * MIB });
        const size = await keeps("plan", "plans/a", ranges, front);
        const expected = Buffer.concat([
          Buffer.from(front),
          ...ranges.map((r) => bytesOf(r.offset, r.offset + r.length, 1)),
        ]);
        expect(size).toBe(expected.length);
        const job = await ended(
          await keeps("download", { url: source.url, to: "cut", plan: "plans/a", retries }),
        );
        expect(job).toMatchObject({ status: "complete", output: { size } });
        expect(await keeps("hashes", "cut", PART)).toEqual(
          [0, PART].map((at) =>
            createHash("sha256")
              .update(expected.subarray(at, at + PART))
              .digest("hex"),
          ),
        );
        // the gaps of ten bytes were downloaded rather than asked around: few requests
        expect(source.asked.length).toBeLessThan(8);
        expect(await keeps("names", "plans/")).toEqual([]);
        await keeps("delete", "cut");
      }),
    60_000,
  );
}
