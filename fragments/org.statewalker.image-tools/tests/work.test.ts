// What is done with the bytes of one picture, without the Worker around it.

import { expect, test } from "vitest";
import type { Made, Task } from "../src/job.js";
import { LIMITS } from "../src/limits.js";
import { chunk, pngOf, webpWith } from "../src/parts.js";
import { work } from "../src/work.js";
import {
  at,
  type Colour,
  fields,
  GREEN,
  holds,
  pixelsOf,
  png,
  RED,
  seen,
  tools,
  withCamera,
} from "./pictures.js";

const done = async (task: Task, ...files: Uint8Array[]): Promise<Made> => {
  let its: Made | undefined;
  await work(
    task,
    async (i) => files[i] as Uint8Array,
    LIMITS,
    async (made) => {
      its = made;
    },
    tools(),
  );
  return its as Made;
};
const as = async (format: "jpeg" | "png" | "webp", w = 400, h = 200, quality = 90) =>
  (await done({ do: "convert", format, quality }, await png(fields(w, h)))).bytes;
const near = (its: number[], colour: Colour) =>
  expect(Math.max(...its.map((n, i) => Math.abs(n - (colour[i] as number))))).toBeLessThan(12);

test.each(["jpeg", "webp", "png"] as const)(
  "a picture becomes %s, with fewer pixels",
  async (format) => {
    const source = await png(fields(400, 200));
    const made = await done(
      { do: "convert", format, quality: 80, width: 100, height: 100 },
      source,
    );
    expect([made.format, made.width, made.height]).toEqual([format, 100, 50]);
    const its = await pixelsOf(made.bytes);
    expect([its.width, its.height, seen(its)]).toEqual([100, 50, "RGBY"]);
    // never larger than it was
    const same = await done({ do: "convert", format, quality: 80, width: 5000 }, await as("jpeg"));
    expect([same.width, same.height]).toEqual([400, 200]);
  },
);

test("what shines through stays so in PNG and WebP, and is white in JPEG", async () => {
  const clear = await png(fields(40, 40, 0));
  for (const format of ["png", "webp"] as const) {
    const { bytes } = await done({ do: "convert", format, quality: 100 }, clear).catch(
      async () => ({
        bytes: clear,
      }),
    );
    expect((await pixelsOf(bytes)).data[3], format).toBe(0);
  }
  const { bytes } = await done({ do: "convert", format: "jpeg", quality: 90 }, clear);
  expect(at(await pixelsOf(bytes), 0.5, 0.5)).toEqual([255, 255, 255]);
});

test("a picture that gains nothing is refused; WebP of the best quality loses nothing", async () => {
  const small = await as("jpeg", 400, 200, 40);
  await expect(done({ do: "convert", quality: 95 }, small)).rejects.toMatchObject({
    reason: "no-gain",
  });
  const source = fields(64, 64);
  const made = await done({ do: "convert", format: "webp", quality: 100 }, await png(source));
  expect(Buffer.from((await pixelsOf(made.bytes)).data).equals(Buffer.from(source.data))).toBe(
    true,
  );
});

test("a WebP that had lost nothing loses nothing, however long its profile is", async () => {
  const source = fields(64, 64);
  for (let i = 0; i < source.data.length; i++)
    if (i % 4 < 3) source.data[i] = (i * 2654435761) >>> 24;
  const plain = (await done({ do: "convert", format: "webp", quality: 100 }, await png(source)))
    .bytes;
  const made = await done(
    { do: "hide", cover: "black", areas: [{ left: 0, top: 0, width: 64, height: 4 }] },
    webpWith(plain, new Uint8Array(6000).fill(65)),
  );
  const [is, was] = [(await pixelsOf(made.bytes)).data, source.data].map((d) =>
    d.slice(64 * 4 * 4),
  );
  expect(Buffer.from(is as Uint8Array).equals(Buffer.from(was as Uint8Array))).toBe(true);
});

