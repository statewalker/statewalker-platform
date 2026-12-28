// A place of the workspace as people write it: a path of the one tree of folders, `/notes/docs`.
// Commands take and answer URIs (`resource://notes/docs`).

const SCHEME = "resource://";

/** The URI of a path typed into a form (`/notes/docs`, `notes/docs`); a URI stays as it is, and
 * nothing typed is "". */
export function typedUri(text: string): string {
  const typed = text.trim();
  if (!typed || typed.includes("://")) return typed;
  const path = typed.split("/").filter(Boolean).join("/");
  return SCHEME + path.replace(/[%?#]/g, encodeURIComponent);
}

/** The path a form or a line shows for a resource's URI; any other text as it is. */
export function shownPath(uri: string): string {
  if (!uri.startsWith(SCHEME)) return uri;
  const path = uri.slice(SCHEME.length);
  try {
    return `/${decodeURIComponent(path)}`;
  } catch {
    return `/${path}`;
  }
}
