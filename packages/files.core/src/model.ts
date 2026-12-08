// The files fragment's pure parts, tested in Node (tests/files-model.test.ts): file URIs and the
// paths they name in the composite FilesApi, MIME types by name (the built-ins and the
// `file-types` point), the editors a file opens in (the `editors` point, by MIME type and
// priority), free names for new entries and copies, and the explorer's sort order.

/** A mount: a storage shown as a root folder of the explorer, `file:///<id>/`. */
export interface MountInfo {
  readonly id: string;
  readonly title: string;
  /** What keeps it: `opfs` (the browser's private storage), `memory`, or a contributed one (`s3`). */
  readonly backend: string;
  /** A workbench icon name for its root (contributed mounts). */
  readonly icon?: string;
  /** `unavailable`: listed, but holding nothing until it is ready (contributed mounts). */
  readonly status: "ready" | "unavailable";
  /** Why it is unavailable, in the interface language. */
  readonly reason?: string;
  /** The fragment that contributed it (`mount-types`); none for the built-in mounts. */
  readonly contributor?: string;
}

/** An entry as the explorer and the commands describe it. */
export interface EntryInfo {
  readonly uri: string;
  readonly name: string;
  readonly kind: "file" | "directory";
  readonly size: number;
  readonly mtime: number;
  readonly mimeType?: string;
}

/** A `file-types` extension's data. */
export interface FileTypeData {
  readonly mimeType: string;
  readonly extensions?: readonly string[];
  readonly filenames?: readonly string[];
  readonly title?: string;
  readonly binary?: boolean;
}

/** An `editors` extension's data. */
export interface EditorData {
  readonly id: string;
  readonly title: string;
  readonly view: string;
  readonly mimeTypes: readonly string[];
  readonly extensions?: readonly string[];
  readonly priority?: number;
}

/** Why a URI or a name was refused: `key` names the text, `params` fill it. */
export class FilesError extends Error {
  override readonly name = "FilesError";
  constructor(
    message: string,
    readonly key?: string,
    readonly params: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
  }
}

/** Gives the text of `key` with `params` in the interface language, `english` by default. */
export type FilesErrorText = (
  key: string,
  params: Readonly<Record<string, unknown>>,
  english: string,
) => string;

/** English, `{name}` placeholders filled. */
const englishText: FilesErrorText = (_key, params, english) =>
  english.replace(/\{([\w.-]+)\}/g, (whole, name: string) =>
    name in params ? String(params[name]) : whole,
  );
let errorText: FilesErrorText = englishText;

/**
 * Where `FilesError` messages take their text: the files fragment passes its translations
 * (`errors.<key>`), so refusals read in the interface language. English when none is given.
 */
export function setFilesErrorText(text: FilesErrorText | undefined): void {
  errorText = text ?? englishText;
}

/** A `FilesError` whose message is the text `errors.<key>`, as `setFilesErrorText` gives it. */
export function filesError(
  key: string,
  params: Readonly<Record<string, unknown>>,
  english: string,
): FilesError {
  return new FilesError(errorText(`errors.${key}`, params, english), key, params);
}

const SCHEME = "file://";

