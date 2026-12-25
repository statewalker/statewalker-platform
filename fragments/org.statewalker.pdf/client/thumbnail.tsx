// A page's thumbnail, drawn by the file's engine when it is mounted.

import type { PdfDocumentObject, PdfPageObject, Rotation } from "@embedpdf/models";
import { THUMBNAIL } from "@statewalker/fragment.office/frame";
import { useEffect, useState } from "react";
import type { Engine } from "./engine.js";

/** The size of a page's thumbnail, turned as the page is, within the strip's or another's. */
export function thumbnailSize(
  { size, rotation: own }: Pick<PdfPageObject, "size" | "rotation">,
  rotation: Rotation,
  within: { width: number; height: number } = THUMBNAIL,
): { width: number; height: number; scale: number } {
  const turned = (own + rotation) % 2 === 1;
  const width = Math.max(1, turned ? size.height : size.width);
  const height = Math.max(1, turned ? size.width : size.height);
  const scale = Math.min(within.width / width, within.height / height);
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
    scale,
  };
}

export function PageThumbnail(p: {
  engine: Engine;
  pdf: PdfDocumentObject;
  index: number;
  rotation: Rotation;
}) {
  const { engine, pdf, index, rotation } = p;
  const [url, setUrl] = useState<string>();
  const page = pdf.pages[index];
  useEffect(() => {
    if (!page) return;
    let made: string | undefined;
    const task = engine.renderThumbnail(pdf, page, {
      scaleFactor: thumbnailSize(page, rotation).scale,
      rotation: ((page.rotation + rotation) % 4) as Rotation,
      dpr: 2,
      withAnnotations: true,
    });
    let live = true;
    task.wait(
      (blob) => {
        if (!live) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      },
      () => {}, // the empty page
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [engine, pdf, page, rotation]);
  if (!page) return null;
  const { width, height } = thumbnailSize(page, rotation);
  return (
    <span className="block" style={{ width, height }}>
      {url ? <img src={url} alt="" draggable={false} className="size-full" /> : null}
    </span>
  );
}
