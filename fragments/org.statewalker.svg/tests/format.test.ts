// An SVG file as the objects of a drawing, and a change of them in its text, in its place only.

import type { DrawingObject, FormatObject, FormatRead } from "@statewalker/fragment.drawing/api";
import { describe, expect, it } from "vitest";
import { svgFormat } from "../src/format.js";
import { isExact } from "../src/objects.js";

const draft = {
  widthOf: (text: string, size: number) => (text.length * size) / 2,
  markup: (id: string) => `<path d="M0 0L9 9" fill="#${id}"/>`,
};
const FILE = `<?xml version="1.0"?>
<!-- a house -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <defs><linearGradient id="sky"><stop stop-color="#aaccff"/></linearGradient></defs>
  <rect id="wall" x="10" y="20" width="80" height="60" style="fill:#ffeecc; stroke: #333"/>
  <g id="roof" transform="rotate(10)">
    <polygon points="0,0 50,-20 100,0" fill='red'/>
    <circle cx="5" cy="6" r="4"   fill="url(#sky)" />
  </g>
  <text x="20" y="95" font-size="12" font-family="Arial" text-anchor="middle">A &amp; B</text>
  <image id="photo" href="data:image/png;base64,AA" x="1" y="2" width="30" height="20"/>
</svg>
`;
const read = (text: string, known?: string) => {
  const its = svgFormat.read(text, draft, known);
  if (!("objects" in its)) throw new Error(its.reason);
  return its;
};
/** The file while a hand works on it: each change is one of the objects, as the server keeps them. */
function open(text = FILE) {
  let now: { text: string; known: string } = { text, known: read(text).known };
  let { objects } = read(text);
  const change = (work: (all: FormatObject[]) => FormatObject[]) => {
    const before = now.text;
    objects = work(structuredClone(objects));
    now = svgFormat.write(now.text, now.known, objects, draft);
    // nothing else is to be written
    expect(svgFormat.write(now.text, now.known, objects, draft)).toEqual(now);
    const [a, b] = [before.split("\n"), now.text.split("\n")];
    return { out: a.filter((l) => !b.includes(l)), in: b.filter((l) => !a.includes(l)) };
  };
  return {
    change,
    set: (id: string, its: Partial<DrawingObject>) =>
      change((all) => all.map((o) => (o.id === id ? { ...o, ...its } : o))),
    get text() {
      return now.text;
    },
    get objects() {
      return objects;
    },
    get read(): FormatRead {
      return read(now.text, now.known);
    },
    one: (id: string) => objects.find((o) => o.id === id) as FormatObject,
  };
}
const TEXT = "//3";

describe("an SVG file as objects", () => {
  it("has each shape with its place, its paint and what it is in", () => {
    const { objects, page } = read(FILE);
    expect(page).toEqual({ x: 0, y: 0, w: 200, h: 100 });
    expect(objects.map(({ id, kind, parent }) => [id, kind, parent])).toEqual([
      ["wall", "rectangle", null],
      ["roof", "group", null],
      ["roof/0", "path", "roof"],
      ["roof/1", "ellipse", "roof"],
      [TEXT, "text", null],
      ["photo", "image", null],
    ]);
    expect(objects[0]).toMatchObject({
      m: [1, 0, 0, 1, 10, 20],
      style: { fill: "#ffeecc", stroke: "#333", width: 1 },
      props: { w: 80, h: 60 },
    });
    expect(objects[3]).toMatchObject({ m: [1, 0, 0, 1, 1, 2], props: { w: 8, h: 8 } });
    expect(objects[3]?.style?.fill).toBe("#aaccff");
    // 5 letters, half a size wide each, around 20
    expect(objects[4]).toMatchObject({ props: { text: "A & B", size: 12, align: "center" } });
    expect(objects[4]?.m[4]).toBe(5);
  });

  it("is refused when it is no SVG, and an empty file is an empty drawing", () => {
    expect(svgFormat.read("<html/>", draft)).toMatchObject({ line: 1 });
    expect(read("").objects).toEqual([]);
    expect(svgFormat.write("", "", [], draft).text).toBe(svgFormat.empty);
  });

  it("says whether the canvas shows all of it", () => {
    const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;
    expect(isExact(svg('<rect width="5" height="5"/><g><title>x</title></g>'))).toBe(true);
    for (const other of [
      '<image href="a.png"/>',
      '<rect width="5" height="5" filter="url(#a)"/>',
      "<style>rect{fill:red}</style>",
      '<text x="1">a <tspan fill="red">b</tspan></text>',
      '<rect width="50%" height="5"/>',
    ])
      expect(isExact(svg(other)), other).toBe(false);
  });
});

