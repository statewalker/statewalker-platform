// The editor as a page sees it: the surface that all share, which says where the tiles are, and each
// connection's own, with where it looks, what is selected and what the hand moves.

import { Subscriber } from "@statewalker/core.host/testing";
import { connectionViewOf } from "@statewalker/core.sdk/views";
import { EditorsFor, OpenResource, ShowFile } from "@statewalker/system.files/api";
import { expect, test } from "vitest";
import type { Step } from "../src/api.js";
import { inkOf } from "../src/model/ink.js";
import { EDITOR, type EditorModel, type HandModel } from "../src/views.js";
import { application, PLAN } from "./application.js";

const LONG = 60_000;
const SEEN = { x: -500, y: -500, w: 1000, h: 1000 };
const box = (id: string, x: number, y: number): Step => ({
  do: "create",
  id,
  kind: "rectangle",
  x,
  y,
  style: { fill: "#ff4f00" },
  props: { w: 100, h: 60 },
});

/** A page that has the drawing open, and its hand. */
async function page(its: Awaited<ReturnType<typeof application>>, name = "tab") {
  const tab = new Subscriber(name, await its.app.connect());
  const { surfaceId } = (await its.app.run(OpenResource, { uri: PLAN })) as { surfaceId: string };
  await tab.until(() => tab.model(surfaceId)?.changed);
  const shared = () => tab.model(surfaceId) as EditorModel;
  const camera = { x: 1, y: 2, zoom: 1 };
  expect(await tab.act(surfaceId, "open", { camera })).toEqual({ ok: true });
  const own = () => tab.surfaces().find((id) => connectionViewOf(id)?.of === surfaceId);
  await tab.until(() => own() && tab.model(own() as string)?.list);
  const id = own() as string;
  const hand = () => tab.model(id) as HandModel;
  let n = 0;
  return {
    tab,
    surfaceId,
    id,
    shared,
    hand,
    act: async (action: string, context: object = {}) =>
      expect(await tab.act(id, action, context)).toEqual({ ok: true }),
    press: async (x: number, y: number, more: object = {}) => {
      const on = { at: { x, y }, zoom: 1, seen: SEEN, keys: {}, ...more };
      expect(await tab.act(id, "press", { n: ++n, on })).toEqual({ ok: true });
      return n;
    },
  };
}

test(
  "a .drawing file opens in the editor, whose surface says where the tiles are and how to draw them",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    const { editors } = (await its.app.run(EditorsFor, { uri: PLAN })) as {
      editors: { id: string; default?: boolean }[];
    };
    expect(editors[0]).toMatchObject({ id: EDITOR, default: true });
    const { shared, tab, surfaceId } = await page(its);
    expect(shared()).toMatchObject({ title: "plan.drawing", problem: "", locked: false, slots: 1 });
    expect(shared().layers.map((l) => l.id)).toEqual(["f", "l", "g", "t"]);
    const { url } = shared().tiles ?? { url: "" };
    const path = url.replace("fragment://org.statewalker.drawing/", "");
    const tile = path.replace("{z}", "0").replace("{x}", "0").replace("{y}", "0");
    await its.seen(tile);
    // each change tells of the tiles that it made wrong
    const { rev } = shared().changed;
    await its.run.editDrawing({ file: PLAN, steps: [box("b", 50, 20)] });
    await tab.until(() => shared().changed.rev > rev);
    expect(shared().changed.recent.at(-1)).toEqual({ rev: rev + 1, tiles: ["0/0/0"] });

    // a file that is none says why, and is drawn again once it is mended
    await its.write("nothing of ours");
    await tab.until(() => shared().problem && !shared().tiles);
    expect(shared().problem).toMatch(/plan\.drawing.*line 1/);
    await its.write("");
    await tab.until(() => !shared().problem && shared().tiles);
    expect(tab.surfaces()).toContain(surfaceId);
  },
  LONG,
);

