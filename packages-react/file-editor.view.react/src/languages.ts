// Which language a file is edited as: from its extension first, then its MIME type. Pure, so the
// status bar's language name and the syntax mode agree, and it is tested without a browser.

/** A language the editor knows: its id (picks the CodeMirror mode) and the name the status bar shows. */
export interface EditorLanguage {
  readonly id:
    | "plaintext"
    | "markdown"
    | "javascript"
    | "typescript"
    | "json"
    | "css"
    | "html"
    | "xml";
  readonly name: string;
}

const LANGUAGES: Record<EditorLanguage["id"], string> = {
  plaintext: "Plain Text",
  markdown: "Markdown",
  javascript: "JavaScript",
  typescript: "TypeScript",
  json: "JSON",
  css: "CSS",
  html: "HTML",
  xml: "XML",
};

const BY_EXTENSION: Record<string, EditorLanguage["id"]> = {
  md: "markdown",
  markdown: "markdown",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  jsx: "javascript",
  ts: "typescript",
  mts: "typescript",
  cts: "typescript",
  tsx: "typescript",
  json: "json",
  jsonc: "json",
  css: "css",
  html: "html",
  htm: "html",
  svg: "xml",
  xml: "xml",
};

const BY_MIME: Record<string, EditorLanguage["id"]> = {
  "text/markdown": "markdown",
  "text/javascript": "javascript",
  "application/javascript": "javascript",
  "text/typescript": "typescript",
  "application/typescript": "typescript",
  "application/json": "json",
  "text/css": "css",
  "text/html": "html",
  "image/svg+xml": "xml",
  "application/xml": "xml",
  "text/xml": "xml",
};

/** The last path segment of a `file:///…` URI (or a path), decoded. */
export function basename(uri: string): string {
  const path = uri.replace(/[?#].*$/, "").replace(/\/+$/, "");
  const name = path.slice(path.lastIndexOf("/") + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

/** The language of `uri`: its extension wins, then `mimeType`, then plain text. */
export function languageOf(uri: string, mimeType?: string): EditorLanguage {
  const name = basename(uri);
  const dot = name.lastIndexOf(".");
  const extension = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
  const mime = mimeType?.split(";")[0]?.trim().toLowerCase();
  const id = BY_EXTENSION[extension] ?? (mime ? BY_MIME[mime] : undefined) ?? "plaintext";
  return { id, name: LANGUAGES[id] };
}
