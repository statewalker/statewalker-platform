// Forms: what their fields are, and the answers written into them. The answers stay fields, or are
// made a part of their pages.

import * as fontkit from "@cantoo/fontkit";
import {
  PDFArray,
  PDFBool,
  PDFCheckBox,
  PDFDict,
  type PDFDocument,
  PDFDropdown,
  type PDFField,
  type PDFFont,
  PDFHexString,
  PDFName,
  PDFNumber,
  type PDFObject,
  PDFOptionList,
  PDFRadioGroup,
  PDFRef,
  PDFSignature,
  PDFStream,
  PDFTextField,
  StandardFonts,
} from "@cantoo/pdf-lib";
import { type Answer, type Field, Refused } from "./job.js";
import { type Source, textOf } from "./source.js";

const name = (text: string) => PDFName.of(text);

/** The widget flags that leave a field out of sight. */
const HIDDEN = 2 | 32;

/** The document's fields that a person can fill, in the order of its form. */
export function fieldsOf(source: Source): { field: PDFField; said: Field }[] {
  if (!source.dict(source.catalog.get(name("AcroForm")))) return [];
  const on = new Map<PDFDict, number>();
  for (const [at] of source.pages.entries())
    for (const note of source.annotations(at)) {
      const dict = source.dict(note);
      if (dict) on.set(dict, at + 1);
    }
  const form = reading(() => source.document.getForm().getFields());
  return form.flatMap((field) => {
    const its = reading(() => saidOf(source, field));
    if (!its) return [];
    const page = field.acroField
      .getWidgets()
      .map((w) => on.get(w.dict))
      .find((at) => at !== undefined);
    return [{ field, said: { ...its, ...(page ? { page } : {}) } }];
  });
}

/** What the library can't read is a damaged form. */
function reading<T>(read: () => T): T {
  try {
    return read();
  } catch {
    throw new Refused("damaged");
  }
}

function saidOf(source: Source, field: PDFField): Field | undefined {
  const label = textOf(source.context.lookup(field.acroField.dict.get(name("TU"))))?.trim();
  const all = {
    name: field.getName(),
    ...(label && label !== field.getName() ? { label } : {}),
    ...(field.isRequired() ? { required: true } : {}),
    ...(field.isReadOnly() ? { fixed: true } : {}),
  };
  if (field instanceof PDFTextField) {
    const most = field.getMaxLength();
    // a text with a look of its own can't be read as one
    const value = textOf(source.context.lookup(field.acroField.V())) ?? "";
    return {
      ...all,
      type: "text",
      value,
      ...(field.isMultiline() ? { lines: true } : {}),
      ...(most === undefined ? {} : { most }),
    };
  }
  if (field instanceof PDFCheckBox) return { ...all, type: "check", value: field.isChecked() };
  if (field instanceof PDFRadioGroup)
    return {
      ...all,
      type: "choice",
      value: field.getSelected() ?? "",
      options: field.getOptions(),
    };
  if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    const many = field.isMultiselect();
    const chosen = shownOf(field, field.getSelected());
    return {
      ...all,
      type: many ? "choices" : "choice",
      value: many ? chosen : (chosen[0] ?? ""),
      options: field.getOptions(),
      ...(field instanceof PDFDropdown && field.isEditable() ? { other: true } : {}),
    };
  }
  return undefined;
}

type Choice = PDFDropdown | PDFOptionList;
/** What a person reads for the values that a field of choices holds: an option may have both. */
const shownOf = (field: Choice, values: string[]) => {
  const options = field.acroField.getOptions();
  return values.map(
    (value) => options.find((o) => o.value.decodeText() === value)?.display?.decodeText() ?? value,
  );
};
/** Puts values into a field of choices, as they are. */
const hold = (field: Choice, values: string[]) => {
  const texts = values.map((value) => PDFHexString.fromText(value));
  const { dict } = field.acroField;
  if (!texts.length) dict.delete(name("V"));
  else
    dict.set(name("V"), texts.length === 1 ? (texts[0] as PDFHexString) : dict.context.obj(texts));
};