describe("a change of an object", () => {
  it("nothing changes: the file stays as it is, letter by letter", () => {
    const its = open();
    expect(its.change((all) => all)).toEqual({ out: [], in: [] });
    expect(its.text).toBe(FILE);
  });

  it("is one of its attributes alone", () => {
    const its = open();
    expect(its.set("wall", { m: [1, 0, 0, 1, 12, 20] }).in).toEqual([
      '  <rect id="wall" x="12" y="20" width="80" height="60" style="fill:#ffeecc; stroke: #333"/>',
    ]);
    expect(its.set("wall", { props: { w: 90, h: 60, r: 3 } }).in).toEqual([
      '  <rect id="wall" x="12" y="20" width="90" height="60" style="fill:#ffeecc; stroke: #333" rx="3"/>',
    ]);
    expect(its.set("wall", { style: { fill: "#fff", opacity: 0.5 } }).in).toEqual([
      '  <rect id="wall" x="12" y="20" width="90" height="60" style="fill:#fff;stroke:none" rx="3" opacity="0.5"/>',
    ]);
    // a place under a transform; a gradient stays
    expect(its.set("roof/1", { m: [1, 0, 0, 1, 11, 2] }).in).toEqual([
      '    <circle cx="15" cy="6" r="4"   fill="url(#sky)" />',
    ]);
    expect(its.set("roof/1", { props: { w: 10, h: 8 } }).in).toEqual([
      '    <ellipse cx="16" cy="6"   fill="url(#sky)" rx="5" ry="4" />',
    ]);
    const { m } = its.one("roof");
    expect(its.set("roof", { m: [m[0], m[1], m[2], m[3], 7, 0] }).in).toEqual([
      '  <g id="roof" transform="matrix(0.984808 0.173648 -0.173648 0.984808 7 0)">',
    ]);
  });

  it("keeps a shape what it is, as long as it can be", () => {
    const its = open();
    const points = [
      { x: 0, y: 0 },
      { x: 50, y: -30 },
      { x: 100, y: 0 },
    ];
    expect(its.set("roof/0", { props: { pieces: [{ closed: true, points }] } }).in).toEqual([
      `    <polygon points="0,0 50,-30 100,0" fill='red'/>`,
    ]);
    const bent = [{ ...points[0], out: [5, 5] }, ...points.slice(1)];
    expect(its.set("roof/0", { props: { pieces: [{ closed: true, points: bent }] } }).in).toEqual([
      `    <path fill='red' d="M0 0C5 5 50 -30 50 -30L100 0Z"/>`,
    ]);
  });

  it("writes words, in lines too", () => {
    const its = open();
    const { props } = its.one(TEXT);
    its.set(TEXT, { props: { ...props, text: "1 < 2" } });
    expect(its.text).toContain('text-anchor="middle">1 &lt; 2</text>');
    its.set(TEXT, { props: { ...props, text: "one\n\nthree" } });
    expect(its.text).toContain(
      '<tspan x="20" dy="0">one</tspan><tspan x="20" dy="15.6">&#160;</tspan><tspan x="20" dy="15.6">three</tspan>',
    );
    const [line] = its.read.objects.filter((o) => o.id === TEXT);
    expect(line).toMatchObject({ props: { text: "one\n\nthree", lead: 1.3 } });
    const { m } = its.one(TEXT);
    line?.m.forEach((v, i) => {
      expect(v).toBeCloseTo(m[i] as number, 2);
    });
  });

  it("names, hides and locks", () => {
    const its = open();
    its.set("wall", { name: "The wall", hidden: true, locked: true });
    const [wall] = its.read.objects;
    expect(wall).toMatchObject({ name: "The wall", hidden: true, locked: true });
    its.set("wall", { name: undefined, hidden: undefined, locked: undefined });
    expect(its.text).toBe(FILE);
  });
});