/** The composite path a `file:///<mount>/<path>` URI names (`/<mount>/<path>`), `/` for `file:///`. */
export function pathOf(uri: string): string {
  if (!uri.startsWith(`${SCHEME}/`))
    throw filesError("not-a-uri", { uri }, "not a file URI: {uri}");
  const raw = uri.slice(SCHEME.length).split(/[?#]/)[0] ?? "/";
  const segments = raw.split("/").filter((s) => s !== "");
  const decoded = segments.map((s) => {
    let name: string;
    try {
      name = decodeURIComponent(s);
    } catch {
      throw filesError("not-a-uri", { uri }, "not a file URI: {uri}");
    }
    if (name === "." || name === ".." || name.includes("/"))
      throw filesError("not-a-uri", { uri }, "not a file URI: {uri}");
    return name;
  });
  return `/${decoded.join("/")}`;
}

/** The URI of a composite path (`/browser/a b.md` → `file:///browser/a%20b.md`). */
export function uriOf(path: string): string {
  const segments = path.split("/").filter((s) => s !== "");
  return `${SCHEME}/${segments.map(encodeURIComponent).join("/")}`;
}

/** A user's input as a URI: a `file:///` URI as it is, a path made one. */
export function toUri(input: string): string {
  const text = input.trim();
  if (text.startsWith(SCHEME)) return uriOf(pathOf(text));
  return uriOf(text.startsWith("/") ? text : `/${text}`);
}

/** The last segment of a URI's path; "" for `file:///`. */
export function basenameOf(uri: string): string {
  const path = pathOf(uri);
  return path.slice(path.lastIndexOf("/") + 1);
}

/** The URI of the folder holding `uri`; `file:///` for a mount root. */
export function parentOf(uri: string): string {
  const path = pathOf(uri);
  return uriOf(path.slice(0, path.lastIndexOf("/")));
}

/** `child` inside the folder `uri`. */
export function childOf(uri: string, child: string): string {
  return uriOf(`${pathOf(uri)}/${child}`);
}

/** The mount a URI is in (its first segment), or undefined for `file:///`. */
export function mountOf(uri: string): string | undefined {
  return pathOf(uri).split("/")[1] || undefined;
}

/** Whether `uri` is a mount's root (`file:///browser`). */
export function isMountRoot(uri: string): boolean {
  return pathOf(uri).split("/").length === 2 && mountOf(uri) !== undefined;
}

/** Whether `uri` is `ancestor` or inside it. */
export function isWithin(uri: string, ancestor: string): boolean {
  const path = pathOf(uri);
  const base = pathOf(ancestor);
  return path === base || path.startsWith(base === "/" ? "/" : `${base}/`);
}

/** `uri` with the prefix `from` replaced by `to` (an entry inside a moved folder). */
export function rebase(uri: string, from: string, to: string): string {
  const path = pathOf(uri);
  const base = pathOf(from);
  if (path !== base && !path.startsWith(`${base}/`)) return uri;
  return uriOf(pathOf(to) + path.slice(base.length));
}

/** A name a user may give an entry: no separator, not `.`/`..`, not empty. */
export function checkName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === "" || trimmed === "." || trimmed === "..")
    throw filesError("name-required", {}, "A name is required.");
  if (/[/\\]/.test(trimmed))
    throw filesError("name-separator", { name: trimmed }, '"{name}" may not contain / or \\.');
  return trimmed;
}

/** A file name's extension, lower case, with its dot (`.md`); "" without one. */
export function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

/** The built-in file types (the `file-types` point adds to and overrides them). */
export const BUILTIN_FILE_TYPES: readonly FileTypeData[] = [
  { mimeType: "text/markdown", extensions: [".md", ".markdown"], title: "Markdown" },
  { mimeType: "text/plain", extensions: [".txt", ".text", ".log"], title: "Plain Text" },
  { mimeType: "text/typescript", extensions: [".ts", ".tsx", ".mts", ".cts"], title: "TypeScript" },
  { mimeType: "text/javascript", extensions: [".js", ".jsx", ".mjs", ".cjs"], title: "JavaScript" },
  { mimeType: "application/json", extensions: [".json", ".jsonc"], title: "JSON" },
  { mimeType: "text/css", extensions: [".css"], title: "CSS" },
  { mimeType: "text/html", extensions: [".html", ".htm"], title: "HTML" },
  { mimeType: "image/svg+xml", extensions: [".svg"], title: "SVG" },
  { mimeType: "image/png", extensions: [".png"], title: "PNG", binary: true },
  { mimeType: "image/jpeg", extensions: [".jpg", ".jpeg"], title: "JPEG", binary: true },
  { mimeType: "image/gif", extensions: [".gif"], title: "GIF", binary: true },
  { mimeType: "image/webp", extensions: [".webp"], title: "WebP", binary: true },
  { mimeType: "application/pdf", extensions: [".pdf"], title: "PDF", binary: true },
];

/** A name's file type: an exact file name first, then the extension; later types win. */
export function fileTypeOf(
  name: string,
  contributed: readonly FileTypeData[] = [],
): FileTypeData | undefined {
  const types = [...BUILTIN_FILE_TYPES, ...contributed];
  for (let i = types.length - 1; i >= 0; i--)
    if (types[i]?.filenames?.includes(name)) return types[i];
  const ext = extensionOf(name);
  if (!ext) return undefined;
  for (let i = types.length - 1; i >= 0; i--)
    if (types[i]?.extensions?.includes(ext)) return types[i];
  return undefined;
}

/** A name's MIME type; `application/octet-stream` when no type knows it. */
export function mimeTypeOf(name: string, contributed: readonly FileTypeData[] = []): string {
  return fileTypeOf(name, contributed)?.mimeType ?? "application/octet-stream";
}

