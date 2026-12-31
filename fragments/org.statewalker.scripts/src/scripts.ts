// The runtime half's gateway to a project's instance of the server part: as the caller for what a
// person or an agent does (src/api.ts `Scripts`), as the runtime for the build (`Building`).

import {
  adapterToken,
  type ProjectManifest,
  type VisitAnswer,
  type VisitRequest,
} from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import {
  type Connection,
  type Deploy,
  ID,
  type Limits,
  type ReleasesApi,
  type ScriptsBundle,
  type ScriptsState,
  type ScriptsVersion,
} from "./api.js";
import type { DataExport } from "./data.js";
import type { Made, MadeProblem } from "./loaders.js";
import type { Answering } from "./page.js";
import type { BuildScripts } from "./pipeline.js";
import type { Trigger } from "./schedules.js";

/** What a project's instance asks the runtime when a schedule is due. */
export const FOLLOWED = "schedules";
/** What the main instance asks the runtime when a request came for a project's page. */
export const ANSWERING = "page";

/** What a project's instance asks the runtime while a run goes on (platform.ts), and before one that
 * needs secrets. */
export const ACTING = "act";
export const SECRETS = "secrets";
export const THINKING = "think";

/** The key of the instance that holds the scripts of the project whose folder is `uri`, unless the
 * project was moved there (server.ts `keyOf`). */
export async function projectKey(uri: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uri));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `project-${hex.slice(0, 32)}`;
}

/** The key of the instance that holds what the scripts of the project of instance `key` keep. */
export const dataKey = (key: string): string => `data-${key}`;
export const isDataKey = (key: string | undefined): boolean => !!key?.startsWith("data-");

/** How a project's versions get into use: its manifest's `scripts.deploy`. */
export function deployOf(manifest: ProjectManifest | undefined): Deploy {
  const { deploy } = (manifest?.scripts ?? {}) as { deploy?: unknown };
  return deploy === "hand" ? "hand" : "save";
}

/** What is set for the scripts in use, and the data files they made. */
export interface Portable {
  variables: Record<string, string>;
  secrets: string[];
  sources: Record<string, Connection>;
  commands: string[];
  ai: boolean;
  made: Record<string, Made>;
}

/** The build's side: no command reaches it. */
export interface BuildingApi {
  /** The key of the project's instance: it stays when its folder is moved. */
  key(uri: string): Promise<string>;
  /** The folders that were at `from` are at `to`, and so are `projects` in them: the instances of
   * all projects known there go with them. */
  moved(
    folders: { from: string; to: string }[],
    projects: { from: string; to: string }[],
  ): Promise<void>;
  /** Where the engines keep their state. */
  storage: FilesApi;
  /** Builds the scripts of the project whose folder is `uri`. */
  build(uri: string, deploy: () => Promise<Deploy>): BuildScripts;
  /** What it built last, and that it was from the files of `commit`. */
  versions(uri: string): Promise<ScriptsVersion[]>;
  /** The scripts whose data file was not made. */
  notMade(uri: string): Promise<MadeProblem[]>;
  /** Files of the project changed, by their paths in it: whether data was made from one of them. */
  touched(uri: string, paths: string[]): Promise<boolean>;
  follow(uri: string, now: { triggers: Trigger[]; limits: Limits }): Promise<void>;
  told(uri: string, file: string): Promise<void>;
  /** Waits for a run's end, which keeps its instance awake. */
  wait(uri: string, run: string): Promise<unknown>;
  state(uri: string): Promise<ScriptsState>;
  /** Starts the runs that wait for a secret, if the vault gives it now. */
  resume(uri: string): Promise<unknown>;
  /** The owner was told that runs wait. */
  toldWaiting(uri: string): Promise<void>;
  /** The version in use, to run elsewhere, and what a project keeps (`Releases`). */
  take(uri: string): Promise<ScriptsBundle | undefined>;
  install(
    uri: string,
    bundle: ScriptsBundle | undefined,
    now: { triggers: Trigger[]; limits: Limits },
    by?: string,
  ): Promise<void>;
  /** What a project's instance and its data give an application of their own. */
  portable(uri: string): Promise<(ScriptsBundle & Portable) | undefined>;
  tables(uri: string): Promise<DataExport>;
  blobs(uri: string): Promise<string[]>;
  blob(uri: string, key: string): Promise<Uint8Array | null>;
  /** The answer of the script `by.file` to a request. */
  answer(uri: string, request: VisitRequest, by: Answering): Promise<VisitAnswer>;
  kept: ReleasesApi["kept"];
  /** The names of what is in the vault. */
  secrets(uri: string): Promise<string[]>;
  erase(uri: string): Promise<void>;
  committed(uri: string, version: string, commit: string): Promise<void>;
}
export const Building = adapterToken<BuildingApi>(`${ID}/building`);
