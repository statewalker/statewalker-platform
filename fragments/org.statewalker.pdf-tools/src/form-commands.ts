// The commands on a form's fields, and the one that puts a picture of a signature on a page.

import { type ArgsOf, type Ctx, command, nameOf } from "@statewalker/core.sdk";
import type { DialogInput } from "@statewalker/system.workbench/api";
import { FillForm, ReadForm, SignPdf } from "./api.js";
import { folderFor, type Pdf, pdfsAt, Refusing, run } from "./files.js";
import { type Answer, CORNERS, type Corner, type Field, type Task } from "./job.js";
import { filesBeside } from "./lend.js";
import { answering, asking, cancelled, makeFile, selected, stemOf } from "./making.js";

/** The most fields a dialog asks for. */
const ASKED = 80;
const POINTS_PER_MM = 72 / 25.4;
/** How wide a signature is, in mm, when nobody says so. */
const WIDE = 55;

async function fieldsIn(ctx: Ctx, pdf: Pdf) {
  let found: { fields: Field[]; signed?: boolean } = { fields: [] };
  await run(ctx, [pdf], { do: "fields" }, async ({ fields = [], signed }) => {
    found = { fields, ...(signed ? { signed } : {}) };
  });
  if (!found.fields.length) throw new Refusing("no-fields", { file: pdf.name });
  return found;
}

/** A copy made with a task, and what the person is told when a digital signature is gone. */
async function copied(
  ctx: Ctx,
  pdfs: Pdf[],
  task: Task,
  into: string,
  stem: string,
  more = "",
  missing = "",
) {
  const { uri, pages, signed } = await makeFile(ctx, pdfs, task, into, stem, async (made) => {
    const text = [
      await ctx.t("redact.made", "{name} is made", { name: nameOf(made.uri) }),
      more,
      missing &&
        (await ctx.t("fill.missing", "Needed, and still empty: {fields}", { fields: missing })),
      made.signed
        ? await ctx.t("sign.gone", "The digital signature of the original is not in the copy")
        : "",
    ];
    return {
      text: text.filter(Boolean).join(". "),
      ...(missing ? { level: "warning" as const } : {}),
    };
  });
  return { uri, pages, ...(signed ? { signed } : {}) };
}

const warning = (ctx: Ctx, pdf: Pdf) =>
  ctx.t(
    "sign.warning",
    "{name} has a digital signature. It does not hold for a changed copy, so the copy will have none.",
    { name: pdf.name },
  );

const read = command(
  ReadForm,
  answering(ReadForm, async (ctx, { file }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    return fieldsIn(ctx, pdf);
  }),
);

const fill = command(
  FillForm,
  answering(FillForm, async (ctx, { file, answers = {}, fixed = false, name, folder, choose }) => {
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("filled", "{name}, filled in", { name: pdf.short });
    const make = (answers: Record<string, Answer>, fixed: boolean, stem?: string, missing = "") =>
      copied(ctx, [pdf], { do: "fill", answers, fixed }, into, stem || own, "", missing);
    if (!choose) return make(answers, fixed, stemOf(name));

    const { fields, signed } = await fieldsIn(ctx, pdf);
    const open = fields.filter((field) => !field.fixed);
    const asked = open.slice(0, ASKED);
    const message = [
      pdf.name,
      signed ? await warning(ctx, pdf) : "",
      open.length > asked.length
        ? await ctx.t("fill.more", "It has {count} fields; the first {asked} are here", {
            count: open.length,
            asked: asked.length,
          })
        : "",
    ];
    const none = await ctx.t("fill.none", "(nothing)");
    const made = await asking(
      ctx,
      FillForm,
      {
        title: await ctx.t("fill.title", "Fill a PDF Form"),
        message: message.filter(Boolean).join("\n"),
        ok: await ctx.t("fill.ok", "Fill In"),
        inputs: [
          ...asked.map((field, i) => inputOf(field, `field${i}`, answers[field.name], none)),
          {
            name: "fixed",
            label: await ctx.t("fill.fixed", "Nobody can change the answers"),
            type: "checkbox",
            value: fixed,
            help: await ctx.t(
              "fill.fixed.help",
              "They become a part of the pages, and the copy is no form any more.",
            ),
          },
          {
            name: "name",
            label: await ctx.t("fill.name", "Name of the new file"),
            value: stemOf(name) || own,
          },
        ],
      },
      (values) => {
        const given = { ...answers };
        for (const [i, field] of asked.entries()) {
          const answer = answerOf(field, values[`field${i}`] ?? "");
          // what nobody touched stays as it was drawn
          if (JSON.stringify(answer) !== JSON.stringify(field.value)) given[field.name] = answer;
          else delete given[field.name];
        }
        // a form may be filled in bit by bit: it is made, and the person told what it lacks
        const missing = open.filter(({ name, value, required }) => {
          const its = given[name] ?? value;
          return required && !(Array.isArray(its) ? its.length : its);
        });
        const names = missing.map(({ label, name }) => label ?? name).join(", ");
        return make(given, values.fixed === "true", stemOf(values.name), names);
      },
    );
    return made ?? cancelled;
  }),
);

function inputOf(field: Field, name: string, given: Answer | undefined, none: string): DialogInput {
  const { options = [], page } = field;
  const label = `${field.label ?? field.name}${field.required ? " *" : ""}${page && page > 1 ? ` (${page})` : ""}`;
  const value = given ?? field.value;
  if (field.type === "check") return { name, label, type: "checkbox", value: value === true };
  if (field.type === "choice" && !field.other)
    return {
      name,
      label,
      type: "select",
      value: String(value),
      options: [
        { value: "", label: none },
        ...options.map((each) => ({ value: each, label: each })),
      ],
    };
  return {
    name,
    label,
    type: field.lines || field.type === "choices" ? "multiline" : "text",
    value: [value].flat().join("\n"),
    ...(options.length ? { help: options.join(", ") } : {}),
  };
}

