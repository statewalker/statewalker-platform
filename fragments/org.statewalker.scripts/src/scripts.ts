// The runtime half's gateway to a project's instance of the server part: as the caller for what a
// person or an agent does (src/api.ts `Scripts`), as the runtime for the build (`Building`).

import { adapterToken } from "@statewalker/core.sdk";
import type { FilesApi } from "@statewalker/webrun-files";
import { ID } from "./api.js";
import type { BuildScripts } from "./pipeline.js";

/** The key of the instance that holds the scripts of the project whose folder is `uri`. */
export async function projectKey(uri: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(uri));
  const hex = [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return `project-${hex.slice(0, 32)}`;
}

/** The key of the instance that holds what the scripts of the project of instance `key` keep. */
export const dataKey = (key: string): string => `data-${key}`;
export const isDataKey = (key: string | undefined): boolean => !!key?.startsWith("data-");

/** The build's side: no command reaches it. */
export interface BuildingApi {
  /** Where the engines keep their state. */
  storage: FilesApi;
  /** Builds the scripts of the project whose folder is `uri`. */
  build(uri: string): BuildScripts;
}
export const Building = adapterToken<BuildingApi>(`${ID}/building`);
