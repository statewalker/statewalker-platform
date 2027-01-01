// The fragment's commands: what each makes, and the dialog that asks for what it has to know.

import { type ArgsOf, type Ctx, command, nameOf, shownPath } from "@statewalker/core.sdk";
import {
  answering,
  asking,
  type Chosen,
  cancelled,
  filesAt,
  filesBeside,
  Refusing,
} from "@statewalker/fragment.pdf-tools/tools";
import {
  CleanPictures,
  ConvertPictures,
  EditPicture,
  HideInPicture,
  WatermarkPictures,
} from "./api.js";
import { COVERS, FORMATS, PLACES, type Place, type Task, TURNS } from "./job.js";
import { type MadePicture, makeEach, makeOne, PICTURES, picturesOf, stemOf } from "./making.js";

/** What a dialog is about: one picture's name, or how many there are. */
const about = async (ctx: Ctx, pictures: readonly Chosen[], into: string) =>
  pictures.length === 1
    ? (pictures[0] as Chosen).name
    : ctx.t("about", "Pictures: {count}. They go to a new folder in {folder}", {
        count: pictures.length,
        folder: shownPath(into),
      });
const sized = ({ uri, width, height }: MadePicture) => ({ uri, width, height });

/** A whole number a person typed: nothing, or from 1 up. */
function pixelsIn(text: string | undefined): number | undefined {
  if (!text) return undefined;
  const n = Number(text);
  if (!Number.isInteger(n) || n < 1 || n > 65_500) throw new Refusing("bad-size", { size: text });
  return n;
}

const QUALITIES = [60, 80, 92, 100];

const convert = command(
  ConvertPictures,
  answering(ConvertPictures, async (ctx, input: ArgsOf<typeof ConvertPictures>) => {
    const { files, quality = 80, folder, choose } = input;
    const { pictures, first, into } = await picturesOf(ctx, files, folder);
    const make = async (task: Extract<Task, { do: "convert" }>) => {
      if (pictures.length > 1) {
        const folder = await ctx.t("convert.folder", "Pictures, converted");
        return makeEach(ctx, { pictures, into, folder }, task);
      }
      const smaller = await ctx.t("convert.name", "{name}, smaller", { name: first.short });
      const own = /\.[^.]*$/.exec(first.name)?.[0];
      const made = await makeOne(
        ctx,
        first,
        task,
        into,
        // with another ending it can have the same name
        (extension) => (extension === own ? smaller : first.short),
        undefined,
        ({ uri, before, after, width, height }) =>
          after < before
            ? ctx.t("convert.made", "{name} is {percent}% smaller, {width} × {height}", {
                name: nameOf(uri),
                percent: Math.round(100 * (1 - after / before)),
                width: String(width),
                height: String(height),
              })
            : ctx.t("made", "{name} is made, {width} × {height}", {
                name: nameOf(uri),
                width: String(width),
                height: String(height),
              }),
      );
      return { files: [made] };
    };
    const { format, width, height } = input;
    const task = (its: Pick<typeof input, "format" | "width" | "height">, quality: number) => ({
      do: "convert" as const,
      quality,
      ...(its.format ? { format: its.format } : {}),
      ...(its.width ? { width: its.width } : {}),
      ...(its.height ? { height: its.height } : {}),
    });
    if (!choose) return make(task({ format, width, height }, quality));
    const asked = await asking(
      ctx,
      ConvertPictures,
      {
        title: await ctx.t("convert.title", "Convert or Shrink Pictures"),
        message: await about(ctx, pictures, into),
        ok: await ctx.t("convert.ok", "Make"),
        inputs: [
          {
            name: "format",
            label: await ctx.t("convert.format", "Kind"),
            type: "select",
            value: format ?? "same",
            options: [
              { value: "same", label: await ctx.t("convert.same", "As it is") },
              { value: "jpeg", label: await ctx.t("convert.jpeg", "JPEG, for photos") },
              {
                value: "png",
                label: await ctx.t("convert.png", "PNG, for drawings and screenshots"),
              },
              {
                value: "webp",
                label: await ctx.t("convert.webp", "WebP, the smallest, for web pages"),
              },
            ],
          },
          {
            name: "quality",
            label: await ctx.t("convert.quality", "Quality"),
            type: "select",
            value: String(quality),
            options: [
              { value: "60", label: await ctx.t("convert.small", "Smallest file") },
              { value: "80", label: await ctx.t("convert.medium", "Good on a screen") },
              { value: "92", label: await ctx.t("convert.high", "Good in print") },
              { value: "100", label: await ctx.t("convert.best", "The best, a large file") },
              ...(QUALITIES.includes(quality)
                ? []
                : [{ value: String(quality), label: String(quality) }]),
            ],
            help: await ctx.t("convert.quality.help", "A PNG picture loses nothing in any case."),
          },
          {
            name: "width",
            label: await ctx.t("convert.width", "At most so many pixels wide"),
            value: width ? String(width) : "",
            placeholder: "1600",
          },
          {
            name: "height",
            label: await ctx.t("convert.height", "At most so many pixels high"),
            value: height ? String(height) : "",
            help: await ctx.t(
              "convert.size.help",
              "Nothing written: all pixels stay. The sides keep their proportion.",
            ),
          },
        ],
      },
      (values) => {
        const to = FORMATS.find((each) => each === values.format);
        const [width, height] = [pixelsIn(values.width), pixelsIn(values.height)];
        return make(
          task(
            {
              ...(to ? { format: to } : {}),
              ...(width ? { width } : {}),
              ...(height ? { height } : {}),
            },
            Number(values.quality) || quality,
          ),
        );
      },
    );
    return asked ?? cancelled;
  }),
);

