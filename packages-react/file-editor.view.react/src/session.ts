// One open file in an editor: its saved text and time, the CodeMirror view holding the edits, and
// the registry the editor fragments' `save` command finds the active one in.
import type { EditorView } from "@codemirror/view";
import type { ViewPanel } from "@statewalker/client.core";

/** What the "Save changes?" dialog's answer means for a closing editor. */
export type CloseDecision = "save" | "discard" | "keep";

/** The dialog's action → what to do: Save, Don't Save, or (Cancel, dismissed) keep the tab. */
export function closeDecision(action: string | undefined): CloseDecision {
  if (action === "save") return "save";
  if (action === "dont-save") return "discard";
  return "keep";
}

/** One file open in an editor panel. */
export class EditorSession {
  view: EditorView | undefined;
  /** The text as last read or written. */
  saved = "";
  /** The file's modification time as last read or written. */
  mtime = 0;
  mimeType: string | undefined;

  /** The panel showing it (a re-keyed instance may hand the view a new panel object). */
  constructor(
    public panel: ViewPanel,
    public uri: string,
  ) {}

  /** The text being edited (the saved text until the editor exists). */
  text(): string {
    return this.view ? this.view.state.doc.toString() : this.saved;
  }

  dirty(): boolean {
    return this.text() !== this.saved;
  }
}

/**
 * The sessions of one editor fragment's open panels, found by their panel's identity as it is now
 * (a rename re-keys an instance: same session, new id).
 */
export class SessionRegistry {
  readonly #sessions = new Set<EditorSession>();

  add(session: EditorSession): () => void {
    this.#sessions.add(session);
    return () => {
      this.#sessions.delete(session);
    };
  }

  get(id: string): EditorSession | undefined {
    for (const session of this.#sessions) if (session.panel.id === id) return session;
    return undefined;
  }

  /** The session of the active panel, else of `activeId` (the workbench's active view), if ours. */
  active(activeId?: string): EditorSession | undefined {
    for (const session of this.#sessions) if (session.panel.isActive()) return session;
    return activeId ? this.get(activeId) : undefined;
  }

  all(): readonly EditorSession[] {
    return [...this.#sessions];
  }
}
