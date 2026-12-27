// What a Markdown text shows of other views: a ```` ```view ```` block names a command and its
// arguments, a picture's address that is a file but no picture (`![Costs](roof.md#costs)`,
// `![](plan.pdf)`) names that file. Each is a call, and each call a slot of the view that shows the
// text (`ViewSlot.call`): the runtime lists them from the text it has (embedded-calls.ts), the page
// finds the same names in the text it draws, so a page never says what is run.

import { parse } from "yaml";
import { addressOf, pathOf, splitHref } from "./addresses.js";

/** The language of a block that shows a view. */
export const VIEW_BLOCK = "view";
/** The command that shows a file in a slot (`ShowFile`). */
export const SHOW_FILE = "system.files/show-file";
/** The longest block read, in characters. */
const MAX_BLOCK = 4096;

/** A call a text names. */
export interface EmbeddedCall {
  command: string;
  args: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `value` as JSON, the names of each object in one order. */
const sorted = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(sorted)
    : isRecord(value)
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((name) => [name, sorted(value[name])]),
        )
      : value;

/** Whether a code block of this language shows a view. */
export const isViewBlock = (language: string | undefined): boolean =>
  language?.trim().split(/\s/)[0] === VIEW_BLOCK;

/** The call a block's text names (`command:` and `args:`, in YAML or JSON); undefined when it is
 * not one, or not yet: someone is typing. */
export function callIn(text: string): EmbeddedCall | undefined {
  if (text.length > MAX_BLOCK) return;
  let read: unknown;
  try {
    read = parse(text, { maxAliasCount: 0, logLevel: "silent" });
  } catch {
    return;
  }
  if (!isRecord(read) || typeof read.command !== "string" || !read.command) return;
  const args = read.args ?? {};
  // as JSON: what YAML knows besides it (dates, NaN) is no argument
  return isRecord(args)
    ? { command: read.command, args: JSON.parse(JSON.stringify(args)) }
    : undefined;
}

/** The name of the slot that shows a call: the same call, written otherwise, has the same. */
export const slotOf = ({ command, args }: EmbeddedCall): string =>
  `call ${JSON.stringify([command, sorted(args)])}`;

const PICTURES = /\.(?:apng|avif|bmp|gif|ico|jpe?g|jfif|png|svg|tiff?|webp)$/i;

/** The call that shows the file a picture's address names, in the file at `from` (without it, only
 * a whole address names one); undefined for a picture, for the web and for what leaves the project. */
export function fileIn(href: string, from = href): EmbeddedCall | undefined {
  const root = /^resource:\/\/[^/]+/.exec(from)?.[0];
  if (!root) return;
  let own = from.slice(root.length + 1);
  try {
    own = decodeURIComponent(own);
  } catch {
    // a name with a bare "%"
  }
  const path = pathOf(href, own, root);
  // a name without an ending is no file to show
  if (!path || PICTURES.test(path) || !/\.[^./]+$/.test(path)) return;
  const [, rest] = splitHref(href);
  let section = rest.includes("#") ? rest.slice(rest.indexOf("#") + 1) : "";
  try {
    section = decodeURIComponent(section);
  } catch {
    // as it is written
  }
  return {
    command: SHOW_FILE,
    args: { uri: `${root}/${addressOf(path)}`, ...(section ? { section } : {}) },
  };
}

/** A document's properties (`---`, its keys, `---`), and the text after them. */
export function frontMatterOf(text: string): { front: string; body: string } {
  const [all = "", front = ""] =
    /^---[ \t]*\r?\n((?:.*\r?\n)*?)---[ \t]*(?:\r?\n|$)/.exec(text) ?? [];
  // a text between two lines is none: past the comments, properties begin with a key
  const first = front.split("\n").find((line) => line.trim() && !line.startsWith("#")) ?? "";
  return /^[^\s:#-][^:]*:(?:\s|$)/.test(first)
    ? { front: front.trimEnd(), body: text.slice(all.length) }
    : { front: "", body: text };
}

/** The call a code block names: `text` is what is in it, `ended` whether its closing fence is there;
 * without one, more of it is to come. */
export const callOfBlock = (
  language: string | undefined,
  text: string,
  ended: boolean,
): EmbeddedCall | undefined => (ended && isViewBlock(language) ? callIn(text) : undefined);

/** Whether a line closes a code block. */
export const isFence = (line: string): boolean => /^[ \t>]*(?:`{3,}|~{3,})[ \t]*$/.test(line);
