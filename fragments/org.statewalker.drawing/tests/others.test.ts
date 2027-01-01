// Kinds of objects that another fragment adds: drawn, taken, moved, saved and taken back as ours
// are, without a word about them in this fragment.

import { defineFragment, provide } from "@statewalker/core.sdk";
import { s } from "@statewalker/core.sdk/schema";
import { describe, expect, it } from "vitest";
import { type Completed, type DrawingObject, ObjectKinds } from "../src/api.js";
import { application, PLAN } from "./application.js";

const Place = s.strict({ x: s.number(), y: s.number() });
type Beam = { from: { x: number; y: number }; to: { x: number; y: number } };

/** Beams, 10 thick, and lamps, each of which hangs on the beam it is the nearest to. */
const building = (broken = { is: false }) =>
  defineFragment({
    id: "org.example.building",
    title: "Building",
    contributes: [
      provide(ObjectKinds, {
        level: "workspace",
        create: () => ({
          kinds: {
            beam: {
              title: "Beam",
              props: s.strict({ from: Place, to: Place }),
              tool: { icon: "minus", makes: "from-to" as const },
            },
            lamp: { title: "Lamp", props: s.strict({}) },
          },
          complete(objects, changed) {
            if (broken.is) throw new Error("no light");
            const beams = objects.filter((o) => o.kind === "beam");
            const top = ({ m, props }: DrawingObject) => m[5] + (props as Beam).from.y;
            return objects.flatMap(({ id, kind, m, props }): Completed[] => {
              if (kind === "beam") {
                if (!changed.has(id)) return [];
                const { from, to } = props as Beam;
                const size = { w: to.x - from.x, h: 10 };
                return [
                  {
                    id,
                    drawn: [{ kind: "rectangle", style: { fill: "#884400" }, props: size }],
                  },
                ];
              }
              const y = beams[0] ? top(beams[0]) + 10 : m[5];
              return [
                {
                  id,
                  m: [1, 0, 0, 1, m[4], y],
                  drawn: [
                    {
                      kind: "ellipse",
                      style: { fill: "#ffee00" },
                      props: { w: 8, h: 8 },
                    },
                  ],
                },
              ];
            });
          },
        }),
      }),
    ],
  });
const beam = {
  do: "create",
  kind: "beam",
  id: "beam",
  x: 0,
  y: 100,
  props: { from: { x: 0, y: 0 }, to: { x: 200, y: 0 } },
} as const;
const lamp = { do: "create", kind: "lamp", id: "lamp", x: 50, y: 0, props: {} } as const;

describe("objects of another fragment's kinds", () => {
  it("are drawn as it says, and follow each other in one change", async () => {
    const { run, seen, tiles, ...its } = await application("", [building()]);
    await run.newDrawing({ file: PLAN, steps: [beam, lamp] });
    const at = await tiles();
    const shown = async () => (await seen(`${at}/0/0/0`)).map(({ id, c }) => [id, c]);
    // at zoom 0 they are too small: a unit is less than a pixel
    expect(await shown()).toEqual([]);
    const near = (await seen(`${at}/11/1024/1024`)).map(({ id, c }) => `${id} ${c}`).sort();
    expect(near).toEqual(["beam #884400", "lamp #ffee00"]);

    const where = async () => {
      const { objects } = await run.readDrawing({ file: PLAN });
      return Object.fromEntries(objects.map(({ object, box }) => [object.id, box?.y]));
    };
    expect(await where()).toEqual({ beam: 100, lamp: 110 });
    const before = await its.read();
    const wrong = await its.changes(() =>
      run.editDrawing({ file: PLAN, steps: [{ do: "transform", ids: ["beam"], move: [0, 40] }] }),
    );
    expect(await where()).toEqual({ beam: 140, lamp: 150 });
    expect(wrong).toContain("11/1024/1024");
    // the lamp's move is a part of the beam's, in the file and when it is taken back
    expect((await its.read()).split("\n")[2]).toContain("[1,0,0,1,50,150]");
    await run.undoDrawing({ file: PLAN });
    expect(await its.read()).toBe(before);
    await run.redoDrawing({ file: PLAN });
    expect(await where()).toEqual({ beam: 140, lamp: 150 });
  });

  it("are checked as their fragment says, and refused where nobody knows them", async () => {
    const known = await application("", [building()]);
    await known.run.newDrawing({ file: PLAN });
    const wrong = { ...beam, props: { from: { x: 0, y: 0 } } };
    await expect(known.run.editDrawing({ file: PLAN, steps: [lamp, wrong] })).rejects.toMatchObject(
      { code: "bad-step", data: { step: 2, reason: expect.stringContaining("beam props") } },
    );
    await known.run.editDrawing({ file: PLAN, steps: [beam] });
    await expect(
      known.run.editDrawing({
        file: PLAN,
        steps: [{ do: "set", ids: ["beam"], props: { to: 5 } }],
      }),
    ).rejects.toMatchObject({ code: "bad-step" });

    const unknown = await application();
    await unknown.run.newDrawing({ file: PLAN });
    await expect(unknown.run.editDrawing({ file: PLAN, steps: [beam] })).rejects.toMatchObject({
      code: "bad-step",
      data: { reason: expect.stringContaining('no kind "beam"') },
    });
  });

  it("are shown and moved in an application without that fragment, and in a picture", async () => {
    const known = await application("", [building()]);
    await known.run.newDrawing({ file: PLAN, steps: [beam, lamp] });
    const { run, seen, tiles, picture, ...its } = await application();
    await its.write(await known.read());
    expect(await seen(`${await tiles()}/11/1024/1024`)).toHaveLength(2);
    expect(await picture()).toContain("#ffee00");
    await run.editDrawing({
      file: PLAN,
      steps: [{ do: "transform", ids: ["beam"], move: [5, 0] }],
    });
    const { objects } = await run.readDrawing({ file: PLAN, ids: ["beam"] });
    expect(objects[0]?.box).toEqual({ x: 5, y: 100, w: 200, h: 10 });
  });

  it("are worked out when somebody else wrote the file, and a fault of theirs stops nobody", async () => {
    const broken = { is: false };
    const { run, ...its } = await application("", [building(broken)]);
    const line = ({ do: _, x, y, ...more }: typeof beam | typeof lamp, order: string) =>
      JSON.stringify({ ...more, order, m: [1, 0, 0, 1, x, y] });
    await its.write(`${line(beam, "a0")}\n${line(lamp, "a1")}\n`);
    const { objects } = await run.readDrawing({ file: PLAN });
    expect(objects.map(({ box }) => box?.y)).toEqual([100, 110]);
    broken.is = true;
    await run.editDrawing({
      file: PLAN,
      steps: [{ do: "transform", ids: ["beam"], move: [0, 5] }],
    });
    const after = await run.readDrawing({ file: PLAN });
    expect(after.objects.map(({ box }) => box?.y)).toEqual([105, 110]);
  });
});