/** Writes the answers, by the names of their fields. */
export async function fill(
  source: Source,
  answers: Record<string, Answer>,
  fixed: boolean,
  font: Uint8Array,
): Promise<void> {
  const { document, context } = source;
  const fields = fieldsOf(source);
  if (!fields.length) throw new Refused("no-fields");
  const byName = new Map(fields.map((its) => [its.said.name, its]));
  const given = Object.entries(answers).map(([key, answer]) => {
    const its = byName.get(key);
    if (!its) throw new Refused("no-field", { field: key });
    if (its.said.fixed) throw new Refused("read-only-field", { field: key });
    return { ...its, answer };
  });
  const form = document.getForm();
  // another description of the same form, which would still say the old answers
  form.deleteXFA();
  const fonts = new Fonts(document, font, fixed);
  for (const { field, said, answer } of given) {
    // as the person sees it on the form
    const called = said.label ?? said.name;
    const bad = () => new Refused("bad-answer", { field: called, ...expected(said) });
    set(field, said, answer, bad);
    const written = [answer].flat().filter((each) => typeof each === "string");
    const its = await fonts.for(written.join(""));
    if (!its) {
      const letters = fonts.lacks(written.join("")).slice(0, 10).join(" ");
      throw new Refused("no-letters", { field: called, letters });
    }
    // the library says so when a text does not fit its font
    look(field, its);
  }
  const needed = form.acroForm.dict.get(name("NeedAppearances"));
  // readers were asked to draw the fields, which they do with the fonts they have: now it is done
  if (fixed || context.lookup(needed) === PDFBool.True) {
    for (const { field, said } of fields)
      if (field.needsAppearancesUpdate()) {
        const its = await fonts.for([said.value].flat().join(""));
        if (its) look(field, its);
      }
    form.acroForm.dict.delete(name("NeedAppearances"));
  }
  if (!fixed) return;
  for (const [at] of source.pages.entries()) settle(source, at);
  source.catalog.delete(name("AcroForm"));
}

/** What a field takes, for a person who gave something else. */
const expected = ({ type, options = [], most }: Field) => ({
  takes:
    type === "check"
      ? "true, false"
      : options.length
        ? options.slice(0, 20).join(", ")
        : `≤ ${most ?? ""}`,
});

function set(field: PDFField, said: Field, answer: Answer, bad: () => Refused) {
  if (field instanceof PDFCheckBox) {
    if (typeof answer !== "boolean") throw bad();
    if (answer) field.check();
    else field.uncheck();
    return;
  }
  if (typeof answer === "boolean") throw bad();
  if (field instanceof PDFTextField) {
    if (typeof answer !== "string") throw bad();
    const text = said.lines ? answer : answer.replace(/\s*[\r\n]+\s*/g, " ");
    if (said.most !== undefined && [...text].length > said.most) throw bad();
    // one with a look of its own inside would keep the old one
    for (const key of ["RV", "DS"]) field.acroField.dict.delete(name(key));
    if (field.isRichFormatted()) field.disableRichFormatting();
    field.setText(text || undefined);
    return;
  }
  const chosen = [answer].flat().filter(Boolean);
  if (chosen.length > 1 && said.type !== "choices") throw bad();
  if (!said.other && chosen.some((each) => !said.options?.includes(each))) throw bad();
  if (field instanceof PDFRadioGroup) {
    if (chosen[0]) field.select(chosen[0]);
    else field.clear();
  } else if (field instanceof PDFDropdown || field instanceof PDFOptionList) {
    if (!chosen.length) return field.clear();
    const options = field.acroField.getOptions();
    const at = chosen.map((text) => options.findIndex((o) => o.display.decodeText() === text));
    field.select(chosen);
    // who reads the form's data looks for the value of an option, not for its words
    hold(
      field,
      chosen.map((text, i) => options[at[i] as number]?.value.decodeText() ?? text),
    );
    const { dict } = field.acroField;
    if (at.length > 1) dict.set(name("I"), dict.context.obj(at.sort((a, b) => a - b)));
  }
}

/** Draws a field as it is answered. */
function look(field: PDFField, font: PDFFont) {
  if (
    field instanceof PDFTextField ||
    field instanceof PDFDropdown ||
    field instanceof PDFOptionList
  ) {
    const size = field instanceof PDFTextField ? smaller(field, font) : undefined;
    if (size !== undefined) (field as PDFTextField).setFontSize(size);
    if (field instanceof PDFTextField) return field.updateAppearances(font);
    // its words are drawn, and its values stay
    const values = field.getSelected();
    hold(field, shownOf(field, values));
    field.updateAppearances(font);
    hold(field, values);
  }
}

