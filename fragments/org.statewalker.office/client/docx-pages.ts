// The pages of a document open in DOCX Editor, for the page's Outline. The engine has no thumbnails,
// but its painter draws a page of its layout in any element, at any scale. It keeps the bytes of
// pictures to itself, so a picture is a box here.

import type { Editor } from "@docx-editor.dev/core/contracts/editor";
import type { DocxEditorInstance } from "@docx-editor.dev/core/editor";
import { paintSemanticLayout } from "@docx-editor.dev/core/output";
import type { DocumentPages } from "@statewalker/core.sdk/client";
import { useCallback, useEffect, useMemo, useState } from "react";
import { fitted } from "./frame.js";

/** How long typing stops before the thumbnails are drawn again. */
const SETTLES = 700;

type Strings = NonNullable<
  NonNullable<Parameters<typeof paintSemanticLayout>[2]>["drawingStrings"]
>;

/** What stands in the box of a picture or a drawing: nothing, a thumbnail has no room for words. */
const BOXES: Strings = {
  unsupportedFormat: () => "",
  nonPictureGraphic: () => "",
  missingResource: "",
  externalResource: "",
  invalidResource: "",
  contentMismatch: "",
  decodeFailed: "",
  resourceLimit: "",
  pendingResource: "",
};

/** The layout last shown, if the engine gives it. */
const layoutOf = (editor: Editor | null) =>
  (editor as DocxEditorInstance | null)?.surface?.publishedLayout();

/** The sizes of the thumbnails, and what draws one; both new once an edit has settled. */
export function useDocxPages(
  editor: Editor | null,
  count: number,
  edits: number,
): Pick<DocumentPages, "sizes" | "draw"> {
  const [settled, setSettled] = useState(edits);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(edits), SETTLES);
    return () => clearTimeout(timer);
  }, [edits]);
  // the layout is another one by then
  const sizes = useMemo(
    () => (count ? (layoutOf(editor)?.pages ?? []) : []).map(({ box }) => fitted(box)),
    [editor, count, settled],
  );
  // drawn again with the new layout
  const draw = useCallback(
    (page: number, into: HTMLElement) => {
      const layout = layoutOf(editor);
      const record = layout?.pages[page - 1];
      if (!layout || !record) return () => {};
      const scale = fitted(record.box).width / record.box.width;
      // the engine puts a page where it stands in the document
      const sheet = into.firstElementChild ?? into.appendChild(document.createElement("div"));
      if (!(sheet instanceof HTMLElement)) return () => {};
      sheet.style.cssText = `position:absolute;left:${-record.box.x * scale}px;top:${-record.box.y * scale}px`;
      paintSemanticLayout(
        sheet,
        { ...layout, pages: [record] },
        { scale, ariaHidden: true, drawingStrings: BOXES },
      );
      // what was drawn stays until it is drawn again
      return () => {};
    },
    [editor, settled],
  );
  return { sizes, draw };
}
