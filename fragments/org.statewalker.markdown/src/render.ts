// COPIED from statewalker-platform apps/files fragments/org.statewalker.markdown/client/render.ts, for
// resource:// URIs instead of file:// ones.
//
// Markdown → HTML for the preview, with `marked`. File content is data, never code: raw HTML is
// shown as text, and links and images keep only safe URLs (http, https, mailto, fragments and
// paths relative to the document). Relative links and images are resolved against the document's
// URI and marked with data attributes, so the preview opens them through the runtime
// (and loads images through its `read`) instead of letting the browser follow a file:// URL.
import { Marked, type Tokens } from "marked";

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

/** Where a link or image points, once judged. */
export type Target =
  | { readonly kind: "external"; readonly href: string }
  | { readonly kind: "anchor"; readonly href: string }
  | { readonly kind: "file"; readonly uri: string }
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
    return scheme === "resource" ? { kind: "file", uri: trimmed } : { kind: "unsafe" };
  }
  if (!baseUri) return { kind: "unsafe" };
  try {
    const url = new URL(trimmed, baseUri);
    if (url.protocol !== "resource:") return { kind: "unsafe" };
    url.hash = "";
    url.search = "";
    return { kind: "file", uri: url.href };
  } catch {
    return { kind: "unsafe" };
  }
}

const attr = (name: string, value: string | null | undefined) =>
  value ? ` ${name}="${escapeHtml(value)}"` : "";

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

/** A renderer of Markdown for a document at `baseUri`; its properties are shown as they are. */
export function createRenderer(baseUri: string | undefined): (text: string) => string {
  const marked = new Marked({
    gfm: true,
    breaks: false,
    renderer: {
      html({ text }: Tokens.HTML | Tokens.Tag): string {
        return escapeHtml(text);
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
            return `<a href="#"${attr("data-file-uri", target.uri)}${title}>${inner}</a>`;
          default:
            return `<span>${inner}</span>`;
        }
      },
      image(token: Tokens.Image): string {
        const target = resolveTarget(token.href, baseUri);
        const alt = attr("alt", token.text);
        const title = attr("title", token.title);
        if (target.kind === "external" && !target.href.startsWith("mailto:"))
          return `<img${attr("src", target.href)}${alt}${title} loading="lazy" referrerpolicy="no-referrer">`;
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