/** The size in which a text is seen whole in its field, when the one that the form asks for cuts it
 * off; 0 lets the library find it. */
function smaller(field: PDFTextField, font: PDFFont): number | undefined {
  const size = Number(field.acroField.getDefaultAppearance()?.match(/([\d.]+)\s+Tf/)?.[1] ?? 0);
  // a letter in each box stands where it must
  if (!size || field.isCombed()) return undefined;
  const widths = (field.getText() ?? "")
    .split(/\r\n|[\r\n]/)
    .map((text) => font.widthOfTextAtSize(text, size));
  const sizes = field.acroField.getWidgets().flatMap((widget) => {
    const { width, height } = widget.getRectangle();
    const turned = (widget.getAppearanceCharacteristics()?.getRotation() ?? 0) % 180 !== 0;
    const border = 4 * (widget.getBorderStyle()?.getWidth() ?? 1);
    const [room, high] = [(turned ? height : width) - border, (turned ? width : height) - border];
    if (!field.isMultiline()) {
      const wide = Math.max(...widths);
      return wide <= room ? [] : [Math.max(MIN_SIZE, Math.floor((10 * size * room) / wide) / 10)];
    }
    // words are not cut, so lines are a little shorter than the field
    const lines = widths.reduce((n, w) => n + Math.max(1, Math.ceil((w * 1.1) / room)), 0);
    return lines * font.heightAtSize(size) * 1.2 <= high ? [] : [0];
  });
  return sizes.length ? Math.min(...sizes) : undefined;
}
const MIN_SIZE = 4;

/** The font of an answer: a standard one, which every reader has; where it lacks a letter one that
 * goes into the file, whole when the field can be filled again. */
class Fonts {
  #standard?: PDFFont;
  #own?: PDFFont;
  #letters?: Set<number>;
  constructor(
    readonly document: PDFDocument,
    readonly bytes: Uint8Array,
    readonly fixed: boolean,
  ) {}

