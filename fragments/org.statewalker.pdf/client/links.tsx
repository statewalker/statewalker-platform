// The links of a page, over it: to a place in the document, or to an address on the web, which
// opens in a new tab.

import { useDocumentState } from "@embedpdf/core/react";
import {
  PdfAnnotationSubtype,
  type PdfDocumentObject,
  type PdfLinkAnnoObject,
} from "@embedpdf/models";
import { type CSSProperties, useEffect, useState } from "react";
import type { Engine } from "./engine.js";
import { type Place, targetAddress, targetPlace } from "./targets.js";

/** The most links drawn on a page. */
const MAX_LINKS = 1000;

export function Links(p: {
  engine: Engine;
  pdf: PdfDocumentObject;
  documentId: string;
  pageIndex: number;
  onGo(place: Place): void;
}) {
  const { engine, pdf, pageIndex } = p;
  const scale = useDocumentState(p.documentId)?.scale ?? 1;
  const [links, setLinks] = useState<readonly PdfLinkAnnoObject[]>([]);
  useEffect(() => {
    const page = pdf.pages[pageIndex];
    if (!page) return;
    let live = true;
    engine.getPageAnnotations(pdf, page).wait(
      (all) =>
        live &&
        setLinks(
          all
            .filter((a): a is PdfLinkAnnoObject => a.type === PdfAnnotationSubtype.LINK)
            .slice(0, MAX_LINKS),
        ),
      () => {}, // no links
    );
    return () => {
      live = false;
    };
  }, [engine, pdf, pageIndex]);

  return links.map((link) => {
    const { origin, size } = link.rect;
    const box: CSSProperties = {
      position: "absolute",
      left: origin.x * scale,
      top: origin.y * scale,
      width: size.width * scale,
      height: size.height * scale,
    };
    const look = {
      style: box,
      className: "cursor-pointer rounded-xs hover:bg-sky-500/15 focus-visible:outline-2",
      // the page takes a pointer for a selection
      onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
    };
    const address = targetAddress(link.target);
    if (address)
      return (
        <a
          key={link.id}
          href={address}
          target="_blank"
          rel="noopener noreferrer"
          title={address}
          aria-label={address}
          {...look}
        />
      );
    const place = targetPlace(link.target, pdf);
    return place ? (
      <button
        key={link.id}
        type="button"
        aria-label={String(place.page)}
        onClick={() => p.onGo(place)}
        {...look}
      />
    ) : null;
  });
}
