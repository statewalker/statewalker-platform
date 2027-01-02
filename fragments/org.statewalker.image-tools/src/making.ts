// How the commands make their pictures: each by a Worker's call of its own, one beside the picture it
// was made of, several in a new folder; and the person who waits is told.

import { type Ctx, nameOf } from "@statewalker/core.sdk";
import {
  type Chosen,
  filesAt,
  folderFor,
  Refusing,
  removeEmpty,
  runWith,
  selectedOf,
  telling,
  withFreeName,
} from "@statewalker/fragment.pdf-tools/tools";
import { FileContent } from "@statewalker/system.files/api";
import { ID } from "./api.js";
import type { Format, Piece, Reason, Task } from "./job.js";
import { LIMITS } from "./limits.js";
import { PictureWork } from "./tokens.js";

export const PICTURES = /\.(png|jpe?g|webp)$/i;
const EXTENSION: Record<Format, string> = { jpeg: ".jpg", png: ".png", webp: ".webp" };

/** The pictures of a call, and the folder their copies go to. */
export async function picturesOf(ctx: Ctx, uris: readonly string[] | undefined, folder?: string) {
  const pictures = await filesAt(ctx, uris ?? (await selectedOf(ctx, PICTURES)), PICTURES);
  const first = pictures[0];
  if (!first) throw new Refusing("no-selection");
  return { pictures, first, into: await folderFor(ctx, first, folder) };
}

export interface MadePicture {
  uri: string;
  width: number;
  height: number;
  before: number;
  after: number;
}
/** Why one picture can't be worked on, while others can. */
const ITS_OWN = new Set<string>([
  "bad-picture",
  "moving",
  "print-colours",
  "too-large",
  "no-gain",
] satisfies Reason[]);

/** Does `task` with the files; `place` is given what it is and how to write it. */
async function run(
  ctx: Ctx,
  files: readonly Chosen[],
  task: Task,
  place: (piece: Piece, write: (uri: string) => Promise<void>, size: number) => Promise<unknown>,
) {
  const work = ctx.workspace.requireFor(PictureWork, undefined);
  await runWith(
    ctx,
    work,
    files,
    task,
    LIMITS,
    ({ reason, file = 0, data }) =>
      new Refusing(reason, {
        file: files[file]?.name ?? "",
        megabytes: LIMITS.size / 1024 ** 2,
        megapixels: LIMITS.pixels / 1e6,
        ...data,
      }),
    place,
  );
}

/** The new picture made of one, in `folder`. */
async function makeIn(
  ctx: Ctx,
  picture: Chosen,
  task: Task,
  folder: string,
  stem: (extension: string) => string,
  over?: Chosen,
): Promise<MadePicture> {
  let made: MadePicture | undefined;
  await run(
    ctx,
    over ? [picture, over] : [picture],
    task,
    ({ format, width, height }, write, after) => {
      // its own ending, when that says the same
      const own = /\.[^.]*$/.exec(picture.name)?.[0] ?? "";
      const same = own.toLowerCase().replace("jpeg", "jpg") === EXTENSION[format];
      const extension = same ? own : EXTENSION[format];
      // found once the picture is there: another may have taken a name while it was made
      return withFreeName(ctx, folder, stem(extension), extension, async (uri) => {
        await write(uri);
        made = { uri, width, height, before: picture.size, after };
      });
    },
  );
  return made as MadePicture;
}

const working = async (ctx: Ctx) => ({
  key: `${ID}/working`,
  text: await ctx.t("working", "Working on the pictures…"),
});

/** One new picture, called `stem`. */
export const makeOne = (
  ctx: Ctx,
  picture: Chosen,
  task: Task,
  into: string,
  stem: string | ((extension: string) => string),
  over?: Chosen,
  said = async ({ uri, width, height }: MadePicture) =>
    ctx.t("made", "{name} is made, {width} × {height}", {
      name: nameOf(uri),
      width: String(width),
      height: String(height),
    }),
): Promise<MadePicture> =>
  working(ctx).then((notice) =>
    telling(
      ctx,
      notice,
      () =>
        makeIn(ctx, picture, task, into, (e) => (typeof stem === "string" ? stem : stem(e)), over),
      async (made) => ({ text: await said(made), open: made.uri }),
    ),
  );

interface Batch {
  pictures: readonly Chosen[];
  into: string;
  /** What a new folder is called. */
  folder: string;
  over?: Chosen;
}
/** A new folder with what `task` makes of each picture, under its own name. Those it can't be done with
 * are left out and named; when it can be done with none, the first one's reason is thrown. */
export const makeEach = async (ctx: Ctx, { pictures, into, folder, over }: Batch, task: Task) =>
  telling(
    ctx,
    await working(ctx),
    async () => {
      const files: MadePicture[] = [];
      const left: { uri: string; why: string }[] = [];
      let first: unknown;
      let its = "";
      const make = (picture: Chosen, task: Task) => {
        const within = async (folder: string) => {
          its = folder;
          files.push(await makeIn(ctx, picture, task, folder, () => picture.stem, over));
        };
        return its ? within(its) : withFreeName(ctx, into, folder, "", within);
      };
      try {
        for (const picture of pictures)
          try {
            await make(picture, task).catch((e) => {
              // one that is small enough is there too, without what the camera wrote
              if (e instanceof Refusing && e.code === "no-gain")
                return make(picture, { do: "clean" });
              throw e;
            });
          } catch (e) {
            if (!(e instanceof Refusing && ITS_OWN.has(e.code)) || e.data.file !== picture.name)
              throw e;
            first ??= e;
            left.push({ uri: picture.uri, why: e.code });
          }
        if (!files.length) throw first;
      } catch (e) {
        for (const { uri } of files) await removeFile(ctx, uri);
        if (its) await removeEmpty(ctx, its);
        throw e;
      }
      return { files, folder: its, ...(left.length ? { left } : {}) };
    },
    async ({ files, folder, left }) => {
      const said = await ctx.t("made.several", "Pictures made: {count}, in {folder}", {
        count: files.length,
        folder: nameOf(folder),
      });
      const not = left
        ? await ctx.t("made.left", "Left out, as they can't be worked on: {files}", {
            files: left.map(({ uri }) => nameOf(uri)).join(", "),
          })
        : "";
      return { text: [said, not].filter(Boolean).join(". "), open: folder };
    },
  );

const removeFile = (ctx: Ctx, uri: string) =>
  ctx.workspace
    .resource(uri)
    .require(FileContent)
    .remove()
    .catch(() => false);

/** A name given for a picture, without its extension. */
export const stemOf = (name: string | undefined) => name?.trim().replace(PICTURES, "").trim();
