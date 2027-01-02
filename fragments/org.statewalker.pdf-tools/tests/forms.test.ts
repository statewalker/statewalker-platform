// Forms filled in and signatures placed, by the commands and the Worker they load.

import { degrees, PDFDocument, PDFHexString, PDFString } from "@cantoo/pdf-lib";
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView } from "@statewalker/system.workbench/api";
import { encode } from "fast-png";
import { expect, test } from "vitest";
import { placing } from "../src/forms.js";
import { AT, application } from "./application.js";
import { drawingOf, name, pdf, textsOf } from "./pdfs.js";

/** An order with a field of each kind, one that can't be changed, and a signature field. */
const order = (signed = false) =>
  pdf("Order", 2, (d, [one, two]) => {
    const form = d.getForm();
    const at = (y: number) => ({ x: 100, y, width: 120, height: 20 });
    const who = form.createTextField("who");
    who.addToPage(one as never, at(360));
    who.acroField.dict.set(name("TU"), PDFHexString.fromText("Your name"));
    who.enableRequired();
    const code = form.createTextField("code");
    code.setMaxLength(4);
    code.addToPage(one as never, at(330));
    const notes = form.createTextField("notes");
    notes.enableMultiline();
    notes.setText("as before");
    notes.addToPage(one as never, { ...at(270), height: 50 });
    const gift = form.createCheckBox("gift");
    gift.addToPage(one as never, { ...at(240), width: 20 });
    const way = form.createRadioGroup("way");
    way.addOptionToPage("post", one as never, { ...at(100), width: 20 });
    way.addOptionToPage("fetch", one as never, { ...at(70), width: 20 });
    const size = form.createDropdown("size");
    size.setOptions(["small", "large"]);
    size.addToPage(two as never, at(330));
    const extras = form.createOptionList("extras");
    extras.setOptions(["ash pan", "pipe", "glove"]);
    extras.enableMultiselect();
    extras.addToPage(two as never, { ...at(260), height: 60 });
    const number = form.createTextField("number");
    number.setText("N 17");
    number.enableReadOnly();
    number.addToPage(two as never, at(30));
    if (!signed) return;
    const { context } = d;
    const value = context.obj({
      Type: "Sig",
      Filter: "Adobe.PPKLite",
      Contents: PDFString.of("x"),
    });
    const field = context.register(
      context.obj({
        FT: "Sig",
        T: PDFString.of("seal"),
        V: context.register(value),
        Rect: [0, 0, 0, 0],
      }),
    );
    form.acroForm.addField(field);
    form.acroForm.dict.set(name("SigFlags"), context.obj(3));
  });

const desk = async (signed = false) => {
  const its = await application();
  await its.write("order.pdf", await order(signed));
  return { ...its, file: `${AT}/order.pdf` };
};
const PICTURE = encode({
  width: 40,
  height: 10,
  channels: 4,
  data: new Uint8Array(1600).map((_, i) => (i % 4 === 3 ? 255 : 30)),
});

test("the fields of a form, and a copy filled in that can be filled again", async () => {
  const { run, read, file } = await desk();
  const { fields, signed } = await run.readForm({ file });
  expect(signed).toBeUndefined();
  expect(fields).toEqual([
    { name: "who", label: "Your name", type: "text", value: "", required: true, page: 1 },
    { name: "code", type: "text", value: "", most: 4, page: 1 },
    { name: "notes", type: "text", value: "as before", lines: true, page: 1 },
    { name: "gift", type: "check", value: false, page: 1 },
    { name: "way", type: "choice", value: "", options: ["post", "fetch"], page: 1 },
    { name: "size", type: "choice", value: "", options: ["small", "large"], page: 2 },
    { name: "extras", type: "choices", value: [], options: ["ash pan", "pipe", "glove"], page: 2 },
    { name: "number", type: "text", value: "N 17", fixed: true, page: 2 },
  ]);
  const answers = {
    who: "Ольга Łuk",
    code: "12",
    gift: true,
    way: "fetch",
    size: "large",
    extras: ["pipe", "glove"],
  };
  const made = await run.fillForm({ file, answers });
  expect(made).toEqual({ uri: `${AT}/order, filled in.pdf`, pages: 2 });
  const again = await run.readForm({ file: made.uri as string });
  expect(Object.fromEntries(again.fields.map((f) => [f.name, f.value]))).toEqual({
    ...answers,
    notes: "as before",
    number: "N 17",
  });
  // each reader is given the letters, and is not asked to draw them with what it has
  const document = await PDFDocument.load(await read(made.uri as string));
  const form = document.getForm();
  expect(form.acroForm.dict.get(name("NeedAppearances"))).toBeUndefined();
  // and the source is as before
  expect((await run.readForm({ file })).fields).toEqual(fields);
}, 60_000);

