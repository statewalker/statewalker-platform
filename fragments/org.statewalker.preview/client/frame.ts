// What runs in the previewed page, first of all its scripts: it tells the studio's page what the
// previewed one writes to its console, what fails in it and where it is, and does what the studio
// asks: styles replaced in place, the page loaded again where it is. It speaks only to the page
// that frames it (`to`), and does nothing in a tab of its own, where the browser has its own tools.

import { MAX_PAGE_TEXT, type PageControl, type PageStep } from "../src/api.js";
import { chooserScript, elementTold, type ToldElement } from "./choose.js";
import { controlsTold, userScript } from "./use.js";

/** Where the script is served, on the session's origin: no file of the output has this name. */
export const FRAME_SCRIPT = "/_preview/frame.js";

/** What a previewed page tells. */
export type FrameMessage =
  /** Its document starts: what was told before is of the one before. */
  | { kind: "start"; path: string }
  | { kind: "path"; path: string }
  | { kind: "log"; level: LogLevel; text: string; at?: string }
  /** A line with a breakpoint was reached. */
  | { kind: "reached"; at: string }
  /** While its elements are chosen: what the keys are at, one that is chosen, and that Escape ended
   * it. */
  | { kind: "at" | "chosen"; element: ToldElement }
  | { kind: "unchoosing" }
  /** What it shows, for the request `id`: `busy` when it still changed. */
  | {
      kind: "page";
      id: string;
      title: string;
      text: string;
      cut?: true;
      busy?: true;
      /** What can be used on it. */
      controls: PageControl[];
    }
  /** The step of the request `id` is done, or why it can't be. */
  | { kind: "acted"; id: string; problem?: string };
const LEVELS = ["debug", "log", "info", "warn", "error"] as const;
export type LogLevel = (typeof LEVELS)[number];
/** At most this long is what a page tells in one message. */
const MAX_TEXT = 10_000;
const isText = (value: unknown): value is string =>
  typeof value === "string" && value.length <= MAX_TEXT;

/** What the studio asks of it. */
export type FrameRequest =
  | { do: "read"; id: string }
  | { do: "act"; id: string; step: PageStep }
  | { do: "choose"; on: boolean }
  | { do: "reload" }
  | { do: "styles" }
  | { do: "go"; path: string };

/** The key both kinds of messages are under. */
export const MESSAGE = "statewalker.preview";

/** What `event` tells, when it is of the previewed page in `frame`, at its own origin. */
export function told(
  event: Pick<MessageEvent, "data" | "origin" | "source">,
  frame: Window | null | undefined,
  origin: string,
): FrameMessage | undefined {
  if (!frame || event.source !== frame || event.origin !== origin) return undefined;
  const message = (event.data as Record<string, unknown> | null)?.[MESSAGE];
  if (!message || typeof message !== "object") return undefined;
  // the page may post what it likes: only what our script tells is taken
  const { kind, path, level, text, at, id, title, cut, busy, controls, problem } =
    message as Record<string, unknown>;
  if ((kind === "start" || kind === "path") && isText(path)) return { kind, path };
  if (kind === "reached" && isText(at)) return { kind, at };
  if (kind === "unchoosing") return { kind };
  if (kind === "at" || kind === "chosen") {
    const element = elementTold((message as { element?: unknown }).element);
    return element && { kind, element };
  }
  if (kind === "page" && isText(id) && isText(title) && typeof text === "string")
    return {
      kind,
      id,
      title,
      text: text.slice(0, MAX_PAGE_TEXT),
      ...(cut === true || text.length > MAX_PAGE_TEXT ? { cut: true } : {}),
      ...(busy === true ? { busy: true } : {}),
      controls: controlsTold(controls),
    };
  if (kind === "acted" && isText(id))
    return { kind, id, ...(isText(problem) && problem ? { problem } : {}) };
  if (kind === "log" && isText(text) && LEVELS.includes(level as LogLevel))
    return { kind, level: level as LogLevel, text, ...(isText(at) ? { at } : {}) };
  return undefined;
}

/** `html` with the script first in its head, before any of its own. */
export function withFrameScript(html: string): string {
  const script = `<script src="${FRAME_SCRIPT}"></script>`;
  for (const start of [/<head(\s[^>]*)?>/i, /<html(\s[^>]*)?>/i, /<!doctype[^>]*>/i]) {
    const found = start.exec(html);
    if (found) {
      const at = found.index + found[0].length;
      return html.slice(0, at) + script + html.slice(at);
    }
  }
  return script + html;
}

