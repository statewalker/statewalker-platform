// Walls and doors in a drawing of org.statewalker.drawing, which knows nothing of them, and the same
// plan in three dimensions.

import "@statewalker/core.host.node/backends";
import { Subscriber } from "@statewalker/core.host/testing";
import { testApplication } from "@statewalker/core.host.node/testing";
import { commandsOf, withServer } from "@statewalker/core.sdk";
import drawing from "@statewalker/fragment.drawing";
import * as drawings from "@statewalker/fragment.drawing/api";
import { server as drawingServer } from "@statewalker/fragment.drawing/server";
import filesRuntime from "@statewalker/system.files";
import { FileActionsFor, ReadFile } from "@statewalker/system.files/api";
import { server as filesServer } from "@statewalker/system.files/server";
import l10n from "@statewalker/system.l10n";
import workbench from "@statewalker/system.workbench";
import { describe, expect, it } from "vitest";
import * as api from "../src/api.js";
import plan from "../src/index.js";
import type { Solid } from "../src/plan.js";
import type { PlanModel } from "../src/views.js";

const file = "resource://notes/house.drawing";
const wall = (id: string, x: number, y: number, dx: number, dy: number) => ({
  ...{ do: "create" as const, kind: "wall", id, x, y },
  props: { from: { x: 0, y: 0 }, to: { x: dx, y: dy } },
});
const door = (id: string, x: number, y: number) => ({
  ...{ do: "create" as const, kind: "door", id, x, y },
});

async function started() {
  const app = await testApplication(
    [
      l10n,
      workbench,
      withServer(filesRuntime, filesServer),
      withServer(drawing, drawingServer),
      plan,
    ],
    { owner: "alice" },
  );
  const run = { ...commandsOf(app, drawings), ...commandsOf(app, api) };
  const objects = async () => {
    const read = await run.readDrawing({ file });
    return Object.fromEntries(
      read.objects.map(({ object, box }) => [object.id, { ...object, box }]),
    );
  };
  return { app, run, objects };
}