const answerOf = ({ type }: Field, value: string): Answer =>
  type === "check"
    ? value === "true"
    : type === "choices"
      ? value
          .split("\n")
          .map((line) => line.trim())
          .filter(Boolean)
      : value;

const sign = command(
  SignPdf,
  answering(SignPdf, async (ctx, input: ArgsOf<typeof SignPdf>) => {
    const { file, picture, areas, page, corner = "bottom-right", width = WIDE } = input;
    const { strokes, name, folder, choose } = input;
    const [pdf] = (await pdfsAt(ctx, [file ?? ((await selected(ctx))[0] as string)])) as [Pdf];
    const into = await folderFor(ctx, pdf, folder);
    const own = await ctx.t("signed", "{name}, signed", { name: pdf.short });
    const [area] = areas ?? [];
    const picturesOnly = await ctx.t(
      "sign.picture-only",
      "It is a picture, not a digital signature",
    );
    const make = async (
      its: { picture?: string; page?: number; corner: Corner; width: number },
      stem?: string,
    ) => {
      const [drawn] = strokes || !its.picture ? [] : await pdfsAt(ctx, [its.picture]);
      if (!strokes && !drawn) throw new Refusing("no-picture");
      const task: Task = {
        do: "stamp",
        corner: its.corner,
        width: its.width * POINTS_PER_MM,
        ...(area ? { area } : {}),
        ...(its.page ? { page: its.page } : {}),
        ...(strokes ? { strokes } : {}),
      };
      return copied(ctx, drawn ? [pdf, drawn] : [pdf], task, into, stem || own, picturesOnly);
    };
    if (!choose)
      return make(
        { corner, width, ...(picture ? { picture } : {}), ...(page ? { page } : {}) },
        stemOf(name),
      );

    const beside = strokes ? [] : await filesBeside(ctx, pdf, /\.(png|jpe?g)$/i);
    if (!strokes && !picture && !beside.length) throw new Refusing("no-picture");
    if (picture && !beside.includes(picture)) beside.unshift(picture);
    let held: { fields: Field[]; signed?: boolean; count: number } | undefined;
    await run(ctx, [pdf], { do: "fields" }, async ({ fields = [], signed, count }) => {
      held = { fields, count, ...(signed ? { signed } : {}) };
    });
    const places: Record<Corner, string> = {
      "bottom-right": await ctx.t("sign.bottom-right", "Below, right"),
      bottom: await ctx.t("sign.bottom", "Below, in the middle"),
      "bottom-left": await ctx.t("sign.bottom-left", "Below, left"),
      right: await ctx.t("sign.right", "Right"),
      middle: await ctx.t("sign.middle", "In the middle"),
      left: await ctx.t("sign.left", "Left"),
      "top-right": await ctx.t("sign.top-right", "Above, right"),
      top: await ctx.t("sign.top", "Above, in the middle"),
      "top-left": await ctx.t("sign.top-left", "Above, left"),
    };
    const inputs: DialogInput[] = [];
    if (!strokes)
      inputs.push({
        name: "picture",
        label: await ctx.t("sign.picture", "Picture of the signature"),
        type: "select",
        value:
          picture ??
          beside.find((uri) => /sign|unterschr|подпис/i.test(nameOf(uri))) ??
          // any other picture is rather none of a signature
          "",
        options: [
          { value: "", label: await ctx.t("sign.picture.none", "(choose one)") },
          ...beside.map((uri) => ({ value: uri, label: nameOf(uri) })),
        ],
        help: await ctx.t(
          "sign.picture.help",
          "A PNG without a background looks best. The pictures beside the PDF are listed.",
        ),
      });
    if (!strokes && !area)
      inputs.push(
        {
          name: "page",
          label: await ctx.t("sign.page", "Page"),
          value: String(page ?? held?.count ?? 1),
          required: true,
        },
        {
          name: "corner",
          label: await ctx.t("sign.corner", "Where"),
          type: "select",
          value: corner,
          options: CORNERS.map((value) => ({ value, label: places[value] })),
          help: await ctx.t(
            "sign.corner.help",
            "For an exact place, open the PDF and mark an area in the viewer.",
          ),
        },
        { name: "width", label: await ctx.t("sign.width", "Width in mm"), value: String(width) },
      );
    inputs.push({ name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own });
    const made = await asking(
      ctx,
      SignPdf,
      {
        title: await ctx.t("sign.title", "Place a Signature"),
        message: [
          pdf.name,
          `${picturesOnly}.`,
          strokes
            ? ""
            : await ctx.t(
                "sign.by-hand",
                "To draw your signature instead, open the PDF and choose “Sign by hand” above it.",
              ),
          held?.signed ? await warning(ctx, pdf) : "",
        ]
          .filter(Boolean)
          .join("\n"),
        ok: await ctx.t("sign.ok", "Place It"),
        inputs,
      },
      async (values) => {
        if (!strokes && !values.picture) throw new Refusing("picture-needed");
        const on = Number(values.page ?? 1);
        if (!Number.isInteger(on) || on < 1)
          throw new Refusing("no-page", { page: values.page, count: held?.count ?? 1 });
        const wide = Number((values.width ?? "").replace(",", "."));
        return make(
          {
            corner: CORNERS.find((each) => each === values.corner) ?? corner,
            width: wide >= 5 && wide <= 2000 ? wide : width,
            ...(area || strokes ? {} : { page: on }),
            ...(values.picture ? { picture: values.picture } : {}),
          },
          stemOf(values.name),
        );
      },
    );
    return made ?? cancelled;
  }),
);

export const formCommands = () => [read, fill, sign];
