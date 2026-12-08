// The files fragment's command ids the editors call, and what they answer. The workbench's own
// types (`ViewPanel`, `ViewProps`, `ListViewsResult`) come from the shared client API,
// `@statewalker/client.core`.
import type { ViewPanel } from "@statewalker/client.core";

export const FILES = "org.statewalker.fragment-files";
export const READ = `${FILES}/read`;
export const WRITE = `${FILES}/write`;
export const STAT = `${FILES}/stat`;
export const OPEN_VIEW = "system.workbench/open-view";
export const LIST_VIEWS = "system.workbench/list-views";

/** The file a panel shows: its input's `uri`, else its instance. */
export function uriOf(panel: ViewPanel): string | undefined {
  const input = panel.input as { uri?: unknown } | undefined;
  if (input && typeof input.uri === "string") return input.uri;
  return panel.instance;
}

/** What `org.statewalker.fragment-files/read` answers. */
export interface ReadResult {
  readonly uri: string;
  readonly text?: string;
  readonly base64?: string;
  readonly mimeType: string;
  readonly size: number;
  readonly mtime: number;
}
