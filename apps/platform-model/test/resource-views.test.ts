// Typed views of one resource (statewalker/statewalker-root#705), through a real app runtime:
//   - one TypeScript file read as text, a syntax tree, JavaScript, minified JavaScript and Markdown,
//     each `resource+<view>://…`, the last three made from the tree (a chain);
//   - one PNG read as a smaller JPEG (`?w=`) and as its metadata (JSON);
//   - a change to the file recomputes every view made from it;
//   - the workbench opens a view URI as it opens a file: a read-only viewer of the rendition,
//     reloaded when the file changes; a resource lists the views it offers ("Open as…").

import { deflateSync } from "node:zlib";
import { Subscriber } from "@statewalker/core.app-runtime/testing";
import { localHost } from "@statewalker/core.host.node";
import { OpenResource, ViewsOf, WriteFile } from "@statewalker/system.files/api";
import jpeg from "jpeg-js";
import { expect, test } from "vitest";
import { catalog } from "../apps/catalog.ts";

// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;
const RT = "test/views";
const TS = "resource://notes/geo.ts";

const SOURCE = `import type { Shape } from "./shapes";
// Geometry helpers.
export interface Point { x: number; y: number }
type Pair = [number, number];

/** The distance between two points. */
export function distance(a: Point, b: Point): number {
  const dx: number = a.x - b.x;
  const dy = (a.y - b.y) as number;
  return Math.sqrt(dx * dx + dy * dy);
}

/** Counts what it is given. */
export class Counter<T> implements Shape {
  private count: number = 0;
  add(item: T): number {
    this.count++;
    return this.count;
  }
}

export const twice = (xs: number[]): number[] => [...xs, ...xs];
`;

/** A module's exports, from its JavaScript text. */
const load = (js: string) => import(`data:text/javascript;base64,${btoa(js)}`);

/** A width x height PNG (8-bit RGBA, filter 0), each pixel's colour from `pixel`. */
function png(width: number, height: number, pixel: (x: number, y: number) => number[]): Uint8Array {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (bytes: Uint8Array) => {
    let c = 0xffffffff;
    for (const x of bytes) c = (crcTable[(c ^ x) & 0xff] ?? 0) ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc(out.subarray(4, 8 + data.length)));
    return out;
  };
  const header = new Uint8Array(13);
  const h = new DataView(header.buffer);
  h.setUint32(0, width);
  h.setUint32(4, height);
  header.set([8, 6, 0, 0, 0], 8);
  const raw = new Uint8Array(height * (1 + width * 4));
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) raw.set([...pixel(x, y), 255], y * (1 + width * 4) + 1 + x * 4);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", header),
    chunk("IDAT", new Uint8Array(deflateSync(raw))),
    chunk("IEND", new Uint8Array()),
  ];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function runtime() {
  const h = localHost(catalog);
  const run = (command: { id: string }, args: object) =>
    h.api("runtime", RT, "run", command.id, args) as Promise<Json>;
  const open = (uri: string) => h.api("runtime", RT, "open", uri) as Promise<Json>;
  return { h, run, open };
}

test("one TypeScript file as text, a syntax tree, JavaScript, minified JavaScript and Markdown", async () => {
  const { h, run, open } = runtime();
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: TS, text: SOURCE });

  expect((await run(ViewsOf, { uri: TS })).views).toEqual(
    expect.arrayContaining([
      "text",
      "ast",
      "org.statewalker.javascript.javascript",
      "org.statewalker.javascript.minified",
      "org.statewalker.javascript.markdown",
      "editor",
    ]),
  );

  expect(await open("resource+text://notes/geo.ts")).toEqual({
    mime: "text/typescript",
    body: SOURCE,
  });

  const ast = await open("resource+ast://notes/geo.ts");
  expect(ast.mime).toBe("application/vnd.lezer.tree+json");
  expect(ast.body.type).toBe("Script");
  expect(ast.body.children.map((n: Json) => n.type)).toContain("TypeAliasDeclaration");

  const js = await open("resource+org.statewalker.javascript.javascript://notes/geo.ts");
  expect(js.mime).toBe("text/javascript");
  expect(js.body).not.toMatch(
    /interface|: number|as number|implements|private|import type|type Pair/,
  );
  expect(js.body).toContain("/** The distance between two points. */");
  const m = await load(js.body);
  expect(m.distance({ x: 0, y: 0 }, { x: 3, y: 4 })).toBe(5);
  expect(new m.Counter().add("a")).toBe(1);
  expect(m.twice([1])).toEqual([1, 1]);

  const min = await open("resource+org.statewalker.javascript.minified://notes/geo.ts");
  expect(min.mime).toBe("text/javascript");
  expect(min.body).not.toMatch(/\/\/|\/\*|\n/);
  expect(min.body.length).toBeLessThan(js.body.length * 0.75);
  const mm = await load(min.body);
  expect(mm.distance({ x: 0, y: 0 }, { x: 6, y: 8 })).toBe(10);
  expect(mm.twice([2])).toEqual([2, 2]);

  const md = await open("resource+org.statewalker.javascript.markdown://notes/geo.ts");
  expect(md.mime).toBe("text/markdown");
  expect(md.body).toContain("# geo.ts");
  expect(md.body).toContain("- `function distance` — The distance between two points.");
  expect(md.body).toContain("- `class Counter` — Counts what it is given.");
  expect(md.body).toContain("- `interface Point`");
  expect(md.body).toContain("```ts\n");

  // a change recomputes every view made from the file
  await run(WriteFile, { uri: TS, text: "export const answer: number = 42;\n" });
  expect((await open("resource+org.statewalker.javascript.minified://notes/geo.ts")).body).toBe(
    "export const answer=42;",
  );
  expect(
    (await open("resource+org.statewalker.javascript.markdown://notes/geo.ts")).body,
  ).toContain("- `const answer`");
});

