// The texts the runtime writes, in the workspace's language.

import type { Workspace } from "@statewalker/core.sdk";
import { L10n } from "@statewalker/system.l10n/api";
import { ID } from "./api.js";

export const TEXTS = {
  "job.make": "Summaries of the files",
  "file.summary": "Summary",
} as const;

export type Say = (key: keyof typeof TEXTS, vars?: Record<string, string | number>) => string;

export async function sayIn(ws: Workspace): Promise<Say> {
  const t = ws.registry.has(L10n.id) ? await ws.require(L10n).translator(ID) : undefined;
  return (key, vars = {}) => (t ? t(key, TEXTS[key], vars) : TEXTS[key]);
}