describe("a floor plan", () => {
  it("has doors that stand in their walls and go with them", async () => {
    const { app, run, objects } = await started();
    await run.newDrawing({
      file,
      steps: [wall("north", 0, 0, 400, 0), wall("east", 400, 6, 0, 300), door("front", 130, 30)],
    });
    let its = await objects();
    // the wall that was put near the other begins at its end
    expect(its.east?.m.slice(4)).toEqual([400, 0]);
    expect(its.front).toMatchObject({ m: [1, 0, 0, 1, 130, 0], props: { wall: "north", at: 130 } });
    // the wall is open where the door is
    const pieces = () => (its.north?.drawn?.[0]?.props.pieces ?? []) as { points: object[] }[];
    expect(pieces()).toHaveLength(2);
    expect(pieces()[0]?.points[1]).toEqual({ x: 85, y: -10 });

    const before = String(((await app.run(ReadFile, { uri: file })) as { text: string }).text);
    const turn: drawings.Step = { do: "transform", ids: ["north"], turn: 90, about: [0, 0] };
    await run.editDrawing({ file, steps: [turn] });
    its = await objects();
    expect(its.front?.m.slice(4)).toEqual([0, 130]);
    await run.undoDrawing({ file });
    const after = String(((await app.run(ReadFile, { uri: file })) as { text: string }).text);
    expect(after).toBe(before);

    // pulled to another wall, and left where it is when that one goes
    await run.editDrawing({
      file,
      steps: [{ do: "transform", ids: ["front"], move: [260, 200] }],
    });
    its = await objects();
    expect(its.front).toMatchObject({ props: { wall: "east" } });
    expect(its.front?.m.slice(4)).toEqual([400, 200]);
    expect(pieces()).toHaveLength(1);
    await run.editDrawing({ file, steps: [{ do: "remove", ids: ["east"] }] });
    its = await objects();
    expect(its.front?.props.wall).toBeUndefined();
    expect(its.front?.m.slice(4)).toEqual([400, 200]);
  });

  it("is shown in three dimensions, and follows each change", async () => {
    const { app, run } = await started();
    const room = {
      do: "create",
      kind: "rectangle",
      id: "room",
      style: { fill: "#ffeedd" },
    } as const;
    await run.newDrawing({
      file,
      steps: [{ ...room, props: { w: 400, h: 300 } }, wall("north", 0, 0, 400, 0)],
    });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await run.showPlan({ file });
    const solids = () => (tab.model(surfaceId)?.solids ?? []) as Solid[];
    await tab.until(() => solids().length === 2);
    expect(solids()[1]).toEqual({
      ...{ id: "north", kind: "wall", x: 200, y: 125, z: 0, w: 420, h: 250, d: 20, angle: 0 },
    });
    await run.editDrawing({ file, steps: [door("front", 200, 0)] });
    // the wall on both sides and over the door, and the door
    await tab.until(() => solids().length === 5);
    expect(solids().find((s) => s.y === 230)).toMatchObject({ kind: "wall", w: 90, h: 40 });
    await run.editDrawing({ file, steps: [{ do: "remove", ids: ["north", "front"] }] });
    await tab.until(() => solids().length === 1);
  });

  it("says what of a drawing the model leaves out, and lays floors over one another", async () => {
    const { app, run } = await started();
    const shape = (id: string, kind: string, x: number, props: object, fill?: string) => ({
      ...{ do: "create" as const, kind, id, x, y: 0, props },
      ...(fill && { style: { fill } }),
    });
    await run.newDrawing({
      file,
      steps: [
        shape("room", "rectangle", 0, { w: 400, h: 300 }, "#ffeedd"),
        shape("rug", "rectangle", 50, { w: 100, h: 100 }, "#aa0000"),
        shape("yard", "rectangle", 500, { w: 100, h: 100 }, "#00aa00"),
        shape("stove", "ellipse", 20, { w: 60, h: 60 }, "#333333"),
        shape("words", "text", 20, { text: "Stove here" }),
        door("lost", 200, 150),
      ],
    });
    const tab = new Subscriber("tab", await app.connect());
    const { surfaceId } = await run.showPlan({ file });
    await tab.until(() => tab.model(surfaceId)?.solids !== undefined);
    const model = tab.model(surfaceId) as unknown as PlanModel;
    expect(model.solids.map(({ id, y }) => [id, y])).toEqual([
      ["room", 0],
      ["rug", 1],
      ["yard", 0],
    ]);
    expect(model.left).toContain("doors that stand in no wall (1), other shapes (2)");
    expect(model.title).toMatch(/house\.drawing \(3D\)$/);
  });

  it("begins with a room, from the menus, under a name that is free", async () => {
    const { app, run } = await started();
    const folder = "resource://notes/";
    const offered = (await app.run(FileActionsFor, { uris: [folder] })) as {
      command: string;
      args: { folder: string };
    }[];
    const entry = JSON.stringify(offered);
    for (const id of [api.NewPlan.id, drawings.NewDrawing.id]) expect(entry).toContain(id);
    const made = await run.newPlan({ folder });
    expect(made.file).toBe("resource://notes/Floor plan.drawing");
    expect((await run.newPlan({ folder })).file).toBe("resource://notes/Floor plan 2.drawing");
    const { objects } = await run.readDrawing({ file: made.file });
    expect(objects.map(({ object }) => object.kind)).toEqual([
      ...["wall", "wall", "wall", "wall", "door"],
    ]);
    expect(objects.at(-1)?.object.props.wall).toBe(objects[2]?.object.id);
    expect(await run.newDrawing({ name: "Sketch" })).toMatchObject({
      file: "resource://notes/Sketch.drawing",
      changed: 0,
    });
  });

  it("refuses what is no drawing, and a wall without ends", async () => {
    const { run } = await started();
    await expect(run.showPlan({ file: "resource://notes/a.md" })).rejects.toMatchObject({
      code: "not-a-drawing",
    });
    await expect(run.showPlan({ file })).rejects.toMatchObject({ code: "not-found" });
    await expect(
      run.newDrawing({ file, steps: [{ do: "create", kind: "wall", props: {} }] }),
    ).rejects.toMatchObject({ code: "bad-step" });
  });
});
