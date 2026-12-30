// What an exported application is told of the project it was (standalone/worker.ts): its module
// `app.js`, and the names that its configuration uses.

import type { Connection, Limits } from "../api.js";
import type { Made } from "../loaders.js";
import type { Trigger } from "../schedules.js";

export interface App {
  /** The scripts of the bundle, by path. */
  scripts: string[];
  /** The script that answers the requests that no page does. */
  page?: string;
  /** The schedules that were on. */
  schedules: Trigger[];
  limits: Pick<Limits, "seconds" | "minutes">;
  /** The names of the variables; the values are in the Worker's own. */
  variables: string[];
  secrets: string[];
  sources: Record<string, Connection>;
  /** The names that each script's files write, and what its files are. */
  words: Record<string, string[]>;
  codes: Record<string, string>;
  /** The project's files that the scripts read. */
  files: { path: string; size: number }[];
  /** The project's folder whose files are the pages: those are the static files themselves. */
  output: string;
  /** The data that came along. */
  data?: { blobs: { key: string; file: string }[]; made: Record<string, Made> };
}

/** The folder of the static files that no request reaches: only the Worker reads it. */
export const PRIVATE = "_statewalker";
export const FILES = `${PRIVATE}/files`;
export const DATA = `${PRIVATE}/data`;
export const TABLES = `${DATA}/tables.json`;

/** The Worker's bindings, and the class of its Durable Object. */
export const OBJECT = "STATEWALKER_APP";
export const ASSETS = "STATEWALKER_ASSETS";
export const CLASS = "App";
/** The Worker's secret that holds the key of a data source. */
export const sourceKey = (name: string): string => `SOURCE_KEY_${name}`;
