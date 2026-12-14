// COPIED from statewalker-shared packages/shared-views/src/a2ui/paths.ts at 9dc9573 (NOTES.md §13).
// Data-model paths are JSON Pointers ("/a/b", a key's "~" written "~0" and its "/" "~1"); "/" or
// "" is the whole model.

import type { JsonObject } from "../objects/view-object.ts";

/** A key as one JSON Pointer segment. */
export const escapeKey = (key: string): string => key.replace(/~/g, "~0").replace(/\//g, "~1");

/** The keys a path names. */
export const pathParts = (path: string): string[] =>
  path
    .split("/")
    .filter(Boolean)
    .map((p) => p.replace(/~1/g, "/").replace(/~0/g, "~"));

export function getPath(model: unknown, path: string): unknown {
  let cur = model;
  for (const p of pathParts(path)) {
    if (cur === null || typeof cur !== "object") return undefined;
    cur = (cur as JsonObject)[p];
  }
  return cur;
}

/** Sets `value` at `path` in `model`, in place, creating the objects on the way; the root path
 * replaces the whole model, which is returned. */
export function setPath(model: JsonObject, path: string, value: unknown): JsonObject {
  const ps = pathParts(path);
  const last = ps.pop();
  if (last === undefined) return structuredClone((value ?? {}) as JsonObject);
  let cur = model;
  for (const p of ps) {
    if (cur[p] === null || typeof cur[p] !== "object") cur[p] = {};
    cur = cur[p] as JsonObject;
  }
  cur[last] = structuredClone(value);
  return model;
}

/** Deletes the value at `path` (not the root) in `model`, in place. */
export function deletePath(model: JsonObject, path: string): void {
  const ps = pathParts(path);
  const last = ps.pop();
  const parent = getPath(model, `/${ps.join("/")}`);
  if (last !== undefined && parent !== null && typeof parent === "object") {
    delete (parent as JsonObject)[last];
  }
}