  async for(text: string): Promise<PDFFont | undefined> {
    this.#standard ??= await this.document.embedFont(StandardFonts.Helvetica);
    const codes = [...text].map((c) => c.codePointAt(0) as number).filter((c) => c >= 32);
    const standard = new Set(this.#standard.getCharacterSet());
    if (codes.every((c) => standard.has(c))) return this.#standard;
    if (!this.#own) {
      this.document.registerFontkit(fontkit as never);
      this.#own = await this.document.embedFont(this.bytes, { subset: this.fixed });
      this.#letters = new Set(this.#own.getCharacterSet());
    }
    return codes.every((c) => this.#letters?.has(c)) ? this.#own : undefined;
  }

  /** The letters of a text that neither font has, each once. */
  lacks(text: string): string[] {
    const has = (c: string) => {
      const code = c.codePointAt(0) as number;
      return code < 32 || this.#letters?.has(code);
    };
    return [...new Set(text)].filter((c) => !has(c));
  }
}

/** Draws the fields of a page into it, and takes them away. */
function settle(source: Source, at: number) {
  const { context } = source;
  const page = source.document.getPage(at);
  const drawn: string[] = [];
  const kept: PDFObject[] = [];
  let any = false;
  for (const note of source.list(page.node.get(name("Annots")))) {
    const dict = source.dict(note);
    if (!dict || context.lookup(dict.get(name("Subtype"))) !== name("Widget")) {
      kept.push(note);
      continue;
    }
    any = true;
    const flags = context.lookup(dict.get(name("F")));
    if (flags instanceof PDFNumber && flags.asNumber() & HIDDEN) continue;
    const shown = lookOf(source, dict);
    const rect = numbers(source, dict.get(name("Rect")));
    const box = numbers(source, shown?.stream.dict.get(name("BBox")));
    if (!shown || rect.length !== 4 || box.length !== 4) continue;
    const own = numbers(source, shown.stream.dict.get(name("Matrix")));
    const placed = placing(box, own.length === 6 ? own : [1, 0, 0, 1, 0, 0], rect);
    if (!placed) continue;
    shown.stream.dict.set(name("Type"), name("XObject"));
    shown.stream.dict.set(name("Subtype"), name("Form"));
    const key = page.node.newXObject("Field", shown.ref);
    drawn.push(`q ${placed.map((n) => n.toFixed(5)).join(" ")} cm ${key.asString()} Do Q`);
  }
  if (!any) return;
  if (kept.length) page.node.set(name("Annots"), context.obj(kept));
  else page.node.delete(name("Annots"));
  over(source, at, drawn.join("\n"));
}

/** Draws something over a page, whatever its own drawing leaves behind. */
export function over(source: Source, at: number, drawing: string) {
  if (!drawing) return;
  const { context } = source;
  const { node } = source.document.getPage(at);
  const contents = node.get(name("Contents"));
  const own = contents ? (source.list(contents).length ? source.list(contents) : [contents]) : [];
  const stream = (text: string) => context.register(context.flateStream(text));
  node.set(name("Contents"), context.obj([stream("q\n"), ...own, stream(`\nQ\n${drawing}\n`)]));
}

/** How a field looks now. */
function lookOf(source: Source, field: PDFDict): { ref: PDFRef; stream: PDFStream } | undefined {
  const { context } = source;
  let look = source.dict(field.get(name("AP")))?.get(name("N"));
  const state = context.lookup(field.get(name("AS")));
  if (context.lookup(look) instanceof PDFDict)
    look = state instanceof PDFName ? source.dict(look)?.get(state) : undefined;
  const stream = context.lookup(look);
  return look instanceof PDFRef && stream instanceof PDFStream ? { ref: look, stream } : undefined;
}

const numbers = (source: Source, object: PDFObject | undefined) => {
  const its = source.context.lookup(object);
  return (its instanceof PDFArray ? its.asArray() : [])
    .map((each) => source.context.lookup(each))
    .flatMap((each) => (each instanceof PDFNumber ? [each.asNumber()] : []));
};

/** What takes a look into the place of its field: its box, turned by its own matrix, onto it. */
export function placing(box: number[], own: number[], rect: number[]): number[] | undefined {
  const [x1 = 0, y1 = 0, x2 = 0, y2 = 0] = box;
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = own;
  const corners = [x1, x2].flatMap((x) =>
    [y1, y2].map((y) => [a * x + c * y + e, b * x + d * y + f]),
  );
  const range = (i: 0 | 1) => {
    const all = corners.map((its) => its[i] as number);
    return [Math.min(...all), Math.max(...all)] as const;
  };
  const [[left, right], [bottom, top]] = [range(0), range(1)];
  const [l, r] = [
    Math.min(rect[0] as number, rect[2] as number),
    Math.max(rect[0] as number, rect[2] as number),
  ];
  const [low, high] = [
    Math.min(rect[1] as number, rect[3] as number),
    Math.max(rect[1] as number, rect[3] as number),
  ];
  if (right <= left || top <= bottom) return undefined;
  const [wide, tall] = [(r - l) / (right - left), (high - low) / (top - bottom)];
  return [wide, 0, 0, tall, l - left * wide, low - bottom * tall];
}

/** Takes the digital signatures out of a PDF: none holds for a changed copy. Their pictures stay.
 * Answers whether there was one. */
export function unsign(source: Source): boolean {
  let any = false;
  const form = source.dict(source.catalog.get(name("AcroForm")));
  if (form)
    for (const field of reading(() => source.document.getForm().getFields()))
      if (field instanceof PDFSignature && field.acroField.dict.has(name("V"))) {
        any = true;
        field.acroField.dict.delete(name("V"));
      }
  form?.delete(name("SigFlags"));
  // what a signature allows, and keys to check it later
  for (const key of ["Perms", "DSS"]) source.catalog.delete(name(key));
  return any;
}
/** Has it one? */
export const signed = (source: Source): boolean =>
  !!source.dict(source.catalog.get(name("AcroForm"))) &&
  reading(() => source.document.getForm().getFields()).some(
    (field) => field instanceof PDFSignature && field.acroField.dict.has(name("V")),
  );
