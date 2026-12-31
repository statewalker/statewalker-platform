// COPIED from statewalker-platform apps/files fragments/org.statewalker.markdown/client/render.ts, for
// resource:// URIs instead of file:// ones.
//
// Markdown → HTML for the preview, with `marked`. File content is data, never code: raw HTML is
// shown as text, and links and images keep only safe URLs (http, https, mailto, fragments and
// paths relative to the document). Relative links and images are resolved against the document's
// URI and marked with data attributes, so the preview opens them through the runtime
// (and loads images through its `read`) instead of letting the browser follow a file:// URL.
import { headingAt, sectionIn } from "@statewalker/system.files/addresses";
import { isCell } from "@statewalker/system.files/cells";
import { isDiagram } from "@statewalker/system.files/diagrams";
import {
  callOfBlock,
  type EmbeddedCall,
  fileIn,
  frontMatterOf,
  isFence,
  slotOf,
} from "@statewalker/system.files/embeds";
import { Lexer, Marked, type Tokens, type TokensList } from "marked";

const ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** A quote that is a special block: its kind alone on its first line, and what follows. */
const SPECIAL = /^\[!([\w-]+)\][ \t]*(?:\n([\s\S]*))?$/;
/** The kinds that have a look of their own; another (`[!INFO]`) looks as a note. */
const TONES = new Set(["note", "tip", "important", "warning", "caution"]);

/** Where a link or image points, once judged. */
export type Target =
  | { readonly kind: "external"; readonly href: string }
  | { readonly kind: "anchor"; readonly href: string }
  | { readonly kind: "file"; readonly uri: string; readonly section?: string }
  | { readonly kind: "unsafe" };

/** Judge `href` from a document at `baseUri` (a `resource://…` URI). */
export function resolveTarget(href: string, baseUri: string | undefined): Target {
  const trimmed = href.trim();
  if (trimmed === "") return { kind: "unsafe" };
  if (trimmed.startsWith("#")) return { kind: "anchor", href: trimmed };
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(trimmed)?.[1]?.toLowerCase();
  if (scheme === "http" || scheme === "https" || scheme === "mailto")
    return { kind: "external", href: trimmed };
  if (scheme !== undefined) {
    if (scheme !== "resource") return { kind: "unsafe" };
    const section = sectionIn(trimmed);
    return { kind: "file", uri: trimmed.replace(/#.*$/s, ""), ...(section ? { section } : {}) };
  }
  if (!baseUri) return { kind: "unsafe" };
  try {
    const url = new URL(trimmed, baseUri);
    if (url.protocol !== "resource:") return { kind: "unsafe" };
    url.hash = "";
    url.search = "";
    const section = sectionIn(trimmed);
    return { kind: "file", uri: url.href, ...(section ? { section } : {}) };
  } catch {
    return { kind: "unsafe" };
  }
}

const attr = (name: string, value: string | null | undefined) =>
  value ? ` ${name}="${escapeHtml(value)}"` : "";

/** Where the page draws a call the text names, and what stands there where it can't. */
const embed = (call: EmbeddedCall, instead: string) =>
  `<span class="block"${attr("data-embed-slot", slotOf(call))}>${instead}</span>`;

/** A renderer of Markdown for a document at `baseUri`; its properties are shown as they are.
 * `embeds`: the calls it names (`view` blocks, pictures that are files) are places the page fills
 * (`InstanceContext.embed`, `ViewSlot.call`). `remote: false`: pictures of other sites are links,
 * for loading one tells its site that the text was read, and what its address says. `cells`: each
 * live cell is a place too (`data-cell`), its code there until it is filled. `diagrams`: so is each
 * Mermaid diagram (`data-diagram`). */
export function createRenderer(
  baseUri: string | undefined,
  {
    embeds = false,
    remote = true,
    cells = false,
    diagrams = false,
  }: { embeds?: boolean; remote?: boolean; cells?: boolean; diagrams?: boolean } = {},
): (text: string) => string {
  /** The addresses that the document gives for its links by name (`[plan]: plan.md`). */
  let links: TokensList["links"] = {};
  const marked = new Marked({
    hooks: {
      processAllTokens(tokens) {
        links = (tokens as TokensList).links ?? {};
        return tokens;
      },
    },
    gfm: true,
    breaks: false,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag): string {
        return escapeHtml(text);
      },
      code(token: Tokens.Code): string | false {
        const call = embeds
          ? callOfBlock(
              token.lang,
              token.text,
              isFence(token.raw.trimEnd().split("\n").at(-1) ?? ""),
            )
          : undefined;
        if (call) return embed(call, `<code>${escapeHtml(token.text)}</code>`);
        const place =
          cells && isCell(token.lang)
            ? "data-cell"
            : diagrams && isDiagram(token.lang)
              ? "data-diagram"
              : undefined;
        return place
          ? `<div ${place}><pre><code>${escapeHtml(token.text)}\n</code></pre></div>\n`
          : false;
      },
      blockquote(token: Tokens.Blockquote): string | false {
        const [, said = "", rest = ""] = SPECIAL.exec(token.text) ?? [];
        if (!said) return false;
        const tone = TONES.has(said.toLowerCase()) ? said.toLowerCase() : "note";
        const lexer = new Lexer(marked.defaults);
        Object.assign(lexer.tokens.links, links);
        const title = said.charAt(0).toUpperCase() + said.slice(1).toLowerCase();
        return `<div class="sw-callout" data-tone="${tone}"><p class="sw-callout-title">${escapeHtml(title)}</p>\n${this.parser.parse(lexer.lex(rest))}</div>\n`;
      },
      link(token: Tokens.Link): string {
        const inner = this.parser.parseInline(token.tokens);
        const target = resolveTarget(token.href, baseUri);
        const title = attr("title", token.title);
        switch (target.kind) {
          case "external":
            return `<a${attr("href", target.href)}${title} target="_blank" rel="noopener noreferrer">${inner}</a>`;
          case "anchor":
            return `<a${attr("href", target.href)}${title}>${inner}</a>`;
          case "file":
            return `<a href="#"${attr("data-file-uri", target.uri)}${attr("data-file-section", target.section)}${title}>${inner}</a>`;
          default:
            return `<span>${inner}</span>`;
        }
      },
      image(token: Tokens.Image): string {
        const file = embeds ? fileIn(token.href, baseUri) : undefined;
        if (file) return embed(file, escapeHtml(token.text || token.href));
        const target = resolveTarget(token.href, baseUri);
        const alt = attr("alt", token.text);
        const title = attr("title", token.title);
        if (target.kind === "external" && !target.href.startsWith("mailto:") && !remote)
          return `<a${attr("href", target.href)}${title} target="_blank" rel="noopener noreferrer">${escapeHtml(token.text || target.href)}</a>`;
        if (target.kind === "external" && !target.href.startsWith("mailto:"))
          return `<img${attr("src", target.href)}${alt}${title} loading="lazy" referrerpolicy="no-referrer">`;
        // where nothing reads the files of a text (it has no address), a link opens one
        if (target.kind === "file" && !baseUri)
          return `<a href="#"${attr("data-file-uri", target.uri)}${title}>${escapeHtml(token.text || target.uri)}</a>`;
        if (target.kind === "file")
          return `<img${attr("data-file-src", target.uri)}${alt}${title}>`;
        return escapeHtml(token.text);
      },
    },
  });
  return (text) => {
    const { front, body } = frontMatterOf(text);
    const shown = front && `<pre data-front-matter><code>${escapeHtml(front)}</code></pre>\n`;
    return shown + marked.parse(body, { async: false });
  };
}