test("what the prototype's type stripper does not handle is an error, not wrong JavaScript", async () => {
  const { h, run, open } = runtime();
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: "resource://notes/e.ts", text: "export enum Color { Red }\n" });
  await expect(open("resource+org.statewalker.javascript.javascript://notes/e.ts")).rejects.toThrow(
    /EnumDeclaration/,
  );
  // the tree itself is fine
  expect((await open("resource+ast://notes/e.ts")).body.type).toBe("Script");
});

test("one PNG as a smaller JPEG and as its metadata", async () => {
  const { h, run, open } = runtime();
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  // red on the left, blue on the right, with noise: a photo compresses badly as PNG
  let seed = 1;
  const noise = () => {
    seed = (seed * 1103515245 + 12345) % 2 ** 31;
    return (seed % 41) - 20;
  };
  const bytes = png(128, 64, (x) =>
    (x < 64 ? [200, 40, 40] : [40, 40, 200]).map((c) => c + noise()),
  );
  await run(WriteFile, {
    uri: "resource://notes/red.png",
    base64: Buffer.from(bytes).toString("base64"),
  });

  expect(await open("resource+meta://notes/red.png")).toEqual({
    mime: "application/json",
    body: { format: "PNG", width: 128, height: 64 },
  });
  const thumb = await open("resource+thumb://notes/red.png?w=16");
  expect(thumb.mime).toBe("image/jpeg");
  expect(thumb.body).toBeInstanceOf(Uint8Array);
  expect([...thumb.body.subarray(0, 2)]).toEqual([0xff, 0xd8]);
  expect(thumb.body.length).toBeLessThan(bytes.length / 10);
  const decoded = jpeg.decode(thumb.body, { useTArray: true });
  expect([decoded.width, decoded.height]).toEqual([16, 8]);
  const at = (x: number, y: number) => [
    ...decoded.data.subarray((y * 16 + x) * 4, (y * 16 + x) * 4 + 3),
  ];
  const near = (a: number[], b: number[]) =>
    a.reduce((n, v, i) => n + Math.abs(v - (b[i] ?? 0)), 0) < 45;
  expect(near(at(2, 4), [200, 40, 40])).toBe(true);
  expect(near(at(13, 4), [40, 40, 200])).toBe(true);
  // another width is another rendition
  const wide = await open("resource+thumb://notes/red.png?w=32");
  expect(jpeg.decode(wide.body, { useTArray: true }).width).toBe(32);
  expect((await open("resource+thumb://notes/red.png?w=16")).body).toEqual(thumb.body); // cached
});

test("the workbench opens a view URI in a read-only viewer that follows its file", async () => {
  const { h, run } = runtime();
  await h.api("runtime", RT, "create", {
    id: RT,
    owner: "test",
    application: "org.statewalker.app.files",
  });
  await run(WriteFile, { uri: TS, text: SOURCE });
  const tab = new Subscriber("tab", h.connect(RT));

  const view = "resource+org.statewalker.javascript.minified://notes/geo.ts";
  const { surfaceId } = await run(OpenResource, { uri: view });
  expect(surfaceId).toBe(`editor:${view}`);
  await tab.until(() => tab.model(surfaceId)?.text);
  expect(tab.model(surfaceId).text).toContain("export function distance(a,b){");
  expect(tab.model(surfaceId).title).toBe("geo.ts (minified)");

  await run(WriteFile, { uri: TS, text: "export const answer: number = 42;\n" });
  await tab.until(() => tab.model(surfaceId)?.text === "export const answer=42;");
});
