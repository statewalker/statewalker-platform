// PowerPoint presentations (and OpenDocument ones) on Extend's engine (@extend-ai/react-pptx): the
// slides one under another, drawn as they come into view.

import { ReactPptxViewer, usePptxViewer, usePptxViewerThumbnails } from "@extend-ai/react-pptx";
import { type DocumentPlace, FoundMarks } from "@statewalker/core.sdk/client";
import { useDocument, useViewState } from "@statewalker/core.shell.browser";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import type { ComponentProps as ComponentPropsOf } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Failed,
  Frame,
  isZoom,
  Loading,
  type OfficeFile,
  sizesIn,
  THUMBNAIL,
  Thumbnails,
  type Translate,
  useAsked,
  useFile,
  useOutlinePages,
  useViewTools,
  type Zoom,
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

type Drawn = ReturnType<typeof usePptxViewerThumbnails>["thumbnails"][number];
const SlideThumbnail = ({ of }: { of: Drawn | undefined }) =>
  of ? (
    <span
      ref={of.containerRef}
      className="pointer-events-none block overflow-hidden"
      style={{ width: of.width, height: of.height }}
    />
  ) : null;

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
  // the page's Outline has them too, in more room
  const [strip, setStrip] = useViewState(surfaceId, "strip", false);
  const [inSight, setInSight] = useState<number[]>([]);
  const { thumbnails } = usePptxViewerThumbnails(controller, {
    resolution: { maxWidth: THUMBNAIL.width, maxHeight: THUMBNAIL.height },
    renderWindow: { visibleSlideIndexes: inSight },
    disabled: !strip,
  });
  const go = useCallback(
    (to: number) => {
      ask(to);
      return controller?.goToSlide(to - 1, { behavior: "auto", block: "start" });
    },
    [controller, ask],
  );
  // each element has a thumbnail of its own: the engine draws one of a slide in one place
  const [listedInSight, setListedInSight] = useState<readonly number[]>([]);
  const { thumbnails: listed } = usePptxViewerThumbnails(controller, {
    resolution: { maxWidth: THUMBNAIL.width, maxHeight: THUMBNAIL.height },
    renderWindow: { visibleSlideIndexes: listedInSight },
    disabled: !listedInSight.length,
  });
  const shape = listed.map((s) => `${s.width}x${s.height}`).join();
  const sizes = useMemo(() => sizesIn(shape), [shape]);
  const {
    pages,
    drawn: shown,
    inSight: wanted,
  } = useOutlinePages({
    t,
    of: "slide",
    sizes,
    active: slide,
    onGo: go,
    render: (i) => <SlideThumbnail of={listed[i]} />,
  });
  useEffect(() => setListedInSight(wanted), [wanted]);
  const outline = useMemo(
    () => ({
      entries: titles.map((title, i) => ({
        id: String(i + 1),
        label: title ? `${i + 1}. ${title}` : String(i + 1),
      })),
      active: String(slide),
      go: (id: string) => void go(Number(id)),
      pages,
    }),
    [titles, slide, go, pages],
  );
  const [stage, setStage] = useState<HTMLDivElement | null>(null);
  const marks = useMemo(() => stage && new FoundMarks(stage), [stage]);
  useEffect(() => () => marks?.clear(), [marks]);
  /** The place asked for last: one that comes late is not marked any more. */
  const latest = useRef<DocumentPlace | undefined>(undefined);
  const goTo = useCallback(
    (place: DocumentPlace) => {
      const { slide: to, found } = place;
      if (!to) return;
      marks?.clear();
      latest.current = place;
      const mark = () => {
        if (to > count || latest.current !== place) return;
        marks?.show(found, () => {
          const slide = stage?.querySelector(`[data-rpv-slide-index="${to - 1}"]`);
          const range = document.createRange();
          // not drawn yet: nothing of the others
          if (slide) range.selectNodeContents(slide);
          return range;
        });
      };
      void Promise.resolve(go(Math.min(to, count))).then(mark);
    },
    [go, count, marks, stage],
  );
  const tools = useViewTools(t, {
    strip: { on: strip, onChange: setStrip },
    pages: { of: "slide", page: slide, count, onGo: (to) => void go(to) },
    zoom: { zoom, percent, fits: true, onZoom: setZoom },
  });
  useDocument(surfaceId, { tools, outline, goTo: count && drawn === file ? goTo : undefined });
  if (refused === file) return <Failed>{t("viewer.unreadable")}</Failed>;
  return (
    <Frame surfaceId={surfaceId} t={t} uri={file.uri}>
      {strip && count ? (
        <Thumbnails
          label={t("viewer.thumbnails")}
          item={t("viewer.slide")}
          heights={thumbnails.map((s) => s.height)}
          active={slide}
          onWindow={setInSight}
          onGo={(to) => void go(to)}
        >
          {(i) => <SlideThumbnail of={thumbnails[i]} />}
        </Thumbnails>
      ) : null}
      {shown}
      <div ref={setStage} className="min-w-0 flex-1 bg-muted/40" {...moves}>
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
