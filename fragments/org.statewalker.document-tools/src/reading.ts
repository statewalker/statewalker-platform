// Documents as Markdown, for the files made of them.

import { type Ctx, childUri, parentUri } from "@statewalker/core.sdk";
import { type Chosen, Refusing } from "@statewalker/fragment.pdf-tools/tools";
import { type ContentBlock, MarkdownAdapter } from "@statewalker/system.files/api";
import {
  blocksToMarkdown,
  markdownDocument,
  unreadableReason,
} from "@statewalker/system.files/content";
import { callIn, isViewBlock } from "@statewalker/system.files/embeds";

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

/** The most rows of a chart that are written. */
const MAX_ROWS = 200;
const isView = (block: ContentBlock) =>
  block._type === "code" && isViewBlock(block.language as string | undefined);
/** A value in a cell of a Markdown table. */
const cell = (value: unknown) =>
  (value === null || value === undefined
    ? ""
    : typeof value === "object"
      ? JSON.stringify(value)
      : String(value)
  )
    .replace(/[\\`*_[\]<>|~]/g, "\\$&")
    .replace(/\s+/g, " ");

/** What a `view` block shows, as a text can say it: the rows of a chart as their table, and of
 * anything else what it is called. It is read as the caller, and nothing opens. */
async function shownBy(ctx: Ctx, block: ContentBlock, page: string): Promise<string> {
  const call = callIn(String(block.code ?? ""));
  const its = call && ctx.workspace.registry.command(call.command);
  if (!call || !its) return "";
  const { title, access, embed, embedIn, output } = its;
  const named = typeof call.args.title === "string" ? call.args.title : "";
  const name = `*[${cell(named || title)}]*`;
  const answersRows = (output as { properties?: object } | undefined)?.properties;
  if (access !== "read" || embed !== "at-once" || !answersRows || !("rows" in answersRows))
    return name;
  const args = { ...(embedIn ? { [embedIn]: page } : {}), ...call.args };
  const answer = (await ctx.runtime
    .run({ kind: "command", id: its.id }, args)
    .catch(() => undefined)) as { rows?: unknown; columns?: unknown } | undefined;
  const rows = (Array.isArray(answer?.rows) ? answer.rows : []) as Record<string, unknown>[];
  const columns = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  if (!columns.length || rows.length > MAX_ROWS) return name;
  // rows that are lists have the names of their columns beside them
  const lists = rows.some(Array.isArray);
  const names = (Array.isArray(answer?.columns) ? answer.columns : []).map((its) =>
    typeof its === "string" ? its : (its as { name?: unknown } | null)?.name,
  );
  const heads = lists ? columns.map((_, i) => names[i]) : columns;
  if (heads.some((head) => typeof head !== "string")) return name;
  const line = (cells: string[]) => `| ${cells.join(" | ")} |`;
  return [
    ...(named ? [`**${cell(named)}**`, ""] : []),
    line(heads.map(cell)),
    line(columns.map(() => "---")),
    ...rows.map((row) => line(columns.map((column) => cell(row[column])))),
  ].join("\n");
}

/** `blocks` with what their `view` blocks show in the place of the calls. */
async function withViews(ctx: Ctx, blocks: readonly ContentBlock[], page: string) {
  const all: ContentBlock[] = [];
  for (const block of blocks)
    if (isView(block)) all.push(...markdownDocument("", await shownBy(ctx, block, page)).blocks());
    else all.push(block);
  return all;
}

/** What a document says, its pictures named as a file in `into` names them. Where the new file can't
 * show a view (`views` false), it says what the view does. */
export async function textOf(
  ctx: Ctx,
  file: Chosen,
  into: string,
  { chapter = false, views = false } = {},
) {
  try {
    const document = await ctx.workspace.resource(file.uri).get(MarkdownAdapter)?.document();
    if (!document) throw new Refusing("not-readable", { file: file.name });
    const folder = folderOf(file.uri);
    const beside = folder === into.replace(/\/+$/, "");
    const own = document.blocks();
    const told = !views && own.some(isView);
    if (beside && !chapter && !told) return document.markdown();
    const said = told ? await withViews(ctx, own, file.uri) : own;
    const blocks = chapter ? asChapter(said, file.stem) : said;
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
