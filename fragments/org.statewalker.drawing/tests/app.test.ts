// The drawings as people and agents work on them: the file and its lines, each step, what is taken
// back beside others' changes, and who may do what.

import { asAgent, withConnections } from "@statewalker/core.sdk/access/tokens";
import { expect, test } from "vitest";
import { EditDrawing, type Step, UndoDrawing } from "../src/api.js";
import { application, PLAN } from "./application.js";

const LONG = 60_000;
const box = (id: string, x: number, y: number, fill = "#ff4f00"): Step => ({
  do: "create",
  id,
  kind: "rectangle",
  x,
  y,
  style: { fill },
  props: { w: 100, h: 60 },
});

test(
  "a new drawing is a file of one line for each object, and another is not made over it",
  async () => {
    const { run, read } = await application();
    const made = await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 50, 20)] });
    expect(made).toEqual({ file: PLAN, changed: 2, ids: [["a"], ["b"]] });
    const lines = (await read()).trimEnd().split("\n");
    expect(lines[0]).toBe('{"drawing":1}');
    expect(lines.slice(1).map((line) => JSON.parse(line).id)).toEqual(["a", "b"]);
    await expect(run.newDrawing({ file: PLAN })).rejects.toMatchObject({ code: "exists" });
    await expect(run.newDrawing({ file: "resource://notes/a.txt" })).rejects.toMatchObject({
      code: "not-a-drawing",
    });
  },
  LONG,
);

test(
  "a change is a change of its objects' lines only, also in a file somebody wrote",
  async () => {
    const { run, write, read } = await application();
    const odd = [
      '{ "id": "one", "kind": "rectangle", "props": { "w": 10, "h": 10 }, "note": "mine" }',
      '{"kind":"ellipse","id":"two","order":"a5","props":{"w":30,"h":30}}',
      '{"id":"three","kind":"from-elsewhere","props":{"any":[1,2]}}',
    ];
    await write(odd.join("\r\n"));
    await run.editDrawing({
      file: PLAN,
      steps: [{ do: "transform", ids: ["two"], move: [5, 6] }, box("four", 1, 1)],
    });
    const lines = (await read()).split("\r\n");
    expect(lines).toHaveLength(4);
    expect([lines[0], lines[2]]).toEqual([odd[0], odd[2]]);
    expect(JSON.parse(lines[1] as string)).toMatchObject({ id: "two", m: [1, 0, 0, 1, 5, 6] });
    // taken back, each line is where it was
    await run.undoDrawing({ file: PLAN });
    const after = (await read()).split("\r\n").map((line) => JSON.parse(line));
    expect(after.map(({ id }) => id)).toEqual(["one", "two", "three"]);
    expect(after[1].m).toEqual([1, 0, 0, 1, 0, 0]);
  },
  LONG,
);

test(
  "a new drawing whose steps can't be done leaves no file behind",
  async () => {
    const { run } = await application();
    const made = () =>
      run.newDrawing({
        name: "Bad",
        steps: [{ do: "create", kind: "no-kind", props: {} }] as unknown as Step[],
      });
    await expect(made()).rejects.toMatchObject({ code: "bad-step" });
    await expect(run.readDrawing({ file: "resource://notes/Bad.drawing" })).rejects.toThrow();
    const { file } = await run.newDrawing({ name: "Bad", steps: [box("a", 0, 0)] });
    expect(file).toMatch(/\/Bad\.drawing$/);
  },
  LONG,
);

test(
  "what somebody writes into the file is taken over beside the changes made here",
  async () => {
    const { run, write, read } = await application();
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 200, 0)] });
    const text = await read();
    await write(
      `${text.replace('"w":100', '"w":111')}{"id":"c","kind":"ellipse","props":{"w":1,"h":1}}\n`,
    );
    await run.editDrawing({ file: PLAN, steps: [{ do: "remove", ids: ["b"] }] });
    const { objects } = await run.readDrawing({ file: PLAN });
    expect(objects.map(({ object }) => object.id).sort()).toEqual(["a", "c"]);
    expect(objects.find(({ object }) => object.id === "a")?.object.props).toMatchObject({ w: 111 });
    // an undo brings back what was here, and leaves what came from there
    await run.undoDrawing({ file: PLAN });
    expect((await read()).match(/"id":"(\w)"/g)).toHaveLength(3);
  },
  LONG,
);