test(
  "a hand takes an object, moves it and lets go: one change, which its person takes back",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 300, 7)] });
    const { hand, act, press, tab, id } = await page(its);
    expect(hand().camera).toEqual({ x: 1, y: 2, zoom: 1 });
    // the page writes where it looks as it goes
    expect(await tab.write(id, "/camera", { x: 5, y: 5, zoom: 2 })).toEqual({ ok: true });
    expect(hand().camera).toEqual({ x: 5, y: 5, zoom: 2 });
    expect(hand().list?.parts.map((p) => p.id)).toEqual(["b", "a"]);

    const n = await press(50, 30);
    expect(hand()).toMatchObject({ ids: ["a"], lifted: { n, moving: [{ id: "a", slot: 0 }] } });
    expect(hand().selected).toMatchObject({
      box: { x: 0, y: 0, w: 100, h: 60 },
      style: { fill: "#ff4f00" },
      one: { kind: "rectangle" },
    });
    await act("keys", { n, keys: { shift: true } });
    expect(hand().lifted).toMatchObject({ keys: { shift: true } });
    // pulled to the line of the other, 7 down
    await act("drop", { n, at: { x: 130, y: 35 }, keys: {} });
    expect(hand()).toMatchObject({ dropped: { n, rev: 2 } });
    expect(hand().selected?.box).toEqual({ x: 80, y: 7, w: 100, h: 60 });
    await act("undo");
    await tab.until(() => hand().selected?.box?.x === 0);
    await act("redo");
    await tab.until(() => hand().selected?.box?.x === 80);

    // let go where it came down, nothing changes; one that is over is not taken for another
    const again = await press(100, 30);
    await act("drop", { n, at: { x: 0, y: 0 }, keys: {} });
    expect(hand().lifted).toMatchObject({ n: again });
    await act("drop", { n: again });
    expect(hand().lifted).toBeFalsy();
    expect(hand().dropped).toEqual({ n: again });
    await press(-200, -200);
    expect(hand()).toMatchObject({ ids: [] });
  },
  LONG,
);

test(
  "objects are selected by a box, grouped, and a group is gone into and out of",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 300, 0)] });
    const { hand, act, press } = await page(its);
    await act("select", { box: { x: -10, y: -10, w: 500, h: 200 } });
    expect(hand().ids.sort()).toEqual(["a", "b"]);
    await act("edit", { steps: [{ do: "group", ids: ["a", "b"], id: "g" }], take: true });
    expect(hand()).toMatchObject({ ids: ["g"], selected: { one: { kind: "group", holds: true } } });
    await act("enter", { at: { x: 50, y: 30 }, zoom: 1 });
    expect(hand()).toMatchObject({ ids: ["a"], inGroup: "g" });
    await press(350, 30);
    expect(hand()).toMatchObject({ ids: ["b"], inGroup: "g" });
    await press(-200, -200);
    expect(hand().inGroup).toBeFalsy();
    await press(350, 30);
    expect(hand().ids).toEqual(["g"]);
    await act("edit", { steps: [{ do: "remove", ids: ["g"] }] });
    expect(hand().ids).toEqual([]);
  },
  LONG,
);

test(
  "each page has its own hand, and what one changes the other sees",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    const [one, two] = [await page(its, "one"), await page(its, "two")];
    await one.press(50, 30);
    expect(two.hand().ids).toEqual([]);
    expect(two.tab.surfaces()).not.toContain(one.id);
    await two.act("edit", { steps: [{ do: "style", ids: ["a"], style: { fill: "#0000ff" } }] });
    await one.tab.until(() => one.hand().selected?.style.fill === "#0000ff");
    await two.act("edit", { steps: [{ do: "remove", ids: ["a"] }] });
    await one.tab.until(() => !one.hand().ids.length);
    await one.tab.until(() => !one.hand().list?.parts.length);
  },
  LONG,
);

