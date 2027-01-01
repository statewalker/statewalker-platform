// Photos without what they say of themselves.

import { expect, test } from "vitest";
import { bareJpeg, bareJpx } from "../src/bare.js";

const join = (...parts: (string | number[])[]) =>
  new Uint8Array(Buffer.concat(parts.map((p) => Buffer.from(p as string, "latin1"))));
const part = (mark: number, text: string) =>
  join([0xff, mark, (text.length + 2) >> 8, (text.length + 2) & 255], text);
const plain = (its: Uint8Array) => [...its];

test("a JPEG keeps its tables and pixels, and how its colours are meant", () => {
  const tables = part(0xdb, "table");
  // a byte 255 of the pixels, a restart, and a second pass over them
  const pixels = join(plain(part(0xda, "scan")), [1, 0xff, 0, 2, 0xff, 0xd3, 3]);
  const more = join(plain(part(0xc4, "huff")), plain(part(0xda, "scan")), [4, 5]);
  const adobe = part(0xee, "Adobe\0d\0\0\0\0\x02");
  const jfif = "JFIF\0\x01\x02\0\0\x01\0\x01";
  const full = join(
    [0xff, 0xd8],
    plain(part(0xe0, `${jfif}\x01\x01rgb`)),
    plain(part(0xe1, "Exif\0\0 secret")),
    plain(part(0xee, "Adobe\0d\0\0\0\0\x02 secret")),
    plain(part(0xed, "secret")),
    plain(tables),
    plain(pixels),
    plain(part(0xfe, "secret")),
    plain(more),
    [0xff, 0xd9],
    "secret after the end",
  );
  const bare = join(
    [0xff, 0xd8],
    ...[part(0xe0, `${jfif}\0\0`), adobe, tables, pixels, more].map(plain),
    [0xff, 0xd9],
  );
  expect(bareJpeg(full)).toEqual(bare);
  expect(bareJpeg(bare)).toEqual(bare);
  expect(bareJpeg(join("no picture"))).toBeUndefined();
});

test("a JPEG 2000 keeps its length and its pixels", () => {
  const box = (kind: string, its: Uint8Array) => join([0, 0, 0, its.length + 8], kind, plain(its));
  const pixels = [0xff, 0x93, 0xff, 0x64, 0, 9, 1, 2, 3];
  const code = (say: string) =>
    join(
      [0xff, 0x4f],
      plain(part(0x51, "size")),
      plain(part(0x64, `\0\x01${say}`)),
      [0xff, 0x90, 0, 10, 0, 0, 0, 0, 0, 24 + say.length + 6 - 9, 0, 1],
      plain(part(0x64, `\0\x01${say}`)),
      pixels,
      [0xff, 0xd9],
    );
  const file = (say: string, kind: string, its: string) =>
    join(
      plain(box("jP  ", join([13, 10, 0x87, 10]))),
      plain(box(kind, join(its))),
      plain(box("jp2c", code(say))),
    );
  const blank = file("      ", "free", "\0\0\0\0\0\0");
  expect(bareJpx(file("secret", "xml ", "secret"))).toEqual(blank);
  expect(bareJpx(file("secret", "uuid", "secret"))).toEqual(blank);
  expect(bareJpx(code("secret"))).toEqual(code("      "));
  expect(bareJpx(join("no"))).toBeUndefined();
});
