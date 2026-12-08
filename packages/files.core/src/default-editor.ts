// The user's default editors, pure, tested in Node (tests/files-panels-model.test.ts): the
// settings `editor.associations` (`*.md=portable-text, image/*=image`: a file name glob or a
// MIME type, `=`, an editor id) and `editor.markdown` (the default editor of Markdown files)
// pick a file's default editor before the editors' priorities do. An association naming an
// editor that is not there, or that does not take the file, is passed over.
import { type EditorChoice, type EditorData, editorsFor } from "./model.js";

export interface Association {
  readonly pattern: string;
  readonly editor: string;
}

/** The user's choices, as the files settings hold them. */
export interface EditorPreferences {
  /** The default editor of Markdown files (`editor.markdown`). */
  readonly markdown?: string;
  /** `editor.associations`. */
  readonly associations?: string;
}

/** `*.md=portable-text, image/*=image` as a list; malformed entries are dropped. */
export function parseAssociations(text: string | undefined): Association[] {
  const list: Association[] = [];
  for (const part of (text ?? "").split(/[,;\n]/)) {
    const eq = part.indexOf("=");
    if (eq <= 0) continue;
    const pattern = part.slice(0, eq).trim();
    const editor = part.slice(eq + 1).trim();
    if (pattern && editor) list.push({ pattern, editor });
  }
  return list;
}

const formatAssociations = (list: readonly Association[]) =>
  list.map((a) => `${a.pattern}=${a.editor}`).join(", ");

/** Whether a file name glob (`*`, `?`) takes a name, ignoring case. */
function globMatches(glob: string, name: string): boolean {
  const source = glob
    .replace(/[.+^${}()|[\]\\]/g, "\\$&")
    .replace(/\*/g, ".*")
    .replace(/\?/g, ".");
  return new RegExp(`^${source}$`, "i").test(name);
}

function mimeMatches(pattern: string, mimeType: string): boolean {
  if (pattern === mimeType || pattern === "*/*") return true;
  return pattern.endsWith("/*") && mimeType.startsWith(pattern.slice(0, -1));
}

/**
 * The editor an association gives a file: a file name glob (no `/`) before a MIME type (with a
 * `/`), the first of each kind that matches.
 */
export function associationFor(
  list: readonly Association[],
  name: string,
  mimeType: string,
): string | undefined {
  return (
    list.find((a) => !a.pattern.includes("/") && globMatches(a.pattern, name))?.editor ??
    list.find((a) => a.pattern.includes("/") && mimeMatches(a.pattern, mimeType))?.editor
  );
}

/** `text` with the association of `pattern` set to `editor` (in place), or removed (undefined). */
export function setAssociation(text: string, pattern: string, editor: string | undefined): string {
  const list = parseAssociations(text);
  const index = list.findIndex((a) => a.pattern === pattern);
  if (editor === undefined) return formatAssociations(list.filter((_, i) => i !== index));
  if (index >= 0) list[index] = { pattern, editor };
  else list.push({ pattern, editor });
  return formatAssociations(list);
}

/**
 * The editors that take a file, the default first and marked: the association's editor, else
 * (for Markdown) the `editor.markdown` one, else the one of highest priority (`editorsFor`).
 */
export function resolveEditors(
  editors: readonly EditorData[],
  mimeType: string,
  name: string,
  preferences: EditorPreferences,
): EditorChoice[] {
  const choices = editorsFor(editors, mimeType, name);
  const wanted = [
    associationFor(parseAssociations(preferences.associations), name, mimeType),
    mimeType === "text/markdown" ? preferences.markdown : undefined,
  ];
  for (const id of wanted) {
    const chosen = id ? choices.find((c) => c.id === id) : undefined;
    if (chosen)
      return [chosen, ...choices.filter((c) => c !== chosen)].map((c) => ({
        ...c,
        default: c === chosen,
      }));
  }
  return choices;
}