test("options that have a value and words: the words are shown, and the value is held", async () => {
  const { run, write, read } = await desk();
  const countries = await pdf("Countries", 1, (d, [page]) => {
    const form = d.getForm();
    const at = (y: number) => ({ x: 100, y, width: 120, height: 40 });
    const pairs = [
      ["DE", "Germany"],
      ["FR", "France"],
      ["IT", "Italy"],
    ].map((its) => its.map((text) => PDFHexString.fromText(text)));
    for (const [i, field] of [form.createDropdown("to"), form.createOptionList("via")].entries()) {
      field.addToPage(page as never, at(300 - i * 60));
      field.acroField.dict.set(name("Opt"), d.context.obj(pairs));
      field.acroField.dict.set(name("V"), PDFHexString.fromText("DE"));
    }
    form.getOptionList("via").enableMultiselect();
    form.acroForm.dict.set(name("NeedAppearances"), d.context.obj(true));
  });
  await write("countries.pdf", countries);
  const file = `${AT}/countries.pdf`;
  const values = async (file: string) =>
    (await run.readForm({ file })).fields.map(({ value }) => value);
  expect(await values(file)).toEqual(["Germany", ["Germany"]]);
  const answers = { to: "France", via: ["Italy", "Germany"] };
  const made = (await run.fillForm({ file, answers })).uri as string;
  expect(await values(made)).toEqual(["France", ["Italy", "Germany"]]);
  const form = (await PDFDocument.load(await read(made))).getForm();
  expect(form.getDropdown("to").acroField.getValues()[0]?.decodeText()).toBe("FR");
  const via = form.getOptionList("via").acroField;
  expect(via.getValues().map((v) => v.decodeText())).toEqual(["IT", "DE"]);
  expect(String(via.dict.get(name("I")))).toBe("[ 0 2 ]");
  // what is drawn are the words, also of the field that nobody answered
  const { uri } = await run.fillForm({ file, answers: { via: ["Italy"] }, fixed: true });
  expect((await textsOf(await read(uri as string)))[0]).toContain("Germany");
}, 60_000);

test("answers made a part of the pages are text there, and no field is left", async () => {
  const { run, read, file } = await desk();
  const answers = { who: "Ольга", notes: "two\nlines", size: "large", gift: true };
  const made = await run.fillForm({ file, answers, fixed: true, name: "sent" });
  expect(made.uri).toBe(`${AT}/sent.pdf`);
  const bytes = await read(made.uri as string);
  const [one = "", two = ""] = await textsOf(bytes);
  for (const text of ["Order 1", "Ольга", "two", "lines"]) expect(one).toContain(text);
  for (const text of ["Order 2", "large", "N 17"]) expect(two).toContain(text);
  const document = await PDFDocument.load(bytes);
  expect(document.catalog.get(name("AcroForm"))).toBeUndefined();
  for (const page of document.getPages()) expect(page.node.Annots()?.size() ?? 0).toBe(0);
  await expect(run.fillForm({ file: made.uri, answers: {} })).rejects.toThrow(
    "sent.pdf has no fields to fill in",
  );
}, 60_000);

test("an answer too long for its field is written smaller, and not cut off", async () => {
  const { run, read, file, write } = await desk();
  const sized = await PDFDocument.load(await read(file));
  for (const name of ["who", "notes"]) sized.getForm().getTextField(name).setFontSize(14);
  await write("sized.pdf", await sized.save());
  const sizeOf = async (who: string, notes: string) => {
    const made = await run.fillForm({ file: `${AT}/sized.pdf`, answers: { who, notes } });
    const form = (await PDFDocument.load(await read(made.uri as string))).getForm();
    return ["who", "notes"].map(
      (name) =>
        form
          .getTextField(name)
          .acroField.getDefaultAppearance()
          ?.match(/([\d.]+) Tf/)?.[1],
    );
  };
  expect(await sizeOf("Ann", "short")).toEqual(["14", "14"]);
  const [who, notes] = await sizeOf("Ann Margaret Hill of Fjordvik", "long ".repeat(40));
  expect([Number(who) < 10, Number(who) > 7, Number(notes) < 9]).toEqual([true, true, true]);
}, 60_000);

