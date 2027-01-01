// SVG files in the editor and the commands of org.statewalker.drawing: opened, changed in their own
// text, taken back, and kept from who may not.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import drawing from "@statewalker/fragment.drawing";
import * as api from "@statewalker/fragment.drawing/api";
import { server as drawings } from "@statewalker/fragment.drawing/server";
import filesRuntime from "@statewalker/system.files";
import { Move, OpenResource, ReadFile, WriteFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { describe, expect, it } from "vitest";
import { DRAWING_EDITOR } from "../src/api.js";
import svg from "../src/index.js";

const FILE = "resource://notes/house.svg";
const HOUSE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 100">
  <!-- of brick -->
  <rect   x="10" y="20" width="80" height="60" fill='#aa4422'/>
  <g id="roof"><path d="M0 20L50 0L100 20Z"/></g>
</svg>
`;
// biome-ignore lint/suspicious/noExplicitAny: answers are any JSON
type Json = any;

async function application() {
  const app = await testApplication(
    [l10n, workbench, withServer(filesRuntime, filesServer), withServer(drawing, drawings), svg],
    { owner: "alice" },
  );
  const as = (user: string) =>
    commandsOf({ run: (token, args) => app.runAs(user, token, args) } as typeof app, api);
  return {
    app,
    as,
    run: commandsOf(app, api),
    write: (text: string, uri = FILE) => app.run(WriteFile, { uri, text }),
    read: async (uri = FILE) => ((await app.run(ReadFile, { uri })) as Json).text as string,
    /** The component that the file opens in. */
    async shown(uri = FILE) {
      const tab = new Subscriber("tab", await app.connect());
      const { surfaceId } = (await app.run(OpenResource, { uri })) as Json;
      await tab.until(() => tab.model(surfaceId)?.title);
      return tab.components(surfaceId).map(({ component }: Json) => component);
    },
  };
}

describe("an SVG file as a drawing", () => {
  it("is changed in one place of its text, and taken back to the letter", async () => {
    const { run, write, read } = await application();
    await write(HOUSE);
    const { objects, box } = await run.readDrawing({ file: FILE });
    expect(objects.map(({ object }) => [object.id, object.kind])).toEqual([
      ["//0", "rectangle"],
      ["roof", "group"],
      ["roof/0", "path"],
    ]);
    expect(box).toEqual({ x: 0, y: 0, w: 100, h: 80 });
    await run.editDrawing({
      file: FILE,
      steps: [{ do: "transform", ids: ["//0"], move: [5, 0] }],
    });
    expect(await read()).toBe(HOUSE.replace('x="10"', 'x="15"'));
    await run.editDrawing({
      file: FILE,
      steps: [
        { do: "remove", ids: ["//0"] },
        { do: "create", kind: "text", id: "sign", x: 20, y: 90, props: { text: "Inn", size: 12 } },
        { do: "create", kind: "arrow", props: { from: { node: "roof" }, to: { x: 150, y: 50 } } },
      ],
    });
    const now = await read();
    expect(now).not.toContain("#aa4422");
    expect(now).toMatch(/<text id="sign" [^>]*>Inn<\/text>/);
    expect(now).toMatch(/<g id="\w+" data-drawing="[^"]*">/);
    await run.undoDrawing({ file: FILE });
    await run.undoDrawing({ file: FILE });
    expect(await read()).toBe(HOUSE);
    await run.redoDrawing({ file: FILE });
    expect(await read()).toBe(HOUSE.replace('x="10"', 'x="15"'));
  });

  it("keeps the middle of a text where it is, and its place in the file", async () => {
    const { run, write, read } = await application();
    const sign = HOUSE.replace("<!-- of brick -->", '<text x="90" text-anchor="middle">Inn</text>');
    await write(sign);
    await run.editDrawing({
      file: FILE,
      steps: [{ do: "set", ids: ["//0"], props: { text: "The old inn" } }],
    });
    expect(await read()).toBe(sign.replace(">Inn<", ">The old inn<"));
  });

  it("keeps a shape in its place when it is cut, and when that is taken back", async () => {
    const { run, write, read } = await application();
    const SHAPES = [
      '<rect id="a" class="x" x="100" y="100" width="40" height="40" rx="4" fill="red"/>',
      '<circle id="a" cx="120" cy="120" r="20" fill="red"/>',
      '<ellipse id="a" cx="120" cy="120" rx="20" ry="18" fill="red"/>',
      '<rect id="a" x="115" y="95" width="40" height="40" transform="rotate(5)" fill="red"/>',
      '<circle id="a" cx="20" cy="20" r="20" transform="matrix(1 0 .2 1 100 100)" fill="red"/>',
    ];
    for (const [i, shape] of SHAPES.entries()) {
      const uri = `resource://notes/cut-${i}.svg`;
      const text = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200">
  ${shape}
  <rect id="k" x="120" y="90" width="60" height="60" fill="blue"/>
  <rect id="hole" x="107" y="115" width="5" height="5" fill="blue"/>
</svg>
`;
      await write(text, uri);
      const at = async (file: string) => {
        const { objects } = await run.readDrawing({ file, ids: ["a"] });
        const { object, box } = objects[0] as Json;
        return [object.kind, ...Object.values(box as Json).map((n) => Math.round(Number(n) * 50))];
      };
      /** The same as another reader of the file has it, who knows nothing else. */
      const asWritten = async () => {
        const copy = `resource://notes/copy-${i}-${crypto.randomUUID()}.svg`;
        await write(await read(uri), copy);
        return at(copy);
      };
      const before = await at(uri);
      await run.editDrawing({ file: uri, steps: [{ do: "cut", by: "k" }] });
      const cut = await at(uri);
      expect(cut[0]).toBe("path");
      expect(cut).not.toEqual(before);
      expect(await asWritten()).toEqual(cut);
      await run.editDrawing({ file: uri, steps: [{ do: "cut", by: "hole" }] });
      expect(await asWritten()).toEqual(cut);
      await run.undoDrawing({ file: uri });
      await run.undoDrawing({ file: uri });
      expect(await at(uri)).toEqual(before);
      expect(await asWritten()).toEqual(before);
      const now = await read(uri);
      expect(now).not.toContain("<path");
      if (shape.includes("class")) expect(now).toContain('class="x"');
    }
  });

  it("takes over what somebody else writes, and keeps what was done since", async () => {
    const { run, write, read } = await application();
    await write(HOUSE);
    await run.editDrawing({
      file: FILE,
      steps: [{ do: "style", ids: ["roof/0"], style: { fill: "#ff0000" } }],
    });
    const other = (await read()).replace("<!-- of brick -->", '<circle id="sun" r="5"/>');
    await write(other);
    const { objects } = await run.readDrawing({ file: FILE });
    expect(objects.map(({ object }) => object.id)).toEqual(["sun", "//1", "roof", "roof/0"]);
    await run.undoDrawing({ file: FILE });
    expect(await read()).toBe(other.replace(' fill="#ff0000"', ' fill="#000000"'));
  });

  it("is made, copied, renamed and refused as a drawing is", async () => {
    const { app, run, write, read, as } = await application();
    const made = "resource://notes/new.svg";
    await run.newDrawing({
      file: made,
      steps: [{ do: "create", kind: "rectangle", id: "a", x: 1, y: 2, props: { w: 3, h: 4 } }],
    });
    expect(await read(made)).toMatch(/viewBox="0 0 800 600"[\s\S]*<rect id="a" /);
    await app.run(Move, { from: made, to: "resource://notes/old.svg" });
    expect((await run.undoDrawing({ file: "resource://notes/old.svg" })).changed).toBe(1);
    await write("<svg><g></svg>");
    await expect(run.readDrawing({ file: FILE })).rejects.toMatchObject({ code: "unreadable" });
    await write(HOUSE);
    for (const work of [
      () => as("eve").readDrawing({ file: FILE }),
      () => as("eve").editDrawing({ file: FILE, steps: [{ do: "remove", ids: ["roof"] }] }),
    ])
      await expect(work()).rejects.toThrow();
    expect(await read()).toBe(HOUSE);
  });
});

describe("the editor an SVG file opens in", () => {
  it("is the drawing's where that shows all of it, and its own for any other", async () => {
    const { write, shown } = await application();
    await write(HOUSE);
    expect(await shown()).toContain(api.VECTOR_MAP);
    const other = FILE.replace("house", "soft");
    await write(HOUSE.replace("fill=", 'filter="url(#blur)" fill='), other);
    expect(await shown(other)).toContain(DRAWING_EDITOR);
  });
});