test(
  "what is long to hand over goes by an address",
  async () => {
    const its = await application();
    const points = Array.from({ length: 6000 }, (_, i) => ({ x: i / 10, y: Math.sin(i) * 50 }));
    await its.run.newDrawing({
      file: PLAN,
      steps: [
        {
          do: "create",
          id: "p",
          kind: "path",
          style: { stroke: "#000000", width: 20 },
          props: { pieces: [{ points }] },
        },
      ],
    });
    const { hand, press } = await page(its);
    await press(300, 0);
    const { nodes } = hand().lifted as { nodes: { address: string } };
    expect(nodes.address).toMatch(/^lifted\//);
    const answer = await its.ask("alice", nodes.address);
    expect(((await answer.json()) as { id: string }[]).map((n) => n.id)).toEqual(["p"]);
    expect(hand().selected?.one?.props).toBeUndefined();
  },
  LONG,
);

test(
  "what the page made by itself goes into the drawing, and the drawing beside it as a picture",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    const { act, hand, shared, tab } = await page(its);
    await act("make", { kind: "text", props: { text: "Hi" }, m: [1, 0, 0, 1, 5, 6] });
    expect(hand().selected?.one).toMatchObject({ kind: "text", props: { text: "Hi" } });
    // it is known which tiles show it
    expect(hand().rev).toBe(2);
    await tab.until(() => shared().changed.rev === 2);
    await act("press", {
      n: 9,
      on: {
        ...{ at: { x: 300, y: 300 }, zoom: 1, seen: SEEN, keys: {} },
        make: { kind: "ellipse", style: { fill: "#00ff00" } },
      },
    });
    await act("drop", { n: 9, keys: {}, at: { x: 340, y: 320 } });
    expect(hand().selected?.one).toMatchObject({ kind: "ellipse", props: { w: 40, h: 20 } });
    expect(await tab.act(tab.surfaces()[0] as string, "make", {})).not.toEqual({ ok: true });

    await act("saveSvg");
    expect(await its.read("resource://notes/plan.svg")).toContain(">Hi</tspan>");
  },
  LONG,
);

test(
  "the eraser takes strokes only, as one change of its way",
  async () => {
    const its = await application();
    const ink = (id: string, x: number): Step => ({
      do: "create",
      id,
      kind: "ink",
      x,
      y: 0,
      style: { stroke: "#1f2933" },
      props: inkOf(
        [0, 20, 40, 60].map((y) => ({ x: 0, y })),
        4,
      ),
    });
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), ink("i", 20), ink("j", 60)] });
    const { act, hand } = await page(its);
    const way = (...xs: number[]) => xs.map((x) => ({ x, y: 30 }));
    await act("rub", { n: 1, way: way(0, 30), by: 4, over: false });
    expect(hand().rubbed).toEqual({ n: 1, ids: ["i"] });
    await act("rub", { n: 1, way: way(30, 90), by: 4, over: true });
    const ids = async () =>
      (await its.run.readDrawing({ file: PLAN })).objects.map((o) => o.object.id);
    expect(await ids()).toEqual(["a"]);
    await act("undo");
    expect(await ids()).toEqual(["a", "i", "j"]);
  },
  LONG,
);

test(
  "in a text it is a picture, which whoever may read the file gets, and is worked in there",
  async () => {
    const its = await application();
    await its.run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    await its.app.call("share", "vera", "viewer");
    const tab = new Subscriber("tab", await its.app.connect());
    const shown = (await its.app.run(ShowFile, { uri: PLAN })) as { surfaceId: string };
    expect(shown.surfaceId).toContain("plan.drawing");
    await tab.until(() => tab.model(shown.surfaceId)?.changed);
    const shared = () => tab.model(shown.surfaceId) as EditorModel;
    expect(shared()).toMatchObject({ title: "plan.drawing", box: { w: 100 } });
    const path = String(shared().picture).replace("fragment://org.statewalker.drawing/", "");
    const picture = await its.ask("vera", path);
    expect(picture.headers.get("content-type")).toBe("image/svg+xml");
    expect(picture.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(await picture.text()).toContain("#ff4f00");
    await its.app.call("setRules", [{ path: PLAN, mode: "hidden", role: "viewer" }]);
    expect((await its.ask("vera", path)).status).toBe(404);
    expect((await its.ask("mallory", path)).ok).toBe(false);

    // in a site, which may be dark, it has its paper
    expect(await its.picture()).toMatch(/^<svg style="background:#fff" .*viewBox/);
    await its.write("nothing of ours");
    await expect(its.picture()).rejects.toThrow();
    await its.write("");
    await tab.until(() => shared().tiles);

    // the hand is that of the editor
    const camera = { x: 1, y: 2, zoom: 1 };
    expect(await tab.act(shown.surfaceId, "open", { camera })).toEqual({ ok: true });
    await tab.until(() =>
      tab.surfaces().some((id) => connectionViewOf(id)?.of === shown.surfaceId),
    );
  },
  LONG,
);