test(
  "a file that can't be read says where and why",
  async () => {
    const { run, write } = await application();
    const unread = async (text: string) => {
      await write(text);
      return run.readDrawing({ file: PLAN }).then(
        () => undefined,
        (e) => ({ code: e.code, ...e.data }),
      );
    };
    expect(await unread('{"id":"a","kind":"group"}\n<<<<<<< ours\n')).toMatchObject({
      code: "unreadable",
      file: "plan.drawing",
      line: 2,
    });
    expect(await unread('{"id":"a","kind":"group"}\n\n{"id":"a","kind":"group"}')).toMatchObject({
      line: 3,
    });
    expect(await unread('{"drawing":2}\n')).toMatchObject({ line: 1 });
    for (const object of [
      { kind: "path", props: { pieces: [{}] } },
      { kind: "path", props: { pieces: [null] } },
      { kind: "ink" },
      { kind: "arrow", props: { from: null } },
      { kind: "group", style: { dash: "4" } },
    ])
      expect(
        await unread(`{"drawing":1}\n${JSON.stringify({ id: "a", ...object })}`),
      ).toMatchObject({
        code: "unreadable",
        line: 2,
        reason: expect.stringMatching(/^(props|style)[^:]*: [^[]/),
      });
    // what has no end, or is in itself, is shown at the top and breaks nothing
    expect(
      await unread(
        '{"id":"a","kind":"group","parent":"b"}\n{"id":"b","kind":"group","parent":"a"}',
      ),
    ).toBeUndefined();
    await run.editDrawing({ file: PLAN, steps: [{ do: "remove", ids: ["a", "b"] }] });
    await expect(run.readDrawing({ file: "resource://notes/no.drawing" })).rejects.toMatchObject({
      code: "not-found",
    });
  },
  LONG,
);

test(
  "what a program outside writes is taken over, and never written over",
  async () => {
    const { run, read, behind } = await application();
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 200, 100)] });
    const text = await read();
    const theirs = (w: number) =>
      `${text}{"id":"theirs","kind":"ellipse","props":{"w":${w},"h":9}}\n`;
    await run.readDrawing({ file: PLAN });
    await behind(PLAN, theirs(9));
    const { objects } = await run.readDrawing({ file: PLAN });
    expect(objects.map(({ object }) => object.id).sort()).toEqual(["a", "b", "theirs"]);
    await behind(PLAN, theirs(77));
    await run.editDrawing({ file: PLAN, steps: [{ do: "remove", ids: ["b"] }] });
    const after = await run.readDrawing({ file: PLAN });
    expect(after.objects.map(({ object }) => [object.id, object.props.w])).toEqual(
      expect.arrayContaining([["theirs", 77]]),
    );
    expect(after.total).toBe(2);
    expect(await read()).toContain('"w":77');
  },
  LONG,
);

test(
  "steps: all of them or none, and what each does",
  async () => {
    const { run, read } = await application();
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 200, 100)] });
    const before = await read();
    const edit = async (...steps: Step[]) => (await run.editDrawing({ file: PLAN, steps })).ids;
    const boxes = async () =>
      Object.fromEntries(
        (await run.readDrawing({ file: PLAN })).objects.map(({ object, box }) => [
          object.id,
          box && [box.x, box.y, box.w, box.h].map((n) => Math.round(n)),
        ]),
      );

    await expect(
      edit({ do: "remove", ids: ["a"] }, { do: "remove", ids: ["x"] }),
    ).rejects.toMatchObject({ code: "no-object", data: { step: 2, id: "x" } });
    await expect(
      edit({ do: "create", kind: "rectangle", props: { w: -1, h: 2 } }),
    ).rejects.toMatchObject({ code: "bad-step", data: { step: 1 } });
    await expect(edit({ do: "transform", ids: ["a"], scale: [0, 1] })).rejects.toThrow(/no size/);
    expect(await read()).toBe(before);

    await edit({ do: "transform", ids: ["a", "b"], scale: [2, 2], move: [10, 0] });
    expect(await boxes()).toEqual({ a: [-140, -80, 200, 120], b: [260, 120, 200, 120] });
    await edit({ do: "fit", id: "a", box: { x: 0, y: 0, w: 50, h: 50 } });
    expect((await boxes()).a).toEqual([-140, -80, 100, 100]);
    await edit({ do: "align", ids: ["a", "b"], to: "top" });
    expect((await boxes()).b?.[1]).toBe(-80);

    // in a group, moved with it, and out of it again: each stays where it was
    const was = await boxes();
    const [[group = ""] = []] = await edit({ do: "group", ids: ["a", "b"], name: "Both" });
    expect(await boxes()).toMatchObject(was);
    await edit({ do: "transform", ids: [group], turn: 90 }, { do: "ungroup", ids: [group] });
    expect((await boxes()).a?.slice(2)).toEqual([100, 100]);
    expect(Object.keys(await boxes()).sort()).toEqual(["a", "b"]);

    await edit({ do: "order", ids: ["b"], to: "back" });
    expect(Object.keys(await boxes())).toEqual(["b", "a"]);
    const [[copy = ""] = []] = await edit({ do: "duplicate", ids: ["a"] });
    await edit({ do: "set", ids: [copy], name: "Copy", locked: true });
    await expect(edit({ do: "remove", ids: [copy] })).rejects.toThrow(/locked/);
    await edit({ do: "set", ids: [copy], locked: false }, { do: "into", id: copy, parent: null });
    expect(Object.keys(await boxes())).toEqual([copy, "b", "a"]);
  },
  LONG,
);

