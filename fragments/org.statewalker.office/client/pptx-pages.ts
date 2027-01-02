// The slides of a presentation open in PPTX Editor, for the page's Outline.

import type { PptxEditorInstance } from "@pptx-editor.dev/core/editor";
import { useEditorState } from "@pptx-editor.dev/react";
import type { DocumentPages } from "@statewalker/core.sdk/client";
import { useCallback, useMemo } from "react";
import { fitted } from "./frame.js";

/** The sizes of the thumbnails, and what draws one: new after each edit (`edits` is another one), as
 * the engine draws a slide again only when asked. One that looks the same costs it nothing. */
export function usePptxPages(
  editor: PptxEditorInstance | null,
  edits: unknown,
): Pick<DocumentPages, "sizes" | "draw"> {
  const [width, height, count] = useEditorState(
    (s) => [s.slideWidth, s.slideHeight, s.slides.length] as const,
    (a, b) => a.every((value, i) => value === b[i]),
  );
  const sizes = useMemo(
    () => (width && height ? Array.from({ length: count }, () => fitted({ width, height })) : []),
    [width, height, count],
  );
  const draw = useCallback(
    (page: number, into: HTMLElement) =>
      (edits ? editor?.renderThumbnail(page - 1, into) : undefined) ?? (() => {}),
    [editor, edits],
  );
  return { sizes, draw };
}
