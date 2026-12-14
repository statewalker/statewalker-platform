// Resource URIs as strings (`resource://<mount point>/<path>`): the folder above, an entry in a
// folder, the last segment, and whether one is inside another. Every fragment that shows or moves
// files names them this way.

export const parentUri = (uri: string) => uri.replace(/\/+$/, "").replace(/\/[^/]*$/, "");
export const childUri = (folder: string, name: string) => `${folder.replace(/\/+$/, "")}/${name}`;
export const nameOf = (uri: string) => uri.replace(/\/+$/, "").split("/").pop() ?? "";
export const within = (uri: string, folder: string) =>
  uri === folder || uri.startsWith(`${folder}/`);
