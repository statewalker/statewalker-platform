// PowerPoint presentations (and OpenDocument ones) on Extend's engine (@extend-ai/react-pptx): the
// slides one under another, drawn as they come into view.

import { ReactPptxViewer, usePptxViewer, usePptxViewerThumbnails } from "@extend-ai/react-pptx";
import type { DocumentPlace } from "@statewalker/core.sdk/client";
import { useDocument, useViewState } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { ComponentProps as ComponentPropsOf } from "react";
import { useCallback, useMemo, useState } from "react";
import {
  Failed,
  Frame,
  isZoom,
  Loading,
  type OfficeFile,
  PageControl,
  THUMBNAIL,
  Thumbnails,
  ThumbnailsToggle,
  type Translate,
  useAsked,
  useFile,
  useViewTools,
  type Zoom,
  ZoomControl,
} from "./frame.js";

/** The engine's layout, in the page's colours (its own stylesheet is for its own bar and strip). */
const LAYOUT =
  "h-full [&_.rpv-stage]:relative [&_.rpv-stage]:min-w-0 [&_.rpv-stage]:flex-1 [&_.rpv-stage]:overflow-hidden [&_.rpv-status]:absolute [&_.rpv-status]:inset-0 [&_.rpv-workspace]:flex [&_.rpv-workspace]:h-full";
const VIEWPORT = "box-border size-full overflow-auto p-4 [overflow-anchor:none]";

export default function SlidesViewer(props: ComponentProps) {
  const { reading, t } = useFile(props);
  if (reading.status === "failed") return <Failed>{t("viewer.failed")}</Failed>;
  if (reading.status === "loading") return <Loading t={t} />;
  return <Slides surfaceId={props.surfaceId} file={reading.file} t={t} />;
}

type Slide = Parameters<
  NonNullable<ComponentPropsOf<typeof ReactPptxViewer>["onLoad"]>
>[0]["document"]["slides"][number];

/** A slide's title: its title's text, else the first text on it. */
function titleOf({ nodes }: Slide): string {
  const texts = nodes.flatMap((node) => {
    if (node.type !== "shape") return [];
    const text = (node.paragraphs ?? [])
      .map((p) => p.runs.map((r) => r.text).join(""))
      .join(" ")
      .trim();
    return text
      ? [{ text, title: /<p:ph[^>]*type="(ctrT|t)itle"/.test(node.sourceXml ?? "") }]
      : [];
  });
  return (texts.find((x) => x.title) ?? texts[0])?.text ?? "";
}

function Slides({ surfaceId, file, t }: { surfaceId: string; file: OfficeFile; t: Translate }) {
  const { controller, ref } = usePptxViewer();
  const [refused, setRefused] = useState<OfficeFile>();
  const [titles, setTitles] = useState<readonly string[]>([]);
  const count = titles.length;
  // before its first slide is drawn, the engine goes nowhere
  const [drawn, setDrawn] = useState<OfficeFile>();
  const [first, setSlide] = useState(1);
  const { asked, ask, moves } = useAsked<number>();
  const slide = asked ?? first;
  const [zoom, setZoom] = useViewState<Zoom>(surfaceId, "zoom", "fit-width", isZoom);
  const [percent, setPercent] = useState(100);
  const [strip, setStrip] = useViewState(surfaceId, "strip", true);
  const [inSight, setInSight] = useState<number[]>([]);
  const { thumbnails } = usePptxViewerThumbnails(controller, {
    resolution: { maxWidth: THUMBNAIL.width, maxHeight: THUMBNAIL.height },
    renderWindow: { visibleSlideIndexes: inSight },
    disabled: !strip,
  });
  const go = useCallback(
    (to: number) => {
      ask(to);
      void controller?.goToSlide(to - 1, { behavior: "auto", block: "start" });
    },
    [controller, ask],
  );
  const outline = useMemo(
    () => ({
      entries: titles.map((title, i) => ({
        id: String(i + 1),
        label: title ? `${i + 1}. ${title}` : String(i + 1),
      })),
      active: String(slide),
      go: (id: string) => go(Number(id)),
    }),
    [titles, slide, go],
  );
  const goTo = useCallback(
    ({ slide: to }: DocumentPlace) => to && go(Math.min(to, count)),
    [go, count],
  );
  const tools = useViewTools(t, {
    strip: { on: strip, onChange: setStrip },
    pages: { of: "slide", page: slide, count, onGo: go },
    zoom: { zoom, percent, fits: true, onZoom: setZoom },
  });
  useDocument(surfaceId, { tools, outline, goTo: count && drawn === file ? goTo : undefined });
  if (refused === file) return <Failed>{t("viewer.unreadable")}</Failed>;
  return (
    <Frame
      surfaceId={surfaceId}
      t={t}
      uri={file.uri}
      bar={
        <>
          <ThumbnailsToggle t={t} on={strip} onChange={setStrip} />
          <PageControl t={t} label={t("viewer.slide")} page={slide} count={count} onGo={go} />
          <ZoomControl t={t} zoom={zoom} percent={percent} fits onZoom={setZoom} />
        </>
      }
    >
      {strip && count ? (
        <Thumbnails
          label={t("viewer.thumbnails")}
          item={t("viewer.slide")}
          heights={thumbnails.map((s) => s.height)}
          active={slide}
          onWindow={setInSight}
          onGo={go}
        >
          {(i) => {
            const s = thumbnails[i];
            return s ? (
              <span
                ref={s.containerRef}
                className="pointer-events-none block overflow-hidden"
                style={{ width: s.width, height: s.height }}
              />
            ) : null;
          }}
        </Thumbnails>
      ) : null}
      <div className="min-w-0 flex-1 bg-muted/40" {...moves}>
        <ReactPptxViewer
          ref={ref}
          source={file.bytes}
          mode="continuous"
          height="100%"
          zoom={zoom}
          showToolbar={false}
          showThumbnails={false}
          className={LAYOUT}
          viewportClassName={VIEWPORT}
          renderLoading={() => <Loading t={t} />}
          onLoad={(presentation) => setTitles(presentation.document.slides.map(titleOf))}
          onSlideRendered={() => setDrawn(file)}
          onError={() => setRefused(file)}
          onSlideChange={(index) => setSlide(index + 1)}
          onZoomChange={(z) => setPercent(z.resolvedZoom)}
        />
      </div>
    </Frame>
  );
}
