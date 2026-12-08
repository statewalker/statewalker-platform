// One Markdown file open in the rich-text editor: the Markdown it was read as (normalised, so an
// unchanged document is clean), the blocks being edited, and the registry the `save` command
// finds the active one in. React-free, so the save path is testable.
import type { PortableTextBlock } from "@portabletext/editor";
import type { ViewPanel } from "../../text-editor/client/editor/panel.js";
import { blocksToMarkdown } from "./markdown.js";

export class RichTextSession {
  /** The Markdown as last read or written, as these blocks save it (normalised). */
  saved = "";
  /** The file's modification time as last read or written. */
  mtime = 0;
  /** The blocks being edited, as the editor last reported them. */
  blocks: PortableTextBlock[] = [];
  /** The editor's current value, when one is mounted (fresher than `blocks`). */
  current: (() => PortableTextBlock[] | undefined) | undefined;

  constructor(
    public panel: ViewPanel,
    public uri: string,
  ) {}

  /** The Markdown the editor holds now. */
  markdown(): string {
    return blocksToMarkdown(this.current?.() ?? this.blocks);
  }

  dirty(): boolean {
    return this.markdown() !== this.saved;
  }
}

/** The open sessions, found by their panel's identity as it is now (a rename re-keys it). */
export class RichTextRegistry {
  readonly #sessions = new Set<RichTextSession>();

  add(session: RichTextSession): () => void {
    this.#sessions.add(session);
    return () => {
      this.#sessions.delete(session);
    };
  }

  get(id: string): RichTextSession | undefined {
    for (const session of this.#sessions) if (session.panel.id === id) return session;
    return undefined;
  }

  /** The session of the active panel, if one is ours. */
  active(): RichTextSession | undefined {
    for (const session of this.#sessions) if (session.panel.isActive()) return session;
    return undefined;
  }
}

/** Words in the blocks' text (the status bar's count). */
export function countWords(blocks: readonly PortableTextBlock[]): number {
  let count = 0;
  for (const block of blocks) {
    const children = (block as { children?: { text?: unknown }[] }).children;
    if (!Array.isArray(children)) continue;
    for (const child of children)
      if (typeof child.text === "string") count += child.text.split(/\s+/).filter(Boolean).length;
  }
  return count;
}