test(
  "an arrow follows its objects, and ends where one was when it goes",
  async () => {
    const { run } = await application();
    const arrow: Step = {
      do: "create",
      id: "arrow",
      kind: "arrow",
      props: { from: { node: "a" }, to: { node: "b" } },
    };
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 300, 0), arrow] });
    const wide = async () => {
      const { objects } = await run.readDrawing({ file: PLAN, ids: ["arrow"] });
      return Math.round(objects[0]?.box?.w ?? 0);
    };
    const first = await wide();
    await run.editDrawing({ file: PLAN, steps: [{ do: "transform", ids: ["b"], move: [100, 0] }] });
    expect(await wide()).toBe(first + 100);
    await run.editDrawing({ file: PLAN, steps: [{ do: "remove", ids: ["b"] }] });
    const { objects } = await run.readDrawing({ file: PLAN, ids: ["arrow"] });
    expect(objects[0]?.object.props).toMatchObject({
      from: { node: "a" },
      to: { x: expect.any(Number) },
    });
  },
  LONG,
);

test(
  "each takes back their own last change, and what others changed stays",
  async () => {
    const { app, run, as, read } = await application();
    await app.call("share", "bob", "editor");
    const bob = as("bob");
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0), box("b", 200, 0)] });
    const first = await read();
    await run.editDrawing({
      file: PLAN,
      steps: [{ do: "transform", ids: ["a", "b"], move: [10, 0] }],
    });
    await bob.editDrawing({
      file: PLAN,
      steps: [{ do: "style", ids: ["a"], style: { fill: "#0000ff" } }],
    });
    const a = async () =>
      (await run.readDrawing({ file: PLAN, ids: ["a"] })).objects[0]?.object as unknown as {
        m: number[];
        style: { fill: string };
      };
    expect(await run.undoDrawing({ file: PLAN })).toMatchObject({ changed: 2 });
    expect(await a()).toMatchObject({ m: [1, 0, 0, 1, 0, 0], style: { fill: "#0000ff" } });
    // again, after the object slept
    app.sleep();
    expect(await run.redoDrawing({ file: PLAN })).toMatchObject({ changed: 2, ids: ["a", "b"] });
    expect((await a()).m[4]).toBe(10);
    await bob.undoDrawing({ file: PLAN });
    await run.undoDrawing({ file: PLAN });
    expect(await read()).toBe(first);
    expect(await bob.undoDrawing({ file: PLAN })).toMatchObject({ changed: 0 });

    // what bob changed isn't taken away with the making of it; what nobody else touched is
    await bob.editDrawing({ file: PLAN, steps: [{ do: "set", ids: ["b"], name: "Bob's" }] });
    expect(await run.undoDrawing({ file: PLAN })).toMatchObject({ changed: 1, ids: [] });
    expect((await run.readDrawing({ file: PLAN })).objects.map(({ object }) => object.id)).toEqual([
      "b",
    ]);
  },
  LONG,
);

