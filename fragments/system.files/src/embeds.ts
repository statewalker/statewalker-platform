// What a Markdown text shows of other views: a ```` ```view ```` block names a command and its
// arguments, a picture's address that is a file but no picture (`![Costs](roof.md#costs)`,
// `![](plan.pdf)`) names that file. Each is a call, and each call a slot of the view that shows the
// text (`ViewSlot.call`): the runtime lists them from the text it has, the page finds the same
// names in the text it draws, so a page never says what is run.

import type { ViewSlot } from "@statewalker/core.sdk/views";
import { parse } from "yaml";
import { addressOf, pathOf, splitHref } from "./addresses.js";

/** The language of a block that shows a view. */
export const VIEW_BLOCK = "view";
/** The command that shows a file in a slot (`ShowFile`). */
export const SHOW_FILE = "system.files/show-file";
/** The longest block read, in characters. */
const MAX_BLOCK = 4096;
/** The most calls read in a text: more are never shown at once. */
const MAX_CALLS = 200;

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

/** The call that shows the file a picture's address names, in the file at `from`; undefined for a
 * picture, for the web and for what leaves the project. */
export function fileIn(href: string, from: string): EmbeddedCall | undefined {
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

/** The addresses of a line's pictures, as they are written. */
const IMAGE = /!\[(?:[^\]\\\n]|\\.){0,300}\]\(\s*(<[^>\n]*>|(?:[^\s()\\]|\\.|\([^\s()]*\))+)/g;
/** What stands before a block's fence: a quote's marks, a list's. */
const FENCE = /^((?:[ \t]*(?:>|[-*+][ \t]|\d{1,9}[.)][ \t]))*[ \t]*)(`{3,}|~{3,})(.*)$/;

/** The calls a Markdown text names, in its order; `from` is the file it is in, which its pictures'
 * addresses are read from. It may name more than the page draws (a picture inside a code block),
 * which only leaves a slot empty. A block with no end names none: more of it is to come. */
export function callsIn(text: string, from?: string): EmbeddedCall[] {
  const found: EmbeddedCall[] = [];
  const add = (call: EmbeddedCall | undefined) => {
    if (call && found.length < MAX_CALLS) found.push(call);
  };
  let block: { indent: number; fence: string; lines?: string[] } | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (block) {
      const inside = line.slice(Math.min(block.indent, line.search(/[^\s>]|$/)));
      const end = /^\s{0,3}(`{3,}|~{3,})\s*$/.exec(inside)?.[1];
      if (end?.startsWith(block.fence)) {
        if (block.lines) add(callIn(block.lines.join("\n")));
        block = undefined;
      } else block.lines?.push(inside);
      continue;
    }
    const [, before = "", fence, info = ""] = FENCE.exec(line) ?? [];
    if (fence && !(fence.startsWith("`") && info.includes("`"))) {
      block = { indent: before.length, fence, ...(isViewBlock(info) ? { lines: [] } : {}) };
      continue;
    }
    if (from && line.includes("!["))
      for (const [, href = ""] of line.matchAll(IMAGE))
        add(fileIn(href.replace(/^<|>$/g, "").replace(/\\([!-/:-@[-`{-~])/g, "$1"), from));
  }
  return found;
}

/** The slots of a view that shows the Markdown `text` (`ViewType.slots`): one for each call. */
export const slotsIn = (text: string, from?: string): Record<string, ViewSlot> =>
  Object.fromEntries(callsIn(text, from).map((call) => [slotOf(call), { call }]));
