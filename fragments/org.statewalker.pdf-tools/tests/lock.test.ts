// What a protected PDF gives away; and the commands on a PDF's password, where the application ships
// PDFium (on Node): what the person is asked, what the new file lets others do, and that the password
// is kept and said nowhere.

import { PDFDocument, PDFHexString, PDFRawStream, PDFString } from "@cantoo/pdf-lib";
import { Subscriber } from "@statewalker/core.host/testing";
import { dialogsView } from "@statewalker/system.workbench/api";
import { getResolvedPDFJS } from "unpdf";
import { expect, test, vi } from "vitest";
import { LIMITS } from "../src/limits.js";
import { work } from "../src/work.js";
import { AT, application, IN_WORKERD } from "./application.js";
import { hex, name, pdf, seen, textsOf } from "./pdfs.js";

/** A part of it is looked for in what is stored, in whatever way that is written. */
const MARK = "qvx7391";
const PASSWORD = `Zwölf ключей ${MARK} `;
const OWNER = "the other one";

/** What PDF.js reads with a password: the text of its pages, and what it lets one do. */
async function readWith(bytes: Uint8Array, password?: string) {
  const { getDocument } = await getResolvedPDFJS();
  const task = getDocument({
    data: bytes.slice(),
    verbosity: 0,
    ...(password === undefined ? {} : { password }),
  });
  const document = await task.promise;
  const text = (await (await document.getPage(1)).getTextContent()).items;
  const may = await document.getPermissions();
  await task.destroy();
  return { text: text.map((i) => ("str" in i ? i.str : "")).join(""), may };
}