/** The source of each heading of the document itself ("The [plan](plan.md)"), in its order. */
export const headingSources = (text: string): string[] =>
  new Marked({ gfm: true })
    .lexer(frontMatterOf(text).body)
    .flatMap((token) => (token.type === "heading" ? [(token as Tokens.Heading).text] : []));

/** The places of the calls in what `createRenderer` drew (`embeds`), each filled by `embed` until
 * the function it gives is called. A text drawn anew keeps the places it had, as they are. */
export function placesOf(embed: (place: HTMLElement, slot: string) => () => void) {
  let places = new Map<string, { at: HTMLElement; stop: () => void }[]>();
  const stop = (all: typeof places) => {
    for (const place of [...all.values()].flat()) place.stop();
  };
  return {
    /** After `element`'s HTML was set. */
    drawn(element: HTMLElement) {
      const before = places;
      places = new Map();
      // the text's own: a view shown in it may show another text
      const all = [...element.querySelectorAll<HTMLElement>("[data-embed-slot]")].filter((at) => {
        const around = at.parentElement?.closest("[data-embed-slot]");
        return !around || !element.contains(around);
      });
      const there = new Set(all);
      for (const at of all) {
        const slot = at.dataset.embedSlot ?? "";
        // one still in the text stays where it is: moved, its frames would load again
        const known = before.get(slot) ?? [];
        const own = known.findIndex((place) => place.at === at);
        const free = own < 0 ? known.findIndex((place) => !there.has(place.at)) : own;
        const kept = free < 0 ? undefined : known.splice(free, 1)[0];
        if (kept && kept.at !== at) at.replaceWith(kept.at);
        const place = kept ?? { at, stop: embed(at, slot) };
        places.set(slot, [...(places.get(slot) ?? []), place]);
      }
      stop(before);
    },
    dispose: () => stop(places),
  };
}

/** The part of a text under the heading of the section `key`, with it, to the next heading as high;
 * undefined when it has none. */
export function sectionOf(text: string, key: string): string | undefined {
  const tokens = new Marked({ gfm: true }).lexer(frontMatterOf(text).body);
  const headings = tokens.filter((token): token is Tokens.Heading => token.type === "heading");
  const first =
    headings[
      headingAt(
        key.toLowerCase(),
        headings.map((h) => h.text),
      )
    ];
  if (!first) return;
  const from = tokens.indexOf(first);
  const to = tokens.findIndex(
    (token, i) => i > from && token.type === "heading" && token.depth <= first.depth,
  );
  return tokens
    .slice(from, to < 0 ? undefined : to)
    .map(({ raw }) => raw)
    .join("");
}