test("what a field does not take is refused, and nothing is made", async () => {
  const { run, file, names } = await desk();
  const before = await names();
  for (const [answers, why] of [
    [{ nobody: "x" }, 'The form has no field "nobody"'],
    [{ number: "N 18" }, 'The field "number" can\'t be changed'],
    [{ code: "12345" }, 'The field "code" does not take this. It takes: ≤ 4'],
    [{ size: "huge" }, "It takes: small, large"],
    [{ way: ["post", "fetch"] }, "It takes: post, fetch"],
    [{ gift: "yes" }, "It takes: true, false"],
    [{ who: "王" }, 'The field "Your name" has signs that can\'t be written here: 王'],
  ] as const)
    await expect(run.fillForm({ file, answers: answers as never }), why).rejects.toThrow(why);
  await expect(run.readForm({ file: `${AT}/a.pdf` })).rejects.toThrow("a.pdf has no fields");
  expect(await names()).toEqual(before);
}, 60_000);

test("a digital signature does not stay in a changed copy, and this is said", async () => {
  const { run, read, file } = await desk(true);
  expect((await run.readForm({ file })).signed).toBe(true);
  const made = await run.fillForm({ file, answers: { who: "Ann" } });
  expect(made.signed).toBe(true);
  expect((await run.readForm({ file: made.uri as string })).signed).toBeUndefined();
  const { catalog } = await PDFDocument.load(await read(made.uri as string));
  expect(String(catalog.lookup(name("AcroForm")))).not.toContain("SigFlags");
  const strokes = [{ page: 1, points: [10, 10, 60, 30] }];
  expect((await run.signPdf({ file, strokes })).signed).toBe(true);
}, 60_000);

test("a person is asked for each field, and only what was changed is written", async () => {
  const { app, run, read, file } = await desk(true);
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = (values: object) =>
    tab.act(view, "answer", { id: dialog().id, choice: "ok", values });
  const made = run.fillForm({ file, choose: true });
  await tab.until(() => dialog()?.title === "Fill a PDF Form");
  expect(dialog().message).toContain("has a digital signature");
  const { inputs } = dialog();
  expect(inputs.map((i: { label: string }) => i.label)).toEqual([
    "Your name *",
    "code",
    "notes",
    "gift",
    "way",
    "size (2)",
    "extras (2)",
    "Nobody can change the answers",
    "Name of the new file",
  ]);
  expect(inputs[4].options.map((o: { label: string }) => o.label)).toEqual([
    "(nothing)",
    "post",
    "fetch",
  ]);
  const given = Object.fromEntries(
    inputs.map((i: { name: string; value: unknown }) => [i.name, i.value]),
  );
  await answer({ ...given, field0: "Ann", field1: "12345" });
  await tab.until(() => dialog()?.problem);
  expect(dialog().problem).toContain('The field "code" does not take this');
  await answer({ ...given, field0: "Ann", field1: "1", field3: true, field6: "pipe\nglove" });
  const { uri } = await made;
  const { fields } = await run.readForm({ file: uri as string });
  expect(fields.slice(0, 7).map((f) => f.value)).toEqual([
    "Ann",
    "1",
    "as before",
    true,
    "",
    "",
    ["pipe", "glove"],
  ]);
  expect((await PDFDocument.load(await read(uri as string))).getPageCount()).toBe(2);

  // what is needed and left empty is said, and a sign that can't be written is named, as on the form
  const again = run.fillForm({ file, choose: true });
  await tab.until(() => dialog()?.title === "Fill a PDF Form");
  await answer({ ...given, field0: "Ann → Bob" });
  await tab.until(() => dialog()?.problem);
  expect(dialog().problem).toContain('The field "Your name" has signs');
  expect(dialog().problem).toContain("here: →.");
  await answer({ ...given, field0: "" });
  await again;
  const told = () => JSON.stringify(tab.model(view));
  await tab.until(() => told()?.includes("Needed, and still empty: Your name"));
}, 60_000);

