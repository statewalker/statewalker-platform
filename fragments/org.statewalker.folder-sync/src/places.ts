// Where a pair's folders are: a mount and a path in it, and the place in its storage, by which two
// mounts of one storage are known to hold the same files.

import { childUri, type Mount, type Workspace } from "@statewalker/core.sdk";
import { ProjectFiles } from "@statewalker/system.files/api";
import type { FilesApi } from "@statewalker/webrun-files";
import { CompositeFilesApi } from "@statewalker/webrun-files-composite";
import type { Pair, PairSide } from "./api.js";
import { otherSide, SIDES, type Side } from "./engine.js";

const joined = (...parts: string[]) =>
  parts
    .flatMap((part) => part.split("/"))
    .filter(Boolean)
    .join("/");
/** `path` from `folder` ("" for the folder itself); undefined when it is not in it. */
export function pathIn(folder: string, path: string): string | undefined {
  if (path === folder) return "";
  if (!folder) return path;
  return path.startsWith(`${folder}/`) ? path.slice(folder.length + 1) : undefined;
}

const mountOf = (workspace: Workspace, name: string): Mount | undefined =>
  workspace.mounts().find((mount) => mount.name === name);

/** The folder a URI names. Throws when no mount holds it. */
export function sideOf(workspace: Workspace, uri: string): PairSide {
  const { mount, path } = workspace.resource(uri.replace(/\/+$/, ""));
  return { mount: mount.name, path: joined(path) };
}

/** The address of a path of a side; undefined while its storage is not mounted. */
export function uriOf(workspace: Workspace, side: PairSide, path = ""): string | undefined {
  const mount = mountOf(workspace, side.mount);
  return mount && childUri(mount.root, joined(side.path, path));
}

/** A folder for a person to read: its storage's title and its path there. */
export function titleOf(workspace: Workspace, side: PairSide): string {
  const title = mountOf(workspace, side.mount)?.title ?? side.mount;
  return side.path ? `${title}/${side.path}` : title;
}

export function filesOf(workspace: Workspace, side: PairSide): FilesApi | undefined {
  const files = mountOf(workspace, side.mount)?.require(ProjectFiles).files;
  return files && (side.path ? new CompositeFilesApi(files, `/${side.path}`) : files);
}

/** A folder in its storage. */
interface Place {
  storage: string;
  path: string;
}
/** What does not say where a storage is: its kind's own name, and how one signs in to it. */
const NO_PLACE = /^type$|^region$|^pathStyle$|key|secret|token|credential|password|sas/i;
export function placeOf(workspace: Workspace, side: PairSide): Place {
  const spec = mountOf(workspace, side.mount)?.require(ProjectFiles).spec;
  if (!spec) return { storage: `mount ${side.mount}`, path: side.path };
  // (a connection's own parameters may stand together, as S3's do: `{ backend, s3: { bucket } }`)
  const { root, prefix, ...rest } = Object.fromEntries(
    Object.entries(spec).flatMap(([name, value]) =>
      value && typeof value === "object" ? Object.entries(value) : [[name, value]],
    ),
  );
  const told = Object.entries(rest)
    .filter(([name, value]) => value !== undefined && !NO_PLACE.test(name))
    .map(([name, value]) => [name, typeof value === "string" ? value.replace(/\/+$/, "") : value]);
  return {
    storage: JSON.stringify(told.sort(([x], [y]) => (String(x) < String(y) ? -1 : 1))),
    path: joined(String(root ?? ""), String(prefix ?? ""), side.path),
  };
}
const inside = (outer: Place, inner: Place) =>
  outer.storage === inner.storage ? pathIn(outer.path, inner.path) : undefined;

export type Clash = "paired" | "overlap" | "loop";

/** Why `pair` cannot stand beside `pairs`. */
export function clashOf(
  workspace: Workspace,
  pairs: readonly Pair[],
  pair: Pair,
): Clash | undefined {
  const placed = [...pairs, pair].map(({ a, b }) => ({
    a: placeOf(workspace, a),
    b: placeOf(workspace, b),
  }));
  const own = placed.pop() as Record<Side, Place>;
  const same = (x: Place, y: Place) => inside(x, y) === "";
  if (inside(own.a, own.b) !== undefined || inside(own.b, own.a) !== undefined) return "overlap";
  if (placed.some((p) => SIDES.some((s) => same(p[s], own.a) && same(p[otherSide(s)], own.b))))
    return "paired";
  // a file of `start` is copied from folder to folder: once it comes to a folder in, or around, one
  // it was in, it goes round for ever, each time deeper
  const all = [...placed, own];
  for (const start of all.flatMap(({ a, b }) => [a, b])) {
    const been = [start];
    for (const at of been)
      for (const p of all)
        for (const side of SIDES) {
          const rest = inside(p[side], at);
          if (rest === undefined) continue;
          const to = p[otherSide(side)];
          const next = { storage: to.storage, path: joined(to.path, rest) };
          if (been.some((x) => same(x, next))) continue;
          if (been.some((x) => inside(x, next) !== undefined || inside(next, x) !== undefined))
            return "loop";
          been.push(next);
        }
  }
  return undefined;
}

/** What `Compare` takes to show the two versions of a file of the pair: `first`'s on the left. */
export const comparedOf = (ws: Workspace, pair: Pair, path: string, first: Side = "a") => {
  const side = (at: Side) => ({
    uri: uriOf(ws, pair[at], path) as string,
    label: titleOf(ws, pair[at]),
  });
  return { before: side(first), after: side(otherSide(first)) };
};
