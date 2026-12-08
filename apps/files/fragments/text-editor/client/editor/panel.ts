// The parts of system.workbench's `ViewPanel` the editors use (the prop a view's component gets),
// declared here so the editors build without the workbench's types, and the files fragment's
// command ids they call.

export interface ViewPanel {
  readonly id: string;
  readonly viewId: string;
  readonly instance?: string;
  readonly input?: unknown;
  setTitle(title: string): void;
  setDirty(dirty: boolean): void;
  setContext(keys: Record<string, string | number | boolean | undefined>): void;
  onWillClose(handler: () => boolean | Promise<boolean>): () => void;
  isActive(): boolean;
  onDidChangeActive(listener: (active: boolean) => void): () => void;
}

/** The props of a view's component. */
export interface ViewProps {
  readonly panel: ViewPanel;
}

export const FILES = "org.statewalker.files";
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

/** What `org.statewalker.files/read` answers. */
export interface ReadResult {
  readonly uri: string;
  readonly text?: string;
  readonly base64?: string;
  readonly mimeType: string;
  readonly size: number;
  readonly mtime: number;
}

/** What `system.workbench/list-views` answers. */
export interface ListViewsResult {
  readonly active?: string;
  readonly views: readonly {
    readonly id: string;
    readonly view: string;
    readonly instance?: string;
    readonly input?: unknown;
    readonly title: string;
    readonly zone: string;
    readonly dirty: boolean;
  }[];
}