/** The script, for a page framed by `to` (an origin). */
export const frameScript = (to: string): string => `(() => {
  if (parent === self) return;
  const KEY = ${JSON.stringify(MESSAGE)};
  const tell = (message) => parent.postMessage({ [KEY]: message }, ${JSON.stringify(to)});
  const here = () => location.pathname + location.search + location.hash;
  tell({ kind: "start", path: here() });

  // ---- its console and its errors
  const text = (value, depth = 0) => {
    if (typeof value === "string") return depth ? JSON.stringify(value) : value;
    if (typeof value === "function") return "ƒ " + (value.name || "()");
    if (value === null || typeof value !== "object") return typeof value === "bigint" ? value + "n" : String(value);
    if (value instanceof Error) return String(value);
    if (value instanceof Element) return "<" + value.tagName.toLowerCase() + (value.id ? "#" + value.id : "") + ">";
    if (depth > 2) return Array.isArray(value) ? "[…]" : "{…}";
    const more = (list, of) => list.slice(0, 50).map(of).join(", ") + (list.length > 50 ? ", …" : "");
    try {
      if (Array.isArray(value)) return "[" + more(value, (v) => text(v, depth + 1)) + "]";
      if (value instanceof Map) return "Map {" + more([...value], ([k, v]) => text(k, depth + 1) + " => " + text(v, depth + 1)) + "}";
      if (value instanceof Set) return "Set {" + more([...value], (v) => text(v, depth + 1)) + "}";
      if (value instanceof Date) return value.toISOString();
      const name = value.constructor && value.constructor !== Object ? value.constructor.name + " " : "";
      return name + "{" + more(Object.entries(value), ([k, v]) => k + ": " + text(v, depth + 1)) + "}";
    } catch {
      return Object.prototype.toString.call(value);
    }
  };
  // the first place of a stack in the page's own files
  const place = (stack) => {
    for (const [at] of String(stack || "").matchAll(/https?:\\/\\/[^\\s()]+:\\d+:\\d+/g))
      if (at.startsWith(location.origin + "/") && !at.includes(${JSON.stringify(FRAME_SCRIPT)})) return at;
    return undefined;
  };
  const log = (level, values, at) => tell({ kind: "log", level, text: values.map((v) => text(v)).join(" ").slice(0, 10000), at });
  for (const level of ["debug", "log", "info", "warn", "error"]) {
    const own = console[level];
    console[level] = (...values) => {
      own.apply(console, values);
      const error = values.find((v) => v instanceof Error);
      log(level, values, (error && place(error.stack)) || place(new Error().stack));
    };
  }
  // styles were asked for before the build had written them
  let unstyled = false;
  addEventListener("error", (e) => {
    const from = e.target;
    if (from instanceof Element) {
      const url = from.src || from.href;
      if (from.relList && from.relList.contains("stylesheet")) unstyled = true;
      if (url) log("error", ["Not loaded: " + (url.startsWith(location.origin) ? url.slice(location.origin.length) : url)]);
      return;
    }
    log("error", [e.error ? "Uncaught " + text(e.error) : e.message], (e.error && place(e.error.stack)) || (e.filename ? e.filename + ":" + e.lineno + ":" + e.colno : undefined));
  }, true);
  addEventListener("unhandledrejection", (e) => log("error", ["Uncaught (in promise) " + text(e.reason)], place(e.reason && e.reason.stack)));
  addEventListener("statewalker-reached", (e) => tell({ kind: "reached", at: String(e.detail) }));

  // ---- where it is
  const moved = () => tell({ kind: "path", path: here() });
  for (const name of ["pushState", "replaceState"]) {
    const own = history[name];
    history[name] = function (...args) {
      own.apply(this, args);
      moved();
    };
  }
  addEventListener("popstate", moved);
  addEventListener("hashchange", moved);

  // ---- what it shows, once it is loaded and still for a moment: its scripts draw after they ran
  const QUIET = 400, LONGEST = 5000;
  // on its way to another page, which tells for itself; (what is only downloaded leaves it here)
  let left = -Infinity;
  addEventListener("beforeunload", () => { left = Date.now(); });
  const read = (id) => {
    const from = Date.now();
    let moved = from;
    const watch = new MutationObserver(() => { moved = Date.now(); });
    watch.observe(document.documentElement, { subtree: true, childList: true, characterData: true });
    const look = () => {
      const now = Date.now();
      const busy = document.readyState !== "complete" || now - moved < QUIET || now - left < LONGEST - 1000;
      if (busy && now - from < LONGEST) return setTimeout(look, 100);
      watch.disconnect();
      const shown = document.body ? document.body.innerText : "";
      tell({ kind: "page", id, title: document.title.slice(0, 1000), text: shown.slice(0, ${MAX_PAGE_TEXT}), cut: shown.length > ${MAX_PAGE_TEXT}, busy, controls: controls() });
    };
    setTimeout(look, 100);
  };

${chooserScript}
${userScript}
  // ---- what the studio asks
  addEventListener("message", (e) => {
    if (e.source !== parent || e.origin !== ${JSON.stringify(to)}) return;
    const asked = e.data && e.data[KEY];
    if (!asked) return;
    if (asked.do === "read") read(asked.id);
    if (asked.do === "act") take(asked.id, asked.step);
    if (asked.do === "choose") choose(asked.on === true);
    if (asked.do === "reload") location.reload();
    if (asked.do === "go") {
      const url = new URL(asked.path, location.origin);
      if (url.origin === location.origin) location.assign(url);
    }
    // (loaded again, it no longer says that they are missing)
    if (asked.do === "styles" && unstyled) location.reload();
    else if (asked.do === "styles")
      for (const old of document.querySelectorAll('link[rel~="stylesheet"][href]')) {
        const url = new URL(old.href);
        if (url.origin !== location.origin) continue;
        url.searchParams.set("_preview", Date.now().toString(36));
        const next = old.cloneNode();
        next.href = url.href;
        // the old one stays until the new one is there: no moment without styles
        next.onload = next.onerror = () => old.remove();
        old.after(next);
      }
  });
})();
`;
