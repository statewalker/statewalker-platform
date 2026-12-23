// Sizes read from the headers of images made by common encoders, first bytes only.

import { expect, test } from "vitest";
import { sizeOf } from "../src/size.js";

const bytes = (...parts: (string | number[])[]) =>
  Uint8Array.from(
    parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)),
  );

test("a GIF, a JPEG past its other segments, and the three kinds of WebP", () => {
  expect(sizeOf("GIF", bytes("GIF89a", [0x40, 0x01, 0xf0, 0x00]))).toEqual({
    width: 320,
    height: 240,
  });
  const app0 = [0xff, 0xe0, 0x00, 0x04, 0x00, 0x00];
  const dht = [0xff, 0xc4, 0x00, 0x03, 0x00]; // a table, in the frames' range
  const frame = [0xff, 0xff, 0xc2, 0x00, 0x11, 0x08, 0x02, 0x58, 0x03, 0x20, 0x03];
  expect(sizeOf("JPEG", bytes([0xff, 0xd8], app0, dht, frame))).toEqual({
    width: 800,
    height: 600,
  });
  const webp = (chunk: string, rest: number[]) =>
    sizeOf("WEBP", bytes("RIFF", [0, 0, 0, 0], "WEBP", chunk, [0, 0, 0, 0], rest));
  const flags = [0, 0, 0, 0];
  expect(webp("VP8X", [...flags, 0x1f, 0x03, 0, 0x57, 0x02, 0])).toEqual({
    width: 800,
    height: 600,
  });
  const start = [0, 0, 0, 0x9d, 0x01, 0x2a];
  expect(webp("VP8 ", [...start, 0x20, 0x03, 0x58, 0x02])).toEqual({ width: 800, height: 600 });
  const bits = 799 | (599 << 14);
  const packed = [bits & 255, (bits >> 8) & 255, (bits >> 16) & 255, (bits >> 24) & 255];
  expect(webp("VP8L", [0x2f, ...packed, 0, 0, 0, 0, 0])).toEqual({ width: 800, height: 600 });
});

test("a header cut short holds no size", () => {
  expect(sizeOf("JPEG", bytes([0xff, 0xd8, 0xff, 0xe0, 0x00]))).toBeUndefined();
  expect(sizeOf("WEBP", bytes("RIFF"))).toBeUndefined();
  expect(sizeOf("GIF", bytes("GIF89a"))).toBeUndefined();
});
