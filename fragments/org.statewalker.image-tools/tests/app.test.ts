// The commands on the fragment's test application, with the Worker its server part loads: what is
// made and where, what is asked of the person, who may do it, and what is refused.

import { Subscriber } from "@statewalker/core.host/testing";
import { FileActionsFor, OpenResource } from "@statewalker/system.files/api";
import { dialogsView } from "@statewalker/system.workbench/api";
import { expect, test } from "vitest";
import * as api from "../src/api.js";
import { AT, application, IN_WORKERD } from "./application.js";
import { fields, holds, pixelsOf, png, seen, withCamera } from "./pictures.js";

// biome-ignore lint/suspicious/noExplicitAny: a view's data is any JSON
type Json = any;
const look = async (bytes: Uint8Array) => {
  // workerd compiles no WebAssembly for a test
  if (IN_WORKERD) return undefined;
  const its = await pixelsOf(bytes);
  return [its.width, its.height, seen(its)];
};

test("one picture gets a new file beside it, and stays as it is", async () => {
  const { run, read, names, running } = await application();
  const files = [`${AT}/a.png`];
  const before = await read(`${AT}/a.png`);
  const { files: [made] = [], folder } = await run.convertPictures({
    files,
    format: "jpeg",
    width: 200,
  });
  expect(folder).toBeUndefined();
  expect(made).toMatchObject({
    uri: `${AT}/a.jpg`,
    width: 200,
    height: 100,
    before: before.length,
  });
  const bytes = await read(`${AT}/a.jpg`);
  expect(made?.after).toBe(bytes.length);
  expect(await look(bytes)).toEqual(IN_WORKERD ? undefined : [200, 100, "RGBY"]);
  await run.convertPictures({ files, width: 100 });
  const turned = await run.editPicture({ file: files[0], turn: 90, shape: "1:1" });
  expect(turned).toEqual({ uri: `${AT}/a, edited.png`, width: 200, height: 200 });
  expect(await look(await read(`${AT}/a, edited.png`))).toEqual(
    IN_WORKERD ? undefined : [200, 200, "BRYG"],
  );
  const areas = [{ left: 0, top: 0, width: 50, height: 50 }];
  const hidden = await run.hideInPicture({ file: files[0], areas, name: "Shown / to all.png" });
  expect(hidden.uri).toBe(`${AT}/Shown to all.png`);
  await run.watermarkPictures({ files, picture: `${AT}/a.jpg`, place: "all" });
  expect(await read(`${AT}/a.png`)).toEqual(before);
  expect(await names()).toEqual([
    "Shown to all.png",
    "a, edited.png",
    "a, smaller.png",
    "a, with a watermark.png",
    "a.jpg",
    "a.png",
  ]);
  await expect.poll(() => running.size).toBe(0);
}, 60_000);

test("several go to a new folder; those that can't be worked on are left out and named", async () => {
  const { run, write, read, names } = await application();
  const { files: [jpeg] = [] } = await run.convertPictures({
    files: [`${AT}/a.png`],
    format: "jpeg",
    quality: 30,
  });
  const photo = withCamera(await read(jpeg?.uri as string), 1);
  await write("photo.JPEG", photo);
  await write("bad.png", Buffer.from("no picture"));
  const files = ["a.png", "bad.png", "photo.JPEG"].map((name) => `${AT}/${name}`);
  const made = await run.convertPictures({ files, quality: 95 });
  const folder = `${AT}/Pictures, converted`;
  expect(made.folder).toBe(folder);
  expect(made.left).toContainEqual({ uri: `${AT}/bad.png`, why: "bad-picture" });
  // the photo is as small as it gets: it is there, without what the camera wrote
  expect(await names(folder)).toContain("photo.JPEG");
  expect(holds(await read(`${folder}/photo.JPEG`), "GPS")).toBe(false);
  const clean = await run.cleanPictures({ files: [files[0] as string, files[2] as string] });
  expect(clean.left).toBeUndefined();
  expect(await names(clean.folder)).toEqual(["a.png", "photo.JPEG"]);
  // the original keeps it
  expect(holds(await read(`${AT}/photo.JPEG`), "GPS")).toBe(true);
  // nothing of any: no folder is left
  const before = await names();
  await write("bad2.png", Buffer.from("no picture"));
  await expect(run.cleanPictures({ files: [`${AT}/bad.png`, `${AT}/bad2.png`] })).rejects.toThrow(
    "bad.png is damaged, or is no PNG, JPEG or WebP picture",
  );
  expect(await names()).toEqual([...before, "bad2.png"].sort());
}, 60_000);