test("a picture of a signature goes where it was asked for, on pages turned and cut too", async () => {
  const { run, read, write } = await application();
  await write("signature.png", PICTURE);
  await write(
    "turned.pdf",
    await pdf("T", 2, (_, [one]) => {
      one?.setRotation(degrees(90));
      one?.setCropBox(50, 20, 200, 300);
    }),
  );
  const picture = `${AT}/signature.png`;
  const file = `${AT}/turned.pdf`;
  /** What the last drawing on a page does to a square of one by one: its left, bottom, right, top. */
  const placeOf = async (uri: string, at: number) => {
    const document = await PDFDocument.load(await read(uri));
    const text = await drawingOf(document, at);
    const all = [...text.matchAll(/([-\d. ]+) cm/g)].map((m) =>
      (m[1] as string).trim().split(/\s+/).map(Number),
    );
    // the last ones are those of the picture: first the page's, then its place, then its own turn
    const through = ([x, y]: [number, number]) =>
      all
        .slice(-3)
        .reduceRight<[number, number]>(
          ([x, y], [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0]) => [
            a * x + c * y + e,
            b * x + d * y + f,
          ],
          [x, y],
        );
    const [[x1, y1], [x2, y2]] = [through([0, 0]), through([1, 1])];
    return [Math.min(x1, x2), Math.min(y1, y2), Math.max(x1, x2), Math.max(y1, y2)].map(Math.round);
  };
  // shown, the first page is 300 wide and 200 high: its left edge is the lower one of its own
  const first = await run.signPdf({
    file,
    picture,
    areas: [{ page: 1, left: 10, top: 30, width: 80, height: 20 }],
  });
  expect(first).toEqual({ uri: `${AT}/turned, signed.pdf`, pages: 2 });
  expect(await placeOf(first.uri as string, 0)).toEqual([80, 30, 100, 110]);
  // without an area it is below on the right of the last page
  const last = await run.signPdf({ file, picture, width: 25.4 });
  expect(await placeOf(last.uri as string, 1)).toEqual([214, 15, 286, 33]);
  expect((await textsOf(await read(last.uri as string)))[1]).toBe("T 2");

  await expect(run.signPdf({ file, picture, page: 3 })).rejects.toThrow("There is no page 3");
  await expect(run.signPdf({ file, picture: file })).rejects.toThrow(
    "turned.pdf is damaged, or is no",
  );
  await expect(run.signPdf({ file })).rejects.toThrow("No PNG or JPEG picture");
}, 60_000);

test("lines drawn by hand are on their pages", async () => {
  const { run, read } = await application();
  const strokes = [
    { page: 2, points: [10, 20, 30, 40, 50, 20] },
    { page: 2, points: [100, 100, 100.1, 100] },
  ];
  const made = await run.signPdf({ file: `${AT}/a.pdf`, strokes });
  const document = await PDFDocument.load(await read(made.uri as string));
  const [one, two] = [await drawingOf(document, 0), await drawingOf(document, 1)];
  expect(one).not.toContain(" RG");
  expect(two?.match(/ m\n/g)).toHaveLength(2);
}, 60_000);

test("the picture is chosen among those beside the PDF", async () => {
  const { app, run, write } = await application();
  const tab = new Subscriber("tab", await app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const file = `${AT}/a.pdf`;
  await expect(run.signPdf({ file, choose: true })).rejects.toThrow("No PNG or JPEG picture");
  await write("house.jpg", PICTURE);
  await write("my signature.png", PICTURE);
  // one that the person may not see is not named
  await write("secret.png", PICTURE);
  await app.call("setRules", [{ path: `${AT}/secret.png`, mode: "hidden", user: "alice" }]);
  const made = run.signPdf({ file, choose: true });
  await tab.until(() => dialog()?.title === "Place a Signature");
  expect(dialog().message).toContain("It is a picture, not a digital signature.");
  const [picture, page] = dialog().inputs;
  expect(dialog().message).toContain("choose “Sign by hand”");
  expect(picture.options.map((o: { label: string }) => o.label)).toEqual([
    "(choose one)",
    "house.jpg",
    "my signature.png",
  ]);
  expect([picture.value, page.value]).toEqual([`${AT}/my signature.png`, "2"]);
  const values = { picture: picture.value, page: "9", corner: "top", width: "30", name: "" };
  const answer = (values: object) =>
    tab.act(view, "answer", { id: dialog().id, choice: "ok", values });
  await answer({ ...values, picture: "" });
  await tab.until(() => dialog()?.problem);
  expect(dialog().problem).toBe("Choose the picture of your signature");
  await answer(values);
  await tab.until(() => dialog()?.problem?.startsWith("There"));
  expect(dialog().problem).toBe("There is no page 9: the file has 2");
  await answer({ ...values, page: "1" });
  expect((await made).uri).toBe(`${AT}/a, signed.pdf`);
}, 60_000);

test("a field's look is brought to its place, whatever its own box and turn", () => {
  expect(placing([0, 0, 10, 20], [1, 0, 0, 1, 0, 0], [5, 5, 25, 45])).toEqual([2, 0, 0, 2, 5, 5]);
  // turned to the left, it is as wide as it was high
  expect(placing([0, 0, 10, 20], [0, 1, -1, 0, 0, 0], [0, 0, 20, 10])).toEqual([1, 0, 0, 1, 20, 0]);
  expect(placing([0, 0, 0, 20], [1, 0, 0, 1, 0, 0], [0, 0, 20, 10])).toBeUndefined();
});
