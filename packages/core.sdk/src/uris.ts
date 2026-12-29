// Resource URIs as strings (`resource://<mount point>/<path>`): the folder above, an entry in a
// folder, the last segment, and whether one is inside another. Every fragment that shows or moves
// files names them this way.
//
// A URI is an address: what it would read otherwise in a name ("#", "?", "%") is escaped, so
// "a #1.md" is `resource://notes/a %231.md`. A path is names as they are: `childUri` and `pathIn`
// go from one to the other, and nothing else joins or cuts a URI with names in it.

export const parentUri = (uri: string) => uri.replace(/\/+$/, "").replace(/\/[^/]*$/, "");

/** `path` (names as they are) as it stands in a URI. */
export const uriPath = (path: string) => path.replace(/[%#?]/g, encodeURIComponent);

/** `uri` (or a part of one) with its names as they are: to show, or to be a key beside paths; it is
 * no address any more (`uriPath` makes it one again). */
export function plainUri(uri: string): string {
  try {
    return decodeURIComponent(uri);
  } catch {
    // a "%" that escapes nothing: written by hand
    return uri;
  }
}

/** The URI of `path` (a name, or names) in the folder `folder`; the folder's own for "". */
export const childUri = (folder: string, path: string) => {
  const at = folder.replace(/\/+$/, "");
  return path ? `${at}/${uriPath(path)}` : at;
};

/** The path of `uri` in the folder `folder`, "" for the folder's own; undefined outside it. */
export function pathIn(folder: string, uri: string): string | undefined {
  const at = folder.replace(/\/+$/, "");
  return within(uri, at) ? plainUri(uri.slice(at.length + 1)) : undefined;
}

/** The name of what `uri` leads to. */
export const nameOf = (uri: string) => plainUri(uri.replace(/\/+$/, "").split("/").pop() ?? "");

export const within = (uri: string, folder: string) =>
  uri === folder || uri.startsWith(`${folder}/`);