async function desk() {
  const { mkdtempSync, readdirSync, readFileSync, statSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { shipPdfium } = await import("../scripts/ship-pdfium.js");
  const folder = mkdtempSync(`${tmpdir()}/pdf-tools-`);
  await shipPdfium(folder);
  const data = `${folder}/data`;
  const its = await application({ shipped: `${folder}/shipped`, data });
  const tab = new Subscriber("tab", await its.app.connect());
  const view = dialogsView("alice");
  const dialog = () => tab.model(view)?.dialog;
  const answer = async (values: Record<string, string | boolean>, choice = "ok") =>
    tab.act(view, "answer", { id: dialog().id, choice, values });
  /** The files of the host's storage that hold a text. */
  const holding = (text: string) =>
    (readdirSync(data, { recursive: true }) as string[])
      .filter((file) => statSync(`${data}/${file}`).isFile())
      .filter((file) => {
        const its = readFileSync(`${data}/${file}`);
        return its.includes(text) || its.includes(Buffer.from(text, "utf16le"));
      });
  return { ...its, tab, dialog, answer, holding };
}

test.skipIf(IN_WORKERD)(
  "protected with a password, which is kept and said nowhere",
  async () => {
    const { app, run, read, names, tab, dialog, answer, holding } = await desk();
    const said = (["log", "info", "warn", "error", "debug"] as const).map((way) =>
      vi.spyOn(console, way),
    );
    const before = await read(`${AT}/a.pdf`);
    const made = run.protectPdf({ file: `${AT}/a.pdf` });
    await tab.until(() => dialog()?.title === "Protect a PDF");
    const all = {
      password: PASSWORD,
      again: PASSWORD,
      print: true,
      copy: true,
      owner: "",
      name: "",
    };
    const refusedFor = async (values: Partial<typeof all>, problem: RegExp) => {
      await answer({ ...all, ...values });
      await tab.until(() => problem.test(dialog()?.problem ?? ""));
      // what was typed is not sent back to the page
      expect(JSON.stringify(dialog())).not.toContain(MARK);
    };
    await refusedFor({ password: "", again: "" }, /Type a password/);
    await refusedFor({ again: PASSWORD.trim() }, /not the same/);
    await refusedFor({ print: false }, /needs a second password/);
    expect(dialog().inputs.find((i: { name: string }) => i.name === "print").value).toBe(false);
    await refusedFor({ copy: false, owner: PASSWORD }, /needs a second password/);
    await refusedFor({ password: "ж".repeat(64), again: "ж".repeat(64) }, /too long/);
    await answer(all);
    expect(await made).toEqual({ uri: `${AT}/a, protected.pdf`, pages: 2 });

    const bytes = await read(`${AT}/a, protected.pdf`);
    expect((await readWith(bytes, PASSWORD)).text).toBe("A 1");
    await expect(readWith(bytes)).rejects.toThrow("No password given");
    await expect(readWith(bytes, PASSWORD.trim())).rejects.toThrow("Incorrect");
    expect(await read(`${AT}/a.pdf`)).toEqual(before);
    await expect(run.compressPdf({ file: `${AT}/a, protected.pdf` })).rejects.toThrow(
      "is protected",
    );

    // and back
    const open = run.unprotectPdf({ file: `${AT}/a, protected.pdf` });
    await tab.until(() => dialog()?.title === "Copy without Password");
    await answer({ password: "no", name: "" });
    await tab.until(() => /does not open/.test(dialog()?.problem ?? ""));
    await answer({ password: PASSWORD, name: "a again" });
    expect(await open).toEqual({ uri: `${AT}/a again.pdf`, pages: 2 });
    expect(await textsOf(await read(`${AT}/a again.pdf`))).toEqual(["A 1", "A 2"]);
    expect(await names()).toEqual(["a again.pdf", "a, protected.pdf", "a.pdf", "b.pdf"]);

    // the storage does hold what is written to it, but no password
    await app.sleep();
    expect(holding("a again.pdf")).not.toEqual([]);
    expect(holding(MARK)).toEqual([]);
    const words = JSON.stringify(said.flatMap((spy) => spy.mock.calls));
    expect(words).not.toContain(MARK);
    vi.restoreAllMocks();
  },
  60_000,
);

test.skipIf(IN_WORKERD)(
  "limits are for who set them to lift",
  async () => {
    const { run, read, write, tab, dialog, answer } = await desk();
    const form = await pdf("Form", 1, (d, [page]) => {
      const field = d.getForm().createTextField("who");
      field.setText("Ann");
      if (page) field.addToPage(page, { x: 0, y: 0, width: 90, height: 20 });
    });
    await write("form.pdf", form);
    const made = run.protectPdf({ file: `${AT}/form.pdf`, name: "limited" });
    await tab.until(() => dialog()?.title === "Protect a PDF");
    expect(dialog().inputs.at(-1).value).toBe("limited");
    await answer({
      password: "pw",
      again: "pw",
      print: false,
      copy: false,
      owner: OWNER,
      name: "limited",
    });
    const { uri } = await made;
    const bytes = await read(uri as string);
    const { PermissionFlag } = await getResolvedPDFJS();
    const { may } = await readWith(bytes, "pw");
    expect(may).not.toContain(PermissionFlag.PRINT);
    expect(may).not.toContain(PermissionFlag.COPY);
    expect(may).toContain(PermissionFlag.FILL_INTERACTIVE_FORMS);

    const open = run.unprotectPdf({ file: uri as string });
    await tab.until(() => dialog()?.title === "Copy without Password");
    await answer({ password: "pw", name: "" });
    await tab.until(() => /limits what may be done/.test(dialog()?.problem ?? ""));
    await answer({ password: OWNER, name: "" });
    const copy = await read((await open).uri as string);
    expect((await readWith(copy)).may).toBeNull();
    expect((await seen(copy)).pages[0]?.fields).toEqual(["who=Ann"]);

    const again = run.protectPdf({ file: uri as string });
    await tab.until(() => dialog()?.title === "Protect a PDF");
    await answer({ password: "x", again: "x", print: true, copy: true, owner: "", name: "" });
    await tab.until(() => /is protected with a password/.test(dialog()?.problem ?? ""));
    await answer({}, "cancel");
    expect(await again).toEqual({ cancelled: true });
    const none = run.unprotectPdf({ file: `${AT}/a.pdf` });
    await tab.until(() => dialog()?.title === "Copy without Password");
    await answer({ password: "x", name: "" });
    await tab.until(() => /a.pdf has no password/.test(dialog()?.problem ?? ""));
    await answer({}, "cancel");
    expect(await none).toEqual({ cancelled: true });
  },
  60_000,
);

/** What a PDF may say beside its pages: each in a place of its own. */
const SAID = ["TITLE", "XMP", "LANGUAGE", "NOTE", "SIGNER", "FILE"].map((word) => `SAID-${word}`);
const SIGNED = "SAID-CERTIFICATE";
const talking = (claim = "") =>
  pdf("SAID-TEXT", 1, (d, [page]) => {
    const { context } = d;
    d.setTitle(SAID[0] as string);
    const xml = `<x:xmpmeta xmlns:x="adobe:ns:meta/">${SAID[1]}${claim}</x:xmpmeta>`;
    const xmp = context.stream(xml, { Type: "Metadata", Subtype: "XML" });
    d.catalog.set(name("Metadata"), context.register(xmp));
    d.catalog.set(name("Lang"), PDFString.of(SAID[2] as string));
    const note = { Type: "Annot", Subtype: "Text", Rect: [0, 0, 9, 9] };
    page?.node.set(
      name("Annots"),
      context.obj([{ ...note, Contents: PDFString.of(SAID[3] as string) }]),
    );
    const signature = context.obj({
      Type: "Sig",
      Name: PDFString.of(SAID[4] as string),
      Contents: PDFHexString.of(hex(SIGNED)),
      ByteRange: [0, 1, 2, 3],
    });
    d.catalog.set(name("Perms"), context.obj({ DocMDP: context.register(signature) }));
    const file = context.stream("x", { Params: { CheckSum: PDFString.of(SAID[5] as string) } });
    d.catalog.set(name("AF"), context.obj([context.register(file)]));
  });
const locked = async (bytes: Uint8Array) => {
  let made: Uint8Array | undefined;
  await work(
    { do: "lock", password: "pw", owner: "", print: true, copy: true },
    1,
    async () => bytes,
    LIMITS,
    async ({ bytes }) => {
      made = bytes;
    },
  );
  return made as Uint8Array;
};
/** All of a PDF's objects, as pdf-lib reads them with the password. */
const insideWith = async (bytes: Uint8Array) =>
  (await PDFDocument.load(bytes, { password: "pw", updateMetadata: false })).context
    .enumerateIndirectObjects()
    .map(([, its]) => {
      const data = its instanceof PDFRawStream ? Buffer.from(its.contents).toString("latin1") : "";
      return `${its.toString()}${data}`;
    })
    .join();

test("all that a protected PDF says is encrypted, and is there for who has the password", async () => {
  // pdf-lib would write the objects of an old PDF/A in another way
  for (const claim of ["", '<pdfaid:part xmlns:pdfaid="x">1</pdfaid:part>']) {
    const bytes = await locked(await talking(claim));
    const raw = Buffer.from(bytes).toString("latin1");
    expect(raw).toContain("/Encrypt");
    expect(raw).not.toContain("SAID");
    expect(raw.toUpperCase()).not.toContain(hex("SAID"));
    const { getDocument } = await getResolvedPDFJS();
    const document = await getDocument({ data: bytes.slice(), password: "pw", verbosity: 0 })
      .promise;
    const { info } = await document.getMetadata();
    expect(info).toMatchObject({ Title: SAID[0], Language: SAID[2] });
    const [note] = await (await document.getPage(1)).getAnnotations();
    expect(note.contentsObj.str).toBe(SAID[3]);
    const all = await insideWith(bytes);
    for (const word of [SAID[1], SAID[4], SAID[5]] as string[])
      expect(all.includes(word) || all.toUpperCase().includes(hex(word)), word).toBe(true);
  }
});

test.skipIf(IN_WORKERD)("a signature is the same once the password is taken off", async () => {
  const { createRequire } = await import("node:module");
  const { readFile } = await import("node:fs/promises");
  const { unlock } = await import("../src/unlock.js");
  const wasm = createRequire(import.meta.url).resolve("@embedpdf/pdfium/pdfium.wasm");
  let plain: Uint8Array | undefined;
  const pdfium = await WebAssembly.compile(await readFile(wasm));
  await unlock(await locked(await talking()), "pw", LIMITS, pdfium, async ({ bytes }) => {
    plain = bytes;
  });
  expect((await insideWith(plain as Uint8Array)).toUpperCase()).toContain(hex(SIGNED));
});

test("the keys are no matter of the time, nor of the file", async () => {
  const bytes = await talking();
  const now = vi.spyOn(Date, "now").mockReturnValue(1_800_000_000_000);
  const keys = await Promise.all(
    [1, 2].map(async () => {
      const raw = Buffer.from(await locked(bytes)).toString("latin1");
      return ["U", "O", "UE", "OE"].map((key) => raw.match(new RegExp(`/${key} ?(<\\w+>)`))?.[1]);
    }),
  );
  now.mockRestore();
  const [one = [], two = []] = keys;
  one.forEach((key, i) => {
    expect(key).toBeDefined();
    expect(key).not.toBe(two[i]);
  });
});

test("with no page to ask, nothing is made", async () => {
  const { run, names } = await application();
  await expect(run.protectPdf({ file: `${AT}/a.pdf` })).rejects.toThrow("no page to ask");
  expect(await names()).toEqual(["a.pdf", "b.pdf"]);
});
