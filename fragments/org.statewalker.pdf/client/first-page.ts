// A PDF's first page as a small picture, for what shows files (the explorer). Each is drawn by a
// PDFium of its own, which ends with it: a crafted file holds up its own picture only.

import { ignore } from "@embedpdf/models";
import type { DrawThumbnail } from "@statewalker/core.sdk/client";
import { newEngine } from "./engine.js";
import { thumbnailSize } from "./thumbnail.js";

export const firstPage: DrawThumbnail = async (bytes, { signal, ...within }) => {
  const engine = newEngine();
  try {
    return await new Promise<Blob | undefined>((resolve) => {
      const none = () => resolve(undefined);
      signal.addEventListener("abort", none, { once: true });
      engine.openDocumentBuffer({ id: "first-page", content: bytes.slice().buffer }).wait((pdf) => {
        const [page] = pdf.pages;
        if (!page) return none();
        const { scale } = thumbnailSize(page, 0, within);
        engine
          .renderThumbnail(pdf, page, {
            scaleFactor: scale,
            rotation: page.rotation,
            dpr: 1,
            withAnnotations: true,
          })
          .wait(resolve, none);
      }, none); // damaged, or protected by a password
    });
  } finally {
    engine.destroy?.().wait(ignore, ignore);
  }
};
