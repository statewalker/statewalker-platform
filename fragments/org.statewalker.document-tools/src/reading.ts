// Documents as Markdown, for the files made of them.

import { type Ctx, childUri, parentUri } from "@statewalker/core.sdk";
import { type Chosen, Refusing } from "@statewalker/fragment.pdf-tools/tools";
import { type ContentBlock, MarkdownAdapter } from "@statewalker/system.files/api";
import { blocksToMarkdown, unreadableReason } from "@statewalker/system.files/content";

const folderOf = (uri: string) => parentUri(uri).replace(/\/+$/, "");
const decoded = (step: string) => {
  try {
    return decodeURIComponent(step);
  } catch {
    return step;
  }
};

/** The resource URI of a picture that a text in `folder` names by a path, inside its project. */
export function pictureAt(folder: string, src: string): string {
  if (/^[a-z][\w+.-]*:/i.test(src)) return src;
  const [, root = "", inner = ""] = /^(resource:\/\/[^/]+)\/?(.*)$/.exec(folder) ?? [];
  const steps = src.startsWith("/") ? [] : inner.split("/").filter(Boolean).map(decoded);
  for (const step of src.split("/"))
    if (step === "..") steps.pop();
    else if (step && step !== ".") steps.push(decoded(step));
  // as an address between parentheses
  return childUri(root, steps.join("/")).replace(/[()]/g, (c) => (c === "(" ? "%28" : "%29"));
}

/** `value` with each picture's address as `at` says. */
function withPictures<T>(value: T, at: (src: string) => string): T {
  if (Array.isArray(value)) return value.map((its) => withPictures(its, at)) as T;
  if (!value || typeof value !== "object") return value;
  const its = Object.fromEntries(
    Object.entries(value).map(([k, v]) => [k, typeof v === "object" ? withPictures(v, at) : v]),
  ) as Record<string, unknown>;
  if (its._type === "image" && typeof its.src === "string") its.src = at(its.src);
  return its as T;
}

const levelOf = (block: ContentBlock) =>
  block._type === "block" && !block.listItem
    ? Number(/^h([1-6])$/.exec(String(block.style))?.[1] ?? 0)
    : 0;

/** A document as one chapter: under its own title when it begins with the only one it has, else
 * under `name`, its headings a level down. */
function asChapter(blocks: readonly ContentBlock[], name: string): ContentBlock[] {
  const [first] = blocks;
  if (first && levelOf(first) === 1 && blocks.filter((b) => levelOf(b) === 1).length === 1)
    return [...blocks];
  const title = { _type: "span", _key: "title-0", text: name, marks: [] };
  return [
    { _type: "block", _key: "title", style: "h1", markDefs: [], children: [title] },
    ...blocks.map((b) => {
      const level = levelOf(b);
      return level ? { ...b, style: `h${Math.min(6, level + 1)}` } : b;
    }),
  ];
}

/** What a document says, its pictures named as a file in `into` names them. */
export async function textOf(ctx: Ctx, file: Chosen, into: string, chapter = false) {
  try {
    const document = await ctx.workspace.resource(file.uri).get(MarkdownAdapter)?.document();
    if (!document) throw new Refusing("not-readable", { file: file.name });
    const folder = folderOf(file.uri);
    const beside = folder === into.replace(/\/+$/, "");
    if (beside && !chapter) return document.markdown();
    const blocks = chapter ? asChapter(document.blocks(), file.stem) : document.blocks();
    return blocksToMarkdown(
      beside ? blocks : withPictures(blocks, (src) => pictureAt(folder, src)),
    );
  } catch (e) {
    const reason = unreadableReason(e);
    if (!reason) throw e;
    const code = reason === "too-large" || reason === "busy" ? reason : "not-readable";
    throw new Refusing(code, { file: file.name });
  }
}
