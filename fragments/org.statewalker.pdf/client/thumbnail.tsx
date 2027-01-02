// A page's thumbnail, drawn by the file's engine when it is first seen, and kept while the file is
// open.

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

/** The most thumbnails kept of a file. */
const KEPT = 300;

/** The thumbnails of a file, each drawn once; `dispose` with its viewer. */
export class PageThumbnails {
  readonly #engine: Engine;
  readonly #pdf: PdfDocumentObject;
  /** By page and rotation, the last seen last: what it shows, once it is drawn. */
  readonly #kept = new Map<string, Promise<string | undefined>>();
  #over = false;

  constructor(engine: Engine, pdf: PdfDocumentObject) {
    this.#engine = engine;
    this.#pdf = pdf;
  }

  /** The address of a page's picture; undefined when it could not be drawn. */
  of(page: PdfPageObject, rotation: Rotation): Promise<string | undefined> {
    const key = `${page.index}:${rotation}`;
    const url = this.#kept.get(key) ?? this.#draw(page, rotation);
    this.#kept.delete(key);
    this.#kept.set(key, url);
    const [oldest] = this.#kept;
    if (oldest && this.#kept.size > KEPT) {
      this.#kept.delete(oldest[0]);
      void oldest[1].then(forget);
    }
    return url;
  }

  #draw(page: PdfPageObject, rotation: Rotation) {
    return new Promise<string | undefined>((resolve) =>
      this.#engine
        .renderThumbnail(this.#pdf, page, {
          scaleFactor: thumbnailSize(page, rotation).scale,
          rotation: ((page.rotation + rotation) % 4) as Rotation,
          dpr: 2,
          withAnnotations: true,
        })
        .wait(
          (blob) => resolve(this.#over ? undefined : URL.createObjectURL(blob)),
          () => resolve(undefined), // the empty page
        ),
    );
  }

  dispose(): void {
    this.#over = true;
    for (const url of this.#kept.values()) void url.then(forget);
    this.#kept.clear();
  }
}
const forget = (url: string | undefined) => url && URL.revokeObjectURL(url);

export function PageThumbnail(p: {
  thumbnails: PageThumbnails;
  page: PdfPageObject | undefined;
  rotation: Rotation;
}) {
  const { thumbnails, page, rotation } = p;
  const [url, setUrl] = useState<string>();
  useEffect(() => {
    if (!page) return;
    let live = true;
    void thumbnails.of(page, rotation).then((made) => live && setUrl(made));
    return () => {
      live = false;
    };
  }, [thumbnails, page, rotation]);
  if (!page) return null;
  const { width, height } = thumbnailSize(page, rotation);
  return (
    <span className="block" style={{ width, height }}>
      {url ? <img src={url} alt="" draggable={false} className="size-full" /> : null}
    </span>
  );
}