/** Whether a MIME type is text (decoded as UTF-8 by `read`'s default). */
export function isTextType(mimeType: string, contributed: readonly FileTypeData[] = []): boolean {
  const type = [...BUILTIN_FILE_TYPES, ...contributed].findLast((t) => t.mimeType === mimeType);
  if (type?.binary !== undefined) return !type.binary;
  return (
    mimeType.startsWith("text/") ||
    mimeType === "application/json" ||
    mimeType === "application/javascript" ||
    mimeType.endsWith("+xml") ||
    mimeType.endsWith("+json")
  );
}

/** How well an editor takes a file: 2 an exact MIME type or extension, 1 a wildcard, 0 not. */
export function editorMatch(editor: EditorData, mimeType: string, name: string): number {
  const ext = extensionOf(name);
  if (ext && editor.extensions?.includes(ext)) return 2;
  let best = 0;
  for (const pattern of editor.mimeTypes) {
    if (pattern === mimeType) return 2;
    if (pattern === "*/*" || (pattern.endsWith("/*") && mimeType.startsWith(pattern.slice(0, -1))))
      best = 1;
  }
  return best;
}

/** An editor that takes a file, and whether it is the default one. */
export interface EditorChoice extends EditorData {
  readonly default: boolean;
}

/**
 * The editors that take a file, best first: highest `priority` (0 by default), an exact match
 * before a wildcard on ties, then title. The first is the default.
 */
export function editorsFor(
  editors: readonly EditorData[],
  mimeType: string,
  name: string,
): EditorChoice[] {
  return editors
    .map((editor, index) => ({ editor, index, match: editorMatch(editor, mimeType, name) }))
    .filter((e) => e.match > 0)
    .sort(
      (a, b) =>
        (b.editor.priority ?? 0) - (a.editor.priority ?? 0) ||
        b.match - a.match ||
        a.editor.title.localeCompare(b.editor.title) ||
        a.index - b.index,
    )
    .map((e, i) => ({ ...e.editor, default: i === 0 }));
}

/**
 * A name not in `taken`: `name` itself, else `<base> copy<ext>`, then `<base> copy 2<ext>`, ...
 * (a folder's dots are part of its name).
 */
export function freeName(name: string, taken: ReadonlySet<string>, folder = false): string {
  if (!taken.has(name)) return name;
  const dot = folder ? -1 : name.lastIndexOf(".");
  const base = dot > 0 ? name.slice(0, dot) : name;
  const ext = dot > 0 ? name.slice(dot) : "";
  for (let i = 1; ; i++) {
    const candidate = `${base} copy${i === 1 ? "" : ` ${i}`}${ext}`;
    if (!taken.has(candidate)) return candidate;
  }
}

/** The explorer's order: folders first (when asked), then names, case-insensitive, numbers in order. */
export function sortEntries<T extends Pick<EntryInfo, "name" | "kind">>(
  entries: readonly T[],
  foldersFirst = true,
): T[] {
  const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" });
  return [...entries].sort(
    (a, b) =>
      (foldersFirst ? Number(b.kind === "directory") - Number(a.kind === "directory") : 0) ||
      collator.compare(a.name, b.name) ||
      (a.name < b.name ? -1 : a.name > b.name ? 1 : 0),
  );
}

/** Whether a name is hidden (starts with a dot). */
export const isHidden = (name: string): boolean => name.startsWith(".");

/** Size units: bytes, then KB to TB (the interface language's, as `sizeUnits` gives them). */
export const SIZE_UNITS: readonly string[] = ["B", "KB", "MB", "GB", "TB"];

/**
 * A size as people read it (`1.2 KB`), its number formatted with `Intl` for `locale` (`1,2 Ko`
 * with French units).
 */
export function formatSize(size: number, locale = "en", units = SIZE_UNITS): string {
  const number = (value: number, digits: number) =>
    new Intl.NumberFormat(locale, {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value);
  if (size < 1024) return `${number(size, 0)} ${units[0]}`;
  let value = size / 1024;
  let unit = 1;
  while (value >= 1024 && unit < units.length - 1) {
    value /= 1024;
    unit++;
  }
  return `${number(value, value < 10 ? 1 : 0)} ${units[unit]}`;
}

/** Bytes as base64, and back (browser and Node alike). */
export function toBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000)
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

export function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
