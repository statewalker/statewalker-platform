// A text made into a PDF, in the Worker.

import type { ContentBlock } from "@statewalker/system.files/api";
import { markdownDocument, unreadableReason } from "@statewalker/system.files/content";
import type { Piece, Task } from "./job.js";
import { laidOut, type Picture, wordsOf } from "./layout.js";
import { Letters, type Ranges } from "./letters.js";
import type { Limits } from "./limits.js";
import { pictureOf } from "./pictures.js";
import { Refused } from "./refused.js";

/** What pdfmake is here: `build/pdfmake.js`, which has no types. */
export interface PdfMake {
  addVirtualFileSystem(files: Record<string, string>): void;
  addFonts(fonts: Record<string, Record<string, string>>): void;
  setUrlAccessPolicy(may: () => boolean): void;
  createPdf(definition: unknown): { getBuffer(): Promise<Uint8Array> };
}
/** The fonts as base64, by the names of their files, and the letters they have. */
export interface Fonts {
  files: Record<"regular" | "medium" | "italic" | "mediumItalic" | "mono", string>;
  letters: Ranges;
  monoLetters: Ranges;
}

/** The most told of what was left out. */
const MAX_LEFT = 50;
const MAX_LETTERS = 40;

export async function work(
  task: Task,
  read: (file: number) => Promise<Uint8Array>,
  limits: Limits,
  give: (made: Omit<Piece, "last"> & { bytes: Uint8Array }) => Promise<void>,
  { pdfMake, fonts }: { pdfMake: PdfMake; fonts: Fonts },
): Promise<number> {
  const text = new TextDecoder().decode(await read(0));
  if (text.length > limits.letters) throw new Refused("too-large");
  let blocks: ContentBlock[];
  try {
    blocks = markdownDocument("", text.replace(/\r\n?/g, "\n")).blocks();
  } catch (e) {
    if (unreadableReason(e)) throw new Refused("too-large");
    throw e;
  }

  const left = new Set<string>();
  const images: Record<string, string> = {};
  const pictures = new Map<string, Picture | string>();
  for (const [i, src] of task.pictures.entries()) {
    const bytes = await read(i + 1);
    const its = pictureOf(bytes, limits.pixels);
    if (typeof its === "string") {
      pictures.set(src, its);
      continue;
    }
    const name = `picture${i}`;
    images[name] = `data:image/${its.kind};base64,${base64(bytes)}`;
    pictures.set(src, { name, width: its.width, height: its.height });
  }

  const letters = new Letters(fonts.letters, fonts.monoLetters);
  // its own, when it has one
  const titles = blocks.filter((b) => b.style === "h1");
  const title = titles.length === 1 ? wordsOf(titles[0] as ContentBlock).trim() : "";
  const definition = laidOut(blocks, {
    paper: task.paper,
    title: title || task.title,
    chapters: task.chapters,
    ...(task.contents ? { contents: task.contents } : {}),
    picture: (src) => pictures.get(src) ?? "not found",
    written: (text, mono) => letters.written(text, mono),
    left: (what) => left.add(what),
  });
  let pages = 1;
  const footer = definition.footer as (page: number, pages: number) => unknown;
  definition.footer = (page: number, of: number) => {
    pages = of;
    return footer(page, of);
  };
  definition.images = images;

  const { regular, medium, italic, mediumItalic, mono } = fonts.files;
  pdfMake.addVirtualFileSystem({ regular, medium, italic, mediumItalic, mono });
  pdfMake.addFonts({
    Roboto: {
      normal: "regular",
      bold: "medium",
      italics: "italic",
      bolditalics: "mediumItalic",
    },
    RobotoMono: { normal: "mono", bold: "mono", italics: "mono", bolditalics: "mono" },
  });
  pdfMake.setUrlAccessPolicy(() => false);
  const bytes = new Uint8Array(await pdfMake.createPdf(definition).getBuffer());

  const told = [...left];
  if (told.length > MAX_LEFT)
    told.splice(MAX_LEFT, Infinity, `${left.size - MAX_LEFT} more like these`);
  if (letters.missing.size) {
    const its = [...letters.missing];
    const more = its.length > MAX_LETTERS ? ", and others" : "";
    told.push(`letters that the font lacks: ${its.slice(0, MAX_LETTERS).join(" ")}${more}`);
  }
  await give({ bytes, pages, left: told });
  return 1;
}

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let at = 0; at < bytes.length; at += 0x8000)
    text += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
  return btoa(text);
}