describe("objects that come, go and change places", () => {
  const box = (id: string, parent: string | null = null): FormatObject => ({
    ...{ id, kind: "rectangle", parent, m: [1, 0, 0, 1, 3, 4] },
    ...{ style: { fill: "#00ff00" }, props: { w: 5, h: 6 } },
  });
  /** A drawing read again has what the server has. */
  const same = (its: ReturnType<typeof open>) => {
    const plain = ({ id, kind, parent, m, props }: FormatObject) => ({
      ...{ id, kind, parent, props },
      m: m.map((v) => Number(v.toFixed(2)) + 0),
    });
    expect(its.read.objects.map(plain)).toEqual(its.objects.map(plain));
  };

  it("a new one is a line more, in its place", () => {
    const its = open();
    const made = its.change((all) => all.toSpliced(4, 0, box("new")));
    expect(made).toEqual({
      out: [],
      in: [
        '  <rect id="new" stroke-linejoin="round" stroke-linecap="round" width="5" height="6" x="3" y="4" fill="#00ff00"/>',
      ],
    });
    expect(its.text.split("\n")[9]).toContain('id="new"');
    same(its);
  });

  it("one that is taken out and comes back is as it was, a picture too", () => {
    for (const ids of [["photo"], ["wall"], ["roof", "roof/0", "roof/1"], ["roof/0"], [TEXT]]) {
      const its = open();
      const was = its.objects;
      its.change((all) => all.filter((o) => !ids.includes(o.id)));
      expect(its.text).not.toBe(FILE);
      same(its);
      its.change(() => was);
      expect(its.text, ids[0]).toBe(FILE);
    }
  });

  it("go over and under each other, into a group and out of it", () => {
    const its = open();
    const was = its.objects;
    const sorted = (...ids: string[]) =>
      its.change((all) => ids.map((id) => all.find((o) => o.id === id) as FormatObject));
    sorted("roof", "roof/0", "roof/1", "photo", TEXT, "wall");
    same(its);
    its.change(() => was);
    expect(its.text).toBe(FILE);
    // a group is made of two, which are in it then, and taken apart again
    const into = (id: string, parent: string | null) => ({ ...its.one(id), parent });
    const group: FormatObject = {
      ...{ id: "both", kind: "group", parent: null, m: [1, 0, 0, 1, 0, 0], props: {} },
    };
    its.change((all) => [
      group,
      into("wall", "both"),
      into("roof", "both"),
      ...all.filter((o) => o.id !== "wall" && o.id !== "roof"),
    ]);
    same(its);
    its.change(() => was);
    expect(its.read.objects.map((o) => o.id)).toEqual(was.map((o) => o.id));
    same(its);
    expect(its.text.replace(/\s+/g, " ")).toBe(FILE.replace(/\s+/g, " "));
  });

  it("all kinds of them are read again as they are", () => {
    const its = open(svgFormat.empty);
    const at = (x: number): FormatObject["m"] => [1, 0, 0, 1, x, 0];
    const style = { stroke: "#112233", width: 2, dash: [4, 2] };
    const pieces = [
      {
        points: [
          { x: 0, y: 0, out: [1, 2] },
          { x: 9, y: 9 },
        ],
      },
    ];
    const all: FormatObject[] = [
      { id: "l", kind: "layer", parent: null, m: at(0), props: {}, name: "Ground" },
      { ...box("r", "l"), style },
      { id: "e", kind: "ellipse", parent: "l", m: at(7), style, props: { w: 4, h: 9 } },
      { id: "p", kind: "path", parent: null, m: at(1), style, props: { pieces } },
      { id: "t", kind: "text", parent: null, m: at(5), props: { text: "Hi", size: 20 } },
      {
        ...{ id: "c", kind: "text", parent: null, m: at(6), style: { fill: "#ff0000" } },
        props: { text: "a b c", size: 20, w: 15 },
      },
      {
        ...{ id: "a", kind: "arrow", parent: null, m: at(8), style },
        props: { from: { node: "r" }, to: { x: 50, y: 5 } },
      },
      {
        ...{ id: "d", kind: "door", parent: null, m: at(9), props: { wide: 80 } },
        drawn: [{ kind: "rectangle", props: { w: 80, h: 10 } }],
      },
    ];
    its.change(() => all);
    same(its);
    const styles = (list: readonly FormatObject[]) => list.map((o) => o.style ?? {});
    expect(styles(its.read.objects)[2]).toEqual({ fill: "none", ...style });
    expect(styles(its.read.objects)[6]).toEqual(style);
    expect(its.read.objects[0]?.name).toBe("Ground");
    expect(its.read.objects[7]?.drawn).toEqual(all[7]?.drawn);
    // no program is asked to know them: what they look like is there
    expect(its.text).toContain('<path d="M0 0L9 9" fill="#a"/></g>');
    its.set("a", { m: at(20) });
    its.set("t", { props: { text: "Hi", size: 20, w: 30 } });
    same(its);
    its.set("t", { props: { text: "Hi", size: 20 } });
    same(its);
    expect(isExact(its.text)).toBe(true);
  });

  it("a file whose elements have a prefix gets new ones with it", () => {
    const its = open('<svg:svg xmlns:svg="http://www.w3.org/2000/svg"><svg:g id="g"/></svg:svg>');
    its.change((all) => [...all, box("b", "g")]);
    expect(its.text).toContain('<svg:g id="g"><svg:rect id="b"');
    same(its);
  });
});

