// The calls a Markdown text names (embeds.ts), found on the runtime: with `markdown-it`, which takes
// no longer than a text is long, whoever wrote it.

import type { ViewSlot } from "@statewalker/core.sdk/views";
import MarkdownIt from "markdown-it";
import {
  callOfBlock,
  type EmbeddedCall,
  fileIn,
  frontMatterOf,
  isFence,
  slotOf,
} from "./embeds.js";

/** The most calls read in a text: more are never shown at once. */
const MAX_CALLS = 200;
/** The longest text whose calls are read, in characters. */
const MAX_TEXT = 256 * 1024;

const markdown = new MarkdownIt();
// addresses as they are written: they are read here, not followed
markdown.normalizeLink = (href) => href;

/** The calls a Markdown text names, in its order; `from` is the file it is in, which its pictures'
 * addresses are read from. */
export function callsIn(text: string, from?: string): EmbeddedCall[] {
  if (text.length > MAX_TEXT || !/!\[|(?:`{3}|~{3})[ \t]*view/.test(text)) return [];
  const { body } = frontMatterOf(text);
  const lines = body.split(/\r?\n/);
  const found: EmbeddedCall[] = [];
  const add = (call: EmbeddedCall | undefined) => {
    if (call && found.length < MAX_CALLS) found.push(call);
  };
  type Tokens = ReturnType<typeof markdown.parse>;
  const read = (tokens: Tokens) => {
    for (const token of tokens) {
      if (token.type === "fence") {
        const [start = 0, end = 0] = token.map ?? [];
        const ended = end - 1 > start && isFence(lines[end - 1] ?? "");
        add(callOfBlock(token.info, token.content, ended));
      } else if (token.type === "image") add(fileIn(String(token.attrGet("src") ?? ""), from));
      else if (token.children) read(token.children);
    }
  };
  read(markdown.parse(body, {}));
  return found;
}

/** The slots of a view that shows the Markdown `text` (`ViewType.slots`): one for each call. The
 * runtime asks for them often, of the same few texts. */
export function slotsIn(text: string, from?: string): Readonly<Record<string, ViewSlot>> {
  const key = `${from ?? ""}\n${text}`;
  const slots =
    read.get(key) ??
    Object.fromEntries(callsIn(text, from).map((call) => [slotOf(call), { call }]));
  read.delete(key);
  read.set(key, slots);
  if (read.size > MAX_READ) read.delete(read.keys().next().value as string);
  return slots;
}
const read = new Map<string, Readonly<Record<string, ViewSlot>>>();
const MAX_READ = 50;