test("without place and camera: no word of them is left, each pixel is, and it stands upright", async () => {
  const photo = withCamera(await as("jpeg"), 6);
  expect(holds(photo, "GPS")).toBe(true);
  const made = await done({ do: "clean" }, photo);
  // on its side, as the camera said
  expect([made.width, made.height]).toEqual([200, 400]);
  expect(holds(made.bytes, "GPS") || holds(made.bytes, "A note")).toBe(false);
  const [before, after] = [await pixelsOf(photo), await pixelsOf(made.bytes)];
  expect(Buffer.from(after.data).equals(Buffer.from(before.data))).toBe(true);
  // how it is to be turned is still said
  const again = await done({ do: "convert", quality: 80, format: "png" }, made.bytes);
  expect([again.width, again.height, seen(await pixelsOf(again.bytes))]).toEqual([
    200,
    400,
    "BRYG",
  ]);

  const web = await as("webp");
  const same = await done({ do: "clean" }, web);
  expect((await pixelsOf(same.bytes)).data).toEqual((await pixelsOf(web)).data);
  const words = (text: string) => new TextEncoder().encode(text);
  const drawing = await png(fields(40, 20));
  const told = pngOf([
    drawing.subarray(8, 33),
    chunk("tEXt", words("Author\0GPS 48.85 N")),
    drawing.subarray(33),
    words("GPS after its end"),
  ]);
  const plain = await done({ do: "clean" }, told);
  expect(holds(plain.bytes, "GPS")).toBe(false);
  expect(seen(await pixelsOf(plain.bytes))).toBe("RGBY");
});

test("cut, then turned to the right, then mirrored", async () => {
  const source = await png(fields(400, 200));
  const seenOf = async (task: Omit<Extract<Task, { do: "edit" }>, "do">) => {
    const { bytes, width, height } = await done({ do: "edit", ...task }, source);
    const its = await pixelsOf(bytes);
    expect([its.width, its.height]).toEqual([width, height]);
    return [width, height, seen(its)];
  };
  expect(await seenOf({ turn: 90 })).toEqual([200, 400, "BRYG"]);
  expect(await seenOf({ turn: 180 })).toEqual([400, 200, "YBGR"]);
  expect(await seenOf({ turn: 270 })).toEqual([200, 400, "GYRB"]);
  expect(await seenOf({ mirror: true })).toEqual([400, 200, "GRYB"]);
  expect(await seenOf({ turn: 90, mirror: true })).toEqual([200, 400, "RBGY"]);
  expect(await seenOf({ shape: [1, 1] })).toEqual([200, 200, "RGBY"]);
  // an area that goes over the edge is kept as far as there is a picture
  const area = { left: 300, top: 0, width: 500, height: 50 };
  expect(await seenOf({ area })).toEqual([100, 50, "GGGG"]);
  await expect(seenOf({ area: { ...area, left: 400 } })).rejects.toMatchObject({
    reason: "no-area",
    data: { width: 400, height: 200 },
  });
});

test("a JPEG that is only turned keeps its pixels, also one that the camera turned", async () => {
  const jpeg = await as("jpeg");
  const pixels = Buffer.from((await pixelsOf(jpeg)).data);
  // as it is shown: each turn of the camera, then ours
  for (let camera = 1; camera <= 8; camera++) {
    const photo = withCamera(jpeg, camera);
    const upright = (await done({ do: "convert", format: "png", quality: 90 }, photo)).bytes;
    for (const task of [
      { do: "edit", turn: 90 },
      { do: "edit", turn: 270, mirror: true },
    ] as const) {
      const made = await done(task, photo);
      const wanted = await done(task, upright);
      const shown = await done({ do: "convert", format: "png", quality: 90 }, made.bytes);
      expect([made.width, made.height]).toEqual([wanted.width, wanted.height]);
      expect(seen(await pixelsOf(shown.bytes)), `${camera}`).toBe(
        seen(await pixelsOf(wanted.bytes)),
      );
      // `toEqual` takes most of a second for so many bytes
      expect(Buffer.from((await pixelsOf(made.bytes)).data).equals(pixels)).toBe(true);
      expect(holds(made.bytes, "GPS")).toBe(false);
    }
  }
}, 30_000);