describe("a file from a stranger", () => {
  const svg = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg">${inner}</svg>`;

  it("gives nothing of its scripts and links to the drawing", () => {
    const file = svg(
      '<script>alert(1)</script><a href="javascript:alert(2)"><rect width="5" height="5" onclick="alert(3)"/></a>' +
        '<image href="https://example.org/seen.png" width="9" height="9"/><use href="https://example.org/a.svg#b"/>' +
        '<rect width="5" height="5" fill="url(https://example.org/c.svg#d)"/><foreignObject><p/></foreignObject>',
    );
    expect(JSON.stringify(read(file).objects)).not.toMatch(/alert|example/);
    expect(isExact(file)).toBe(false);
  });

  it("is no harm with numbers and data that are none", () => {
    const wrong = (data: unknown) =>
      `<g data-drawing="${JSON.stringify(data).replaceAll('"', "&quot;")}"><path d="M0 0L1 1"/></g>`;
    const { objects } = read(
      svg(
        '<rect width="1e999" height="5"/><path d="M0 0L1e999 5"/><polygon points="0,0 1,1 1e999,3"/>' +
          '<g transform="scale(1e200) scale(1e200)"/>' +
          wrong({ kind: "arrow", props: { from: 5 } }) +
          wrong({ kind: "path", props: { pieces: 7 } }) +
          wrong({ kind: "ink", props: {}, style: 3 }),
      ),
    );
    expect(JSON.stringify(objects)).not.toContain("null,null");
    expect(objects.flatMap(({ m }) => m).every(Number.isFinite)).toBe(true);
    // what is no object of a drawing is a group as any other
    expect(objects.filter(({ kind }) => kind === "arrow" || kind === "ink")).toEqual([]);
  });

  it("keeps nobody waiting", () => {
    const many = (n: number, text: string) => text.repeat(n);
    const began = performance.now();
    read(svg(many(50_000, '<g id="a"/>')));
    read(svg(`<rect style="fill:red(${many(200_000, ";")}" width="${many(200_000, "1")}x"/>`));
    expect(svgFormat.read(svg(many(5000, "<g>") + many(5000, "</g>")), draft)).toMatchObject({
      reason: expect.stringContaining("200"),
    });
    expect(svgFormat.read(svg(many(11_000_000, " ")), draft)).toHaveProperty("reason");
    expect(performance.now() - began).toBeLessThan(5000);
  });
});