test("what can't be done is refused in words", async () => {
  const { run, write, names } = await application();
  const file = `${AT}/a.png`;
  const before = await names();
  const areas = [{ left: 500, top: 0, width: 10, height: 10 }];
  await expect(run.hideInPicture({ file, areas })).rejects.toThrow(
    "The area is not in a.png, which is 400 × 200 pixels large",
  );
  await expect(run.editPicture({ file })).rejects.toThrow("Say what to cut, or how to turn it");
  await expect(run.watermarkPictures({ files: [file] })).rejects.toThrow("Write a text");
  await expect(run.watermarkPictures({ files: [file], text: "日本" })).rejects.toThrow(
    "no letters",
  );
  await expect(run.convertPictures({})).rejects.toThrow("Select PNG, JPEG or WebP pictures first");
  await expect(run.cleanPictures({ files: [`${AT}/none.png`] })).rejects.toThrow("No file");
  expect(await names()).toEqual(before);
  await write("logo.png", Buffer.from("no picture"));
  // the mark is what is wrong, so none is left out
  await write("b.png", await png(fields(20, 20)));
  await expect(
    run.watermarkPictures({ files: [file, `${AT}/b.png`], picture: `${AT}/logo.png` }),
  ).rejects.toThrow("logo.png is damaged");
  expect(await names()).toEqual(["a.png", "b.png", "logo.png"]);
}, 60_000);

test("only who may write there makes a copy, and is offered it", async () => {
  const { app } = await application();
  const files = [`${AT}/a.png`];
  await expect(app.runAs("mallory", api.CleanPictures, { files })).rejects.toThrow();
  const offered = async (who: string, uris: string[]) =>
    ((await app.runAs(who, FileActionsFor, { uris })) as { actions: { command: string }[] }).actions
      .map(({ command }) => command)
      .filter((id) => id.startsWith(api.ID));
  expect(await offered("alice", files)).toEqual([
    api.ConvertPictures.id,
    api.EditPicture.id,
    api.WatermarkPictures.id,
    api.CleanPictures.id,
  ]);
  expect(await offered("alice", [...files, `${AT}/b.webp`])).not.toContain(api.EditPicture.id);
  expect(await offered("alice", [`${AT}/a.txt`])).toEqual([]);
}, 60_000);

test("from the menu the person chooses, and is asked again when it can't be", async () => {
  const { app, run, names, write } = await application({ locale: "de" });
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = (values: Record<string, string>, choice = "ok") =>
    tab.act(view, "answer", { id: dialog().id, choice, values });
  const file = `${AT}/a.png`;
  const made = run.convertPictures({ files: [file], choose: true });
  await tab.until(() => dialog()?.title === "Bilder umwandeln oder verkleinern");
  const values = { format: "webp", quality: "80", width: "breit", height: "" };
  await answer(values);
  await tab.until(() => dialog()?.problem === "breit ist keine Anzahl von Pixeln");
  await answer({ ...values, width: "40" });
  expect(await made).toMatchObject({ files: [{ uri: `${AT}/a.webp`, width: 40, height: 20 }] });

  // one that the person may not see is not named
  await write("secret.webp", await png(fields(8, 8)));
  await app.call("setRules", [{ path: `${AT}/secret.webp`, mode: "hidden", user: "alice" }]);
  const marked = run.watermarkPictures({ files: [file], choose: true });
  await tab.until(() => dialog()?.title === "Wasserzeichen hinzufügen");
  // the pictures beside it, and not itself
  expect(dialog().inputs[1].options.map((o: Json) => o.label)).toEqual([
    "Keines, der Text",
    "a.webp",
  ]);
  const place = { place: "all", size: "30", strength: "60" };
  await answer({ text: "", picture: "none", ...place });
  await tab.until(() => dialog()?.problem);
  await answer({ text: "", picture: `${AT}/a.webp`, ...place });
  expect((await marked).files).toHaveLength(1);

  const areas = [{ left: 0, top: 0, width: 9, height: 9 }];
  const hidden = run.hideInPicture({ file, areas, choose: true });
  await tab.until(() => dialog()?.title === "Teile eines Bildes verdecken");
  await answer({ cover: "squares", name: "" });
  expect((await hidden).width).toBe(400);

  const edited = run.editPicture({ file, choose: true });
  await tab.until(() => dialog()?.title === "Bild zuschneiden und drehen");
  await answer({ shape: "1:1", turn: "90", mirror: "true", name: "x" });
  expect(await edited).toEqual({ uri: `${AT}/x.png`, width: 200, height: 200 });

  const before = await names();
  const given = run.editPicture({ file, choose: true });
  await tab.until(() => dialog()?.title === "Bild zuschneiden und drehen");
  await answer({}, "cancel");
  expect(await given).toEqual({ cancelled: true });
  expect(await names()).toEqual(before);
}, 60_000);

test("the image viewer has buttons for the boxes drawn on a picture", async () => {
  const { app } = await application();
  const tab = new Subscriber("tab", await app.connect());
  const { surfaceId } = (await app.run(OpenResource, { uri: `${AT}/a.png` })) as Json;
  await tab.until(() => tab.model(surfaceId)?.tools?.length);
  expect(tab.model(surfaceId).tools).toEqual([
    { label: "Hide…", command: api.HideInPicture.id },
    { label: "Cut to This…", command: api.EditPicture.id, one: true },
  ]);
}, 60_000);

test.skipIf(IN_WORKERD)(
  "a host without a Worker Loader says so",
  async () => {
    const { run } = await application({ loads: false });
    await expect(run.cleanPictures({ files: [`${AT}/a.png`] })).rejects.toThrow(
      "Pictures can't be worked on where this application runs",
    );
  },
  60_000,
);