test(
  "a drawing goes with its file, what can be taken back too",
  async () => {
    const { run, move } = await application();
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    await run.editDrawing({ file: PLAN, steps: [{ do: "remove", ids: ["a"] }] });
    await move(PLAN, "resource://notes/other.drawing");
    const file = "resource://notes/other.drawing";
    expect(await run.undoDrawing({ file })).toMatchObject({ ids: ["a"] });
    // another one in the old place has nothing of it
    await run.newDrawing({ file: PLAN });
    expect(await run.undoDrawing({ file: PLAN })).toMatchObject({ changed: 0 });
  },
  LONG,
);

test(
  "a viewer reads and changes nothing; a stranger gets nothing; an agent's changes are its own",
  async () => {
    const { app, run, as } = await application();
    await app.call("share", "vera", "viewer");
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    expect((await as("vera").readDrawing({ file: PLAN })).total).toBe(1);
    const steps: Step[] = [{ do: "remove", ids: ["a"] }];
    await expect(as("vera").editDrawing({ file: PLAN, steps })).rejects.toThrow();
    await expect(as("vera").undoDrawing({ file: PLAN })).rejects.toThrow();
    await expect(as("mallory").readDrawing({ file: PLAN })).rejects.toThrow();
    const token = asAgent(await app.host.login("alice"), "assistant");
    const agent = (connections: string[], id: string, input: object) =>
      app.host.fetch(
        new Request("http://local/api/runtime/run", {
          method: "POST",
          headers: { authorization: `Bearer ${withConnections(token, connections)}` },
          body: JSON.stringify({ name: app.runtime, args: [id, input] }),
        }),
      );
    const named = (name: string) => ({ file: PLAN, steps: [{ do: "set", ids: ["a"], name }] });
    expect((await agent([], EditDrawing.id, named("Agent's"))).status).toBe(200);
    // it is the same agent when its conversation is given a connection
    expect((await agent([], EditDrawing.id, named("Again"))).status).toBe(200);
    const undone = await agent(["shop"], UndoDrawing.id, { file: PLAN });
    expect(await undone.json()).toMatchObject({ value: { changed: 1 } });
    // the person's own last change is the making of it, which the agent changed since
    expect(await run.undoDrawing({ file: PLAN })).toMatchObject({ changed: 0 });
  },
  LONG,
);

test(
  "a drawing is saved as a picture beside it, over no file, by whoever may write there",
  async () => {
    const { run, read, as, write } = await application();
    await run.newDrawing({ file: PLAN, steps: [box("a", 0, 0)] });
    const saved = "resource://notes/plan.svg";
    expect(await run.saveSvg({ file: PLAN })).toEqual({ file: saved });
    expect(await read(saved)).toMatch(/^<svg [^>]*viewBox="-0.5 -0.5 101 61"/);
    expect(await run.saveSvg({ file: PLAN })).toEqual({ file: "resource://notes/plan-2.svg" });
    await write("mine", "resource://notes/mine.svg");
    await expect(
      run.saveSvg({ file: PLAN, to: "resource://notes/mine.svg" }),
    ).rejects.toMatchObject({ code: "exists" });
    await expect(run.saveSvg({ file: PLAN, to: "resource://notes/a.png" })).rejects.toMatchObject({
      code: "not-svg",
    });
    await expect(as("mallory").saveSvg({ file: PLAN })).rejects.toThrow();
  },
  LONG,
);

test(
  "an arrow between any two boxes leaves the drawing as it can be read",
  async () => {
    const { run } = await application();
    const at = (id: string, x: number, y: number, w: number, h: number): Step => ({
      ...{ do: "create", id, kind: "rectangle", x, y, props: { w, h } },
    });
    // for these two perfect-arrows throws once the second one is moved
    const props = { from: { node: "a" }, to: { node: "b" } };
    await run.newDrawing({
      file: PLAN,
      steps: [
        at("a", 197, 859, 454, 6),
        at("b", 681, 1200, 144, 353),
        { do: "create", id: "arrow", kind: "arrow", props },
      ],
    });
    const move = (by: number): Step => ({ do: "transform", ids: ["b"], move: [0, by] });
    await run.editDrawing({ file: PLAN, steps: [move(-552)] });
    const { objects } = await run.readDrawing({ file: PLAN });
    expect(objects.find(({ object }) => object.id === "arrow")?.box?.w).toBeGreaterThan(100);
    expect((await run.undoDrawing({ file: PLAN })).changed).toBe(1);
  },
  LONG,
);
