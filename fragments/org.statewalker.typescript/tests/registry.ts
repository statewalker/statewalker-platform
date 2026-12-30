// An npm registry on the loopback, for the tests: packages written as their files, answered as the
// npm registry does (the versions of a package, then an archive), and what it was asked for.

import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { gzipSync } from "node:zlib";

/** A package's versions: the files of each, beside a package.json made here (`manifest` adds to it). */
export type Published = Record<
  string,
  { manifest?: object; files: Record<string, string>; archive?: Buffer }
>;

/** A tar archive of `files` under one folder, `package` as `npm pack` makes it; `size`, what each
 * file's header says instead of its size. */
export function tar(files: Record<string, string>, folder = "package", size?: string): Buffer {
  const parts: Buffer[] = [];
  for (const [path, text] of Object.entries(files)) {
    const body = Buffer.from(text);
    const head = Buffer.alloc(512);
    head.write(`${folder}/${path}`, 0);
    head.write("0000644\0", 100);
    head.write(size ?? `${body.length.toString(8).padStart(11, "0")}\0`, 124);
    head.write("        ", 148);
    head.write("0", 156);
    head.write("ustar\0", 257);
    head.write("00", 263);
    const sum = head.reduce((a, b) => a + b, 0);
    head.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
    parts.push(head, body, Buffer.alloc((512 - (body.length % 512)) % 512));
  }
  return Buffer.concat([...parts, Buffer.alloc(1024)]);
}

export async function testRegistry(packages: Record<string, Published>) {
  const asked: string[] = [];
  let slow: Promise<void> | undefined;
  const server = createServer(async (req, res) => {
    await slow;
    const url = decodeURIComponent(String(req.url)).slice(1);
    const [, archive, version = ""] = /^-\/(.+)@([^@]+)\.tgz$/.exec(url) ?? [];
    if (archive) {
      asked.push(`${archive}@${version}`);
      const { manifest, files = {}, archive: made } = packages[archive]?.[version] ?? {};
      if (made) {
        res.end(made);
        return;
      }
      const own = JSON.stringify({ name: archive, version, ...manifest });
      // DefinitelyTyped's archives have a folder of the package's name
      const folder = /^@types\/(.+)$/.exec(archive)?.[1] ?? "package";
      res.end(gzipSync(tar({ "package.json": own, ...files }, folder)));
      return;
    }
    const published = packages[url];
    if (!published) {
      asked.push(`${url}: none`);
      res.writeHead(404).end("{}");
      return;
    }
    const names = Object.keys(published);
    const versions = Object.fromEntries(
      names.map((v) => {
        const tarball = `${base}-/${encodeURIComponent(url)}@${v}.tgz`;
        return [v, { name: url, version: v, dist: { tarball }, ...published[v]?.manifest }];
      }),
    );
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ name: url, "dist-tags": { latest: names.at(-1) }, versions }));
  });
  await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return {
    url: base,
    /** The archives it gave, and the names it does not have, since the last look. */
    asked: () => asked.splice(0).sort(),
    /** Answers nothing until the returned function is called. */
    hold() {
      let go = () => {};
      slow = new Promise((done) => {
        go = done;
      });
      return () => {
        slow = undefined;
        go();
      };
    },
    close: () => new Promise((done) => server.close(done)),
  };
}