const clean = command(
  CleanPictures,
  answering(CleanPictures, async (ctx, { files, folder }) => {
    const { pictures, first, into } = await picturesOf(ctx, files, folder);
    const task = { do: "clean" as const };
    if (pictures.length > 1) {
      const folder = await ctx.t("clean.folder", "Pictures without place and camera");
      return makeEach(ctx, { pictures, into, folder }, task);
    }
    const stem = await ctx.t("clean.name", "{name}, without place and camera", {
      name: first.short,
    });
    return { files: [await makeOne(ctx, first, task, into, stem)] };
  }),
);

const SHAPES = {
  "1:1": [1, 1],
  "4:3": [4, 3],
  "3:4": [3, 4],
  "3:2": [3, 2],
  "2:3": [2, 3],
  "16:9": [16, 9],
  "9:16": [9, 16],
} satisfies Record<string, [number, number]>;
type Shape = keyof typeof SHAPES;

const edit = command(
  EditPicture,
  answering(EditPicture, async (ctx, input: ArgsOf<typeof EditPicture>) => {
    const { file, area, shape, turn, mirror, name, folder, choose } = input;
    const { first, into } = await picturesOf(ctx, file ? [file] : undefined, folder);
    const own = await ctx.t("edit.name", "{name}, edited", { name: first.short });
    const make = async (its: Pick<typeof input, "shape" | "turn" | "mirror">, stem?: string) => {
      if (!area && !its.shape && !its.turn && !its.mirror) throw new Refusing("no-change");
      const task: Task = {
        do: "edit",
        ...(area ? { area } : its.shape ? { shape: [...SHAPES[its.shape]] } : {}),
        ...(its.turn ? { turn: its.turn } : {}),
        ...(its.mirror ? { mirror: true } : {}),
      };
      return sized(await makeOne(ctx, first, task, into, stem || own));
    };
    if (!choose) return make({ shape, turn, mirror }, stemOf(name));
    const made = await asking(
      ctx,
      EditPicture,
      {
        title: await ctx.t("edit.title", "Cut and Turn a Picture"),
        message: area
          ? await ctx.t("edit.area", "{name}: {width} × {height} pixels of it are kept", {
              name: first.name,
              width: String(Math.round(area.width)),
              height: String(Math.round(area.height)),
            })
          : first.name,
        ok: await ctx.t("edit.ok", "Make a Copy"),
        inputs: [
          ...(area
            ? []
            : [
                {
                  name: "shape",
                  label: await ctx.t("edit.shape", "Cut to"),
                  type: "select" as const,
                  value: shape ?? "none",
                  options: [
                    { value: "none", label: await ctx.t("edit.whole", "The whole picture") },
                    { value: "1:1", label: await ctx.t("edit.square", "A square") },
                    ...Object.keys(SHAPES)
                      .slice(1)
                      .map((value) => ({ value, label: value })),
                  ],
                  help: await ctx.t(
                    "edit.shape.help",
                    "The middle is kept. For another part, open the picture and mark it there.",
                  ),
                },
              ]),
          {
            name: "turn",
            label: await ctx.t("edit.turn", "Turn"),
            type: "select",
            value: String(turn ?? 0),
            options: [
              { value: "0", label: await ctx.t("edit.none", "Not at all") },
              { value: "90", label: await ctx.t("edit.right", "To the right") },
              { value: "180", label: await ctx.t("edit.half", "Upside down") },
              { value: "270", label: await ctx.t("edit.left", "To the left") },
            ],
          },
          {
            name: "mirror",
            label: await ctx.t("edit.mirror", "Mirror it, left to right"),
            type: "checkbox",
            value: mirror ?? false,
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      (values) => {
        const turn = TURNS.find((each) => String(each) === values.turn);
        return make(
          {
            ...(values.shape && values.shape in SHAPES ? { shape: values.shape as Shape } : {}),
            ...(turn ? { turn } : {}),
            mirror: values.mirror === "true",
          },
          stemOf(values.name),
        );
      },
    );
    return made ?? cancelled;
  }),
);

const hide = command(
  HideInPicture,
  answering(HideInPicture, async (ctx, input: ArgsOf<typeof HideInPicture>) => {
    const { file, areas, cover = "black", name, folder, choose } = input;
    const { first, into } = await picturesOf(ctx, file ? [file] : undefined, folder);
    const own = await ctx.t("hide.name", "{name}, covered", { name: first.short });
    const make = async (its: typeof cover, stem?: string) =>
      sized(await makeOne(ctx, first, { do: "hide", areas, cover: its }, into, stem || own));
    if (!choose) return make(cover, stemOf(name));
    const made = await asking(
      ctx,
      HideInPicture,
      {
        title: await ctx.t("hide.title", "Hide Parts of a Picture"),
        message: await ctx.t("hide.areas", "{name}, parts marked: {count}", {
          name: first.name,
          count: areas.length,
        }),
        ok: await ctx.t("hide.ok", "Hide Them"),
        inputs: [
          {
            name: "cover",
            label: await ctx.t("hide.cover", "Under"),
            type: "select",
            value: cover,
            options: [
              { value: "black", label: await ctx.t("hide.black", "Black boxes") },
              { value: "squares", label: await ctx.t("hide.squares", "Coarse squares") },
            ],
            help: await ctx.t(
              "hide.cover.help",
              "Take black boxes for words and numbers: squares can give them away.",
            ),
          },
          { name: "name", label: await ctx.t("name", "Name"), value: stemOf(name) || own },
        ],
      },
      (values) => make(COVERS.find((each) => each === values.cover) ?? cover, stemOf(values.name)),
    );
    return made ?? cancelled;
  }),
);

/** In the dialog: a text, and no picture. */
const NONE = "none";
const SIZES = [15, 30, 60, 100];
const STRENGTHS = [30, 60, 100];

const watermark = command(
  WatermarkPictures,
  answering(WatermarkPictures, async (ctx, input: ArgsOf<typeof WatermarkPictures>) => {
    const { files, text, picture, place = "bottom-right", size = 30, strength = 60 } = input;
    const { folder, choose } = input;
    const { pictures, first, into } = await picturesOf(ctx, files, folder);
    const make = async (its: {
      text?: string;
      picture?: string;
      place: Place;
      size: number;
      strength: number;
    }) => {
      const words = its.text?.trim();
      const [over] = its.picture ? await filesAt(ctx, [its.picture], PICTURES) : [];
      if (!over && !words) throw new Refusing("no-mark");
      const task: Task = {
        do: "mark",
        ...(over ? {} : { text: words as string }),
        place: its.place,
        size: its.size / 100,
        strength: its.strength / 100,
      };
      if (pictures.length > 1) {
        const folder = await ctx.t("watermark.folder", "Pictures with a watermark");
        return makeEach(ctx, { pictures, into, folder, ...(over ? { over } : {}) }, task);
      }
      const stem = await ctx.t("watermark.name", "{name}, with a watermark", { name: first.short });
      return { files: [await makeOne(ctx, first, task, into, stem, over)] };
    };
    if (!choose)
      return make({
        ...(text ? { text } : {}),
        ...(picture ? { picture } : {}),
        place,
        size,
        strength,
      });
    const worked = new Set(pictures.map(({ uri }) => uri));
    const beside = (await filesBeside(ctx, first, PICTURES)).filter((uri) => !worked.has(uri));
    if (picture && !beside.includes(picture)) beside.unshift(picture);
    const places: Record<Place, string> = {
      "bottom-right": await ctx.t("place.bottom-right", "Below, right"),
      "bottom-left": await ctx.t("place.bottom-left", "Below, left"),
      "top-right": await ctx.t("place.top-right", "Above, right"),
      "top-left": await ctx.t("place.top-left", "Above, left"),
      middle: await ctx.t("place.middle", "In the middle"),
      all: await ctx.t("place.all", "All over the picture"),
    };
    const percent = (its: number[], own: number) =>
      [...new Set([...its, own])]
        .sort((a, b) => a - b)
        .map((n) => ({ value: String(n), label: `${n} %` }));
    const made = await asking(
      ctx,
      WatermarkPictures,
      {
        title: await ctx.t("watermark.title", "Add a Watermark"),
        message: await about(ctx, pictures, into),
        ok: await ctx.t("watermark.ok", "Add It"),
        inputs: [
          {
            name: "text",
            label: await ctx.t("watermark.text", "Text"),
            value: text ?? "",
            placeholder: "© Ada Lovelace",
          },
          ...(beside.length
            ? [
                {
                  name: "picture",
                  label: await ctx.t("watermark.picture", "Or a picture, such as a logo"),
                  type: "select" as const,
                  value: picture ?? NONE,
                  options: [
                    { value: NONE, label: await ctx.t("watermark.none", "None, the text") },
                    ...beside.map((uri) => ({ value: uri, label: nameOf(uri) })),
                  ],
                  help: await ctx.t(
                    "watermark.picture.help",
                    "A PNG without a background looks best. The pictures in the same folder are listed.",
                  ),
                },
              ]
            : []),
          {
            name: "place",
            label: await ctx.t("watermark.place", "Where"),
            type: "select",
            value: place,
            options: PLACES.map((value) => ({ value, label: places[value] })),
          },
          {
            name: "size",
            label: await ctx.t("watermark.size", "Width, of the picture's"),
            type: "select",
            value: String(size),
            options: percent(SIZES, size),
          },
          {
            name: "strength",
            label: await ctx.t("watermark.strength", "Strength"),
            type: "select",
            value: String(strength),
            options: percent(STRENGTHS, strength),
          },
        ],
      },
      (values) =>
        make({
          ...(values.picture && values.picture !== NONE
            ? { picture: values.picture }
            : { text: values.text ?? "" }),
          place: PLACES.find((each) => each === values.place) ?? place,
          size: Number(values.size) || size,
          strength: Number(values.strength) || strength,
        }),
    );
    return made ?? cancelled;
  }),
);

export const commands = () => [convert, clean, edit, hide, watermark];
