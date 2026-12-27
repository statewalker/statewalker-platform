// What a project's index is made of: whether there is one, the ways to find beside the words, and
// the files it takes. The project's manifest says so in its settings, as `create-index` and the
// other commands write them; what it leaves out is the application's settings.

import type { ProjectManifest } from "@statewalker/core.sdk";
import { ID, INDEXED, type IndexKind, MEANING, ONLY, PARTS, WITHOUT } from "./api.js";
import { at, extensionOf } from "./blocks.js";
import type { Ways } from "./server.js";

export interface Choice extends Ways {
  /** Whether the project has an index. */
  on: boolean;
  /** Only files with these extensions, lower case; all when absent. */
  extensions?: string[];
  /** Not the files at or under these paths in the project. */
  exclude?: string[];
}

const keyOf = (name: string) => `${ID}/${name}`;
const strings = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
const extensionsOf = (value: unknown) =>
  strings(value).map((e) => e.trim().replace(/^\./, "").toLowerCase());
const pathsOf = (value: unknown) => strings(value).map((p) => p.trim().replace(/^\/+|\/+$/g, ""));
/** Each once, in one order, without the empty ones. */
const listed = (values: string[]) => [...new Set(values.filter(Boolean))].sort();

/** The choice for a project: its own `settings`, else `ways`, the application's. */
export function choiceOf(settings: Readonly<Record<string, unknown>>, ways: Ways): Choice {
  const own = (name: string) => settings[keyOf(name)];
  const flag = (name: string, other: boolean) => {
    const value = own(name);
    return typeof value === "boolean" ? value : other;
  };
  const extensions = listed(extensionsOf(own(ONLY)));
  const exclude = listed(pathsOf(own(WITHOUT)));
  return {
    on: flag(INDEXED, true),
    meaning: flag(MEANING, ways.meaning),
    parts: flag(PARTS, ways.parts),
    ...(extensions.length ? { extensions } : {}),
    ...(exclude.length ? { exclude } : {}),
  };
}

/** Whether an index made by `choice` takes the file at `path`. */
export const takes = ({ extensions, exclude }: Choice, path: string): boolean =>
  (!extensions || extensions.includes(extensionOf(path))) &&
  !exclude?.some((folder) => at(folder)(path));

/** The kinds of index that are on, the words first. */
export const kindsOf = ({ on, meaning, parts }: Choice): IndexKind[] =>
  on
    ? ["words", ...(meaning ? (["meaning"] as const) : []), ...(parts ? (["parts"] as const) : [])]
    : [];

/** What a command changes of a project's choice. */
export interface Change {
  on?: boolean;
  /** These kinds and no others (of words there is always one). */
  kinds?: readonly IndexKind[];
  /** None of these kinds. */
  without?: readonly IndexKind[];
  extensions?: readonly string[];
  exclude?: readonly string[];
}

/** `manifest` with the change of its project's choice; the rest as it is. */
export function changed(manifest: ProjectManifest, change: Change): ProjectManifest {
  const settings: Record<string, unknown> = { ...manifest.settings };
  if (change.on !== undefined) settings[keyOf(INDEXED)] = change.on;
  for (const kind of [MEANING, PARTS] as const) {
    if (change.kinds) settings[keyOf(kind)] = change.kinds.includes(kind);
    if (change.without?.includes(kind)) settings[keyOf(kind)] = false;
  }
  const lists: [string, string[] | undefined][] = [
    [ONLY, change.extensions && listed(extensionsOf(change.extensions))],
    [WITHOUT, change.exclude && listed(pathsOf(change.exclude))],
  ];
  for (const [name, list] of lists) {
    if (!list) continue;
    if (list.length) settings[keyOf(name)] = list;
    else delete settings[keyOf(name)];
  }
  return { ...manifest, settings };
}