test.each(["black", "squares"] as const)(
  "what is under %s is not in the picture",
  async (cover) => {
    const its = fields(400, 200);
    // a line of white dots in the red field
    for (let x = 40; x < 120; x += 2) its.data.set([255, 255, 255], (50 * 400 + x) * 4);
    const areas = [{ left: 30.4, top: 40, width: 100, height: 20 }];
    const made = await done({ do: "hide", areas, cover }, await png(its));
    const { data } = await pixelsOf(made.bytes);
    const line = Array.from({ length: 100 }, (_, x) => [
      ...data.subarray((50 * 400 + 30 + x) * 4, (50 * 400 + 30 + x) * 4 + 3),
    ]);
    expect(line.some(([r, g, b]) => r === 255 && g === 255 && b === 255)).toBe(false);
    if (cover === "black") expect(new Set(line.flat())).toEqual(new Set([0]));
    // no more than what was marked
    near([...data.subarray((50 * 400 + 20) * 4, (50 * 400 + 20) * 4 + 3)], RED);
    near([...data.subarray((50 * 400 + 140) * 4, (50 * 400 + 140) * 4 + 3)], RED);
  },
);

test("a mark of words or of a picture stands where it is said", async () => {
  const source = await png(fields(400, 200));
  const changed = async (made: Made) => {
    const [a, b] = [fields(400, 200), await pixelsOf(made.bytes)];
    const where = { left: 400, right: 0, top: 200, bottom: 0 };
    for (let i = 0; i < a.data.length; i += 4) {
      if ([0, 1, 2].every((c) => a.data[i + c] === b.data[i + c])) continue;
      const [x, y] = [(i / 4) % 400, Math.floor(i / 4 / 400)];
      where.left = Math.min(where.left, x);
      where.right = Math.max(where.right, x);
      where.top = Math.min(where.top, y);
      where.bottom = Math.max(where.bottom, y);
    }
    return where;
  };
  const words = { do: "mark", text: "© Ольга", size: 0.3, strength: 0.6 } as const;
  const below = await changed(await done({ ...words, place: "bottom-right" }, source));
  expect(below.left).toBeGreaterThan(250);
  expect(below.top).toBeGreaterThan(130);
  const all = await changed(await done({ ...words, place: "all" }, source));
  expect([all.left < 60, all.right > 340, all.top < 40, all.bottom > 160]).toEqual(
    Array(4).fill(true),
  );
  const logo = await png(fields(10, 10));
  const over = { do: "mark", size: 0.5, strength: 1 } as const;
  const made = await done({ ...over, place: "top-left" }, source, logo);
  expect((await changed(made)).right).toBeLessThan(200);
  near(at(await pixelsOf(made.bytes), 0.9, 0.1), GREEN);
  await expect(
    done({ do: "mark", text: "日本", place: "all", size: 0.3, strength: 1 }, source),
  ).rejects.toMatchObject({ reason: "no-letters" });
});

test("no picture, one cut off, a moving one, one of print and one too large are refused", async () => {
  const whole = await png(fields(40, 40));
  const jpeg = await as("jpeg");
  const edit: Task = { do: "edit", shape: [1, 1] };
  const reason = (...its: Uint8Array[]) =>
    done(edit, ...its).then(
      () => "made",
      (e: { reason?: string }) => e.reason ?? String(e),
    );
  expect(await reason(new TextEncoder().encode("no picture"))).toBe("bad-picture");
  expect(await reason(new Uint8Array())).toBe("bad-picture");
  expect(await reason(whole.subarray(0, whole.length - 30))).toBe("bad-picture");
  const moving = pngOf([
    whole.subarray(8, 33),
    chunk("acTL", new Uint8Array([0, 0, 0, 2, 0, 0, 0, 0])),
    whole.subarray(33),
  ]);
  expect(await reason(moving)).toBe("moving");
  // four colours, as its header says
  const print = jpeg.slice();
  const frame = Buffer.from(print).indexOf(Buffer.from([0xff, 0xc2]));
  const at = frame < 0 ? Buffer.from(print).indexOf(Buffer.from([0xff, 0xc0])) : frame;
  print[at + 9] = 4;
  expect(["print-colours", "bad-picture"]).toContain(await reason(print));
  // says that it is huge
  const huge = whole.slice();
  new DataView(huge.buffer).setUint32(16, 60_000);
  new DataView(huge.buffer).setUint32(20, 60_000);
  expect(["too-large", "bad-picture"]).toContain(await reason(huge));
  await expect(
    done({ do: "mark", place: "all", size: 0.3, strength: 1 }, whole, moving),
  ).rejects.toMatchObject({ reason: "moving", file: 1 });
});
