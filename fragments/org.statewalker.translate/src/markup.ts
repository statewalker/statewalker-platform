// The words of a subtitle: its tags (`<i>`, `<v Ann>`) and places (`{\an8}`) become marks.

import type { Marked } from "./marks.js";
import { closer } from "./tags.js";

const DECODED: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  nbsp: "\u00a0",
  lrm: "\u200e",
  rlm: "\u200f",
};

/** `web`: WebVTT, which writes `&`, `<` and `>` as names. */
export function inline(out: Marked, text: string, web: boolean, depth = 0): void {
  const say = (words: string) => {
    if (words)
      out.say(
        web
          ? words.replace(/&(amp|lt|gt|nbsp|lrm|rlm);/g, (_, n: string) => DECODED[n] ?? "")
          : words,
      );
  };
  let at = 0;
  const ends = closer(text);
  const TAG = /<(\/?)([a-z]+(?![a-z])|\d\d:[\d:.]+(?![\d:.]))[^<>]*>|\{\\[^{}]*\}/gi;
  for (let its = TAG.exec(text); its; its = TAG.exec(text)) {
    say(text.slice(at, its.index));
    const [all, last, name] = its;
    at = its.index + all.length;
    const end = name && !last && depth < 8 ? ends(name, at) : -1;
    if (end < 0) out.alone(all);
    else {
      const inner = text.slice(at, end);
      const close = text.slice(end, end + (name as string).length + 3);
      out.pair({ open: all, close, soft: true }, () => inline(out, inner, web, depth + 1));
      at = end + close.length;
      TAG.lastIndex = at;
    }
  }
  say(text.slice(at));
}
