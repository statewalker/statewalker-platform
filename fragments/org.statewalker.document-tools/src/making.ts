// How a PDF is made of a Markdown text, and how the commands make their files: with system.files'
// `new-document`, which has each type made by its own fragment.

import {
  CommandFailure,
  type Ctx,
  childUri,
  nameOf,
  type Resource,
  type Workspace,
} from "@statewalker/core.sdk";
import {
  bytesAs,
  type Chosen,
  Refusing,
  runWith,
  withFreeName,
} from "@statewalker/fragment.pdf-tools/tools";
import {
  DocumentEditor,
  type DocumentLook,
  FileContent,
  NewDocument,
  type Pictures,
} from "@statewalker/system.files/api";
import { markdownDocument, Unreadable } from "@statewalker/system.files/content";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";
import type { Piece, Task } from "./job.js";
import { LIMITS } from "./limits.js";
import { DocumentWork } from "./tokens.js";

export const FORMATS = ["pdf", "docx", "pptx", "md"] as const;
export type Format = (typeof FORMATS)[number];

/** The addresses of the pictures in `value`, each once. */
function addressesIn(value: unknown, found = new Set<string>()): Set<string> {
  if (Array.isArray(value)) for (const its of value) addressesIn(its, found);
  else if (value && typeof value === "object") {
    const { _type, src } = value as { _type?: unknown; src?: unknown };
    if (_type === "image" && typeof src === "string") found.add(src);
    for (const its of Object.values(value)) if (typeof its === "object") addressesIn(its, found);
  }
  return found;
}

/** The PDF at `resource` that says what `markdown` does: what a `DocumentEditor` makes. */
export async function makePdf(
  { workspace, path }: Resource,
  markdown: string,
  picture: Pictures,
  { paper = "a4", contents = false, chapters = false }: DocumentLook = {},
): Promise<{ bytes: Uint8Array; left: string[] }> {
  if (markdown.length > LIMITS.letters) throw new Unreadable("too-large");
  const text = markdown.replace(/\r\n?/g, "\n");
  const files = [bytesAs("text", new TextEncoder().encode(text))];
  const pictures: string[] = [];
  for (const src of addressesIn(markdownDocument("", text).blocks())) {
    if (files.length >= LIMITS.files) break;
    const bytes = await picture(src);
    if (!bytes?.length) continue;
    pictures.push(src);
    files.push(bytesAs(src, bytes));
  }
  const t = await workspace.require(L10n).translator(ID);
  const task: Task = {
    title: nameOf(path).replace(/\.pdf$/i, ""),
    paper,
    chapters,
    pictures,
    ...(contents ? { contents: t("contents", "Contents") } : {}),
  };
  let made: { bytes: Uint8Array; left: string[] } | undefined;
  await runWith(
    { workspace },
    workspace.requireFor(DocumentWork, undefined),
    files,
    task,
    LIMITS,
    ({ reason }) => new Unreadable(reason),
    async ({ left }: Piece, _write, _size, bytes) => {
      made = { bytes, left };
    },
  );
  if (!made) throw new Error("No PDF was made");
  return made;
}

/** Whether the application makes files of a format in a folder. */
export const canMake = (workspace: Workspace, folder: string, format: Format) =>
  format === "md" ||
  Boolean(workspace.resource(childUri(folder, `x.${format}`)).get(DocumentEditor)?.make);

export interface MadeDocument {
  uri: string;
  /** What could not be written there. */
  without?: string[];
}

/** A new file in `folder` that says what `markdown` does. */
export function makeDocument(
  ctx: Ctx,
  {
    folder,
    stem,
    format,
    markdown,
  }: Record<"folder" | "stem" | "markdown", string> & { format: Format },
  look: DocumentLook,
): Promise<MadeDocument> {
  if (!canMake(ctx.workspace, folder, format)) throw new Refusing("no-format", { format });
  return withFreeName(ctx, folder, stem, `.${format}`, async (uri) => {
    if (format === "md") {
      const bytes = new TextEncoder().encode(`${markdown.trimEnd()}\n`);
      await ctx.workspace.resource(uri).require(FileContent).write(bytes);
      return { uri };
    }
    try {
      const asked = Object.fromEntries(Object.entries(look).filter(([, v]) => v));
      const { left } = await ctx.command(NewDocument)({
        uri,
        // a document may be empty
        markdown: markdown || "\n",
        ...asked,
      });
      return { uri, ...(left?.length ? { without: left } : {}) };
    } catch (e) {
      if (!(e instanceof CommandFailure) || e.code !== "unreadable") throw e;
      const reason = String((e.data as { reason?: string } | undefined)?.reason);
      throw new Refusing(
        reason === "busy" || reason === "not-on-this-host" ? reason : "too-large",
        { file: nameOf(uri) },
      );
    }
  });
}

/** The endings of documents that can be read, which a new one's name leaves out. */
export const DOCUMENTS =
  /\.(md|markdown|txt|docx|docm|dotx|dotm|odt|ott|pptx|pptm|ppsx|potx|odp|otp|xlsx|xlsm|xltx|xltm|ods|ots|pdf|epub|html?|xhtml)$/i;

export const formatOf = ({ name }: Chosen) => {
  const ending = /\.(\w+)$/.exec(name)?.[1]?.toLowerCase();
  return ending === "markdown" ? "md" : ending;
};
