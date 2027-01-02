// `MapNote`: a map in a note. It is a picture there, made once it is seen and again when it changes, as
// a page has room for few canvases of WebGL and a note may show many maps; it prints as the text does.
// A click puts the map itself in its place, with its tools.

import type { ClientContext } from "@statewalker/core.sdk/client";
import { PlacedDocument, useModel, useSeen } from "@statewalker/core.shell.browser";
import { onDrawing, onLook } from "@statewalker/fragment.map-archives/look";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import { lazy, Suspense, useEffect, useReducer, useRef, useState } from "react";
import type { MapContent } from "../src/api.js";
import { LABELS, type Label } from "../src/labels.js";
import type { MapModel } from "../src/views.js";
import { type Board, boardIn } from "./boards.js";
import { creditsOf, type ToDraw } from "./layers.js";
import { useLayers } from "./panel.js";
import { pin } from "./places.js";

const Editor = lazy(() => import("./editor.js"));

const HEIGHT = 360;
/** So long after the last change of its width it is drawn again, in ms. */
const REST = 250;
/** So long a map may wait for its tiles, in ms: then it is taken as it is. */
const PATIENCE = 15_000;

interface Taken {
  url: string;
  width: number;
  places: { id: string; x: number; y: number }[];
}

/** One after the other: each has a canvas for as long as it is made. */
let turn: Promise<unknown> = Promise.resolve();
function taken(
  context: ClientContext,
  {
    map,
    drawn,
    layers,
  }: { map: MapContent; drawn: NonNullable<MapModel["drawn"]>; layers: readonly ToDraw[] },
  width: number,
  wanted: () => boolean,
): Promise<Taken | undefined> {
  const next = turn.then(async () => {
    if (!wanted()) return undefined;
    const container = document.createElement("div");
    container.style.cssText = `position:fixed;left:-9999px;top:0;width:${width}px;height:${HEIGHT}px`;
    document.body.append(container);
    let board: Board | undefined;
    try {
      board = await boardIn({
        context,
        container,
        drawn,
        layers,
        map: { ...map, places: [] },
        still: true,
        unnamed: "",
      });
      const url = await board.picture(PATIENCE);
      const places = map.places.map(({ id, at }) => ({ id, ...pointOf(board as Board, at) }));
      return { url, width, places };
    } finally {
      board?.dispose();
      container.remove();
    }
  });
  turn = next.catch(() => {});
  return next;
}
const pointOf = (board: Board, at: [number, number]) => {
  const { x, y } = board.at(at);
  return { x, y };
};

export default function MapNote(props: ComponentProps & { page: ClientContext }) {
  const { client, surfaceId, page } = props;
  const shared = useModel(client, surfaceId) as unknown as MapModel;
  const { map, drawn, problem, title } = shared;
  const host = useRef<HTMLDivElement>(null);
  const seen = useSeen(host);
  const [width, setWidth] = useState(0);
  const [look, relook] = useReducer((n: number) => n + 1, 0);
  const [picture, setPicture] = useState<Taken>();
  const [failed, setFailed] = useState(false);
  const [working, setWorking] = useState(false);
  const back = useRef(false);
  const t = (key: Label, params: Record<string, string> = {}) =>
    (shared.labels?.[key] ?? LABELS[key]).replace(/\{(\w+)\}/g, (all, name) => params[name] ?? all);

  useEffect(() => onLook(relook), []);
  useEffect(() => onDrawing(relook), []);
  useEffect(() => {
    const element = host.current;
    if (!element) return;
    let resting: ReturnType<typeof setTimeout> | undefined;
    const sized = new ResizeObserver(() => {
      clearTimeout(resting);
      resting = setTimeout(() => setWidth(element.clientWidth), REST);
    });
    sized.observe(element);
    setWidth(element.clientWidth);
    return () => {
      clearTimeout(resting);
      sized.disconnect();
    };
  }, []);

  const all = useLayers(page, map, shared.layers);
  const heights = map && map.relief !== "off" ? drawn?.relief : undefined;
  const credits = [
    ...(drawn?.regions ? [drawn.credits] : []),
    ...(heights?.credits ? [heights.credits] : []),
    ...creditsOf(all),
  ];
  // what a layer's colors are is known a while after it
  const layers = all.map(({ layer, model, values }): ToDraw => ({ layer, model, values }));
  const waits = all.some(
    ({ layer, model, values, problem }) =>
      !!layer.by && !layer.hidden && !!model?.tiles && !values && !problem,
  );
  const key = JSON.stringify([map, drawn?.rev, width, look, layers, heights?.rev]);
  useEffect(() => {
    if (!seen || working || !width || waits) return;
    const its = JSON.parse(key) as [MapContent | null, ...unknown[]];
    const [map, layers] = [its[0], its[4] as ToDraw[]];
    const drawn = (client.model(surfaceId) as unknown as MapModel).drawn;
    if (!map || !drawn) return;
    let over = false;
    taken(page, { map, drawn, layers }, width, () => !over).then(
      (its) => its && !over && setPicture(its),
      (e) => {
        console.warn("The map:", e);
        if (!over) setFailed(true);
      },
    );
    return () => {
      over = true;
    };
  }, [client, surfaceId, page, seen, working, width, waits, key]);

  // `here`: whoever worked in it goes on from its picture, and is not where they went instead
  const done = (here: boolean) => {
    back.current = here;
    setWorking(false);
  };
  const names = new Map(map?.places.map((p) => [p.id, p]));
  return (
    <div ref={host} className="min-w-0">
      {problem ? (
        <p className="text-muted-foreground text-sm">{problem}</p>
      ) : working ? (
        <PlacedDocument
          surfaceId={surfaceId}
          className="relative overflow-hidden rounded-md border"
          left={() => done(false)}
        >
          {/* biome-ignore lint/a11y/noStaticElementInteractions: Escape is the map's own as long as it has something to give up */}
          <div
            className="flex min-w-0 flex-1 flex-col"
            style={{ height: HEIGHT + 80 }}
            onKeyDown={(e) => {
              if (e.key === "Escape" && !e.defaultPrevented) done(true);
            }}
          >
            <Suspense fallback={null}>
              <Editor {...props} inHand />
            </Suspense>
          </div>
          <button
            type="button"
            className="absolute end-2 top-2 rounded-md border bg-background px-3 py-1 text-sm shadow-sm hover:bg-muted"
            onClick={() => done(true)}
          >
            {t("done")}
          </button>
        </PlacedDocument>
      ) : (
        <button
          ref={(button) => {
            if (button && back.current) button.focus({ preventScroll: true });
            back.current = false;
          }}
          type="button"
          data-map={title}
          aria-label={t("work", { name: title ?? "" })}
          className="relative block w-full cursor-pointer overflow-hidden rounded-md border bg-muted focus-visible:outline-2 focus-visible:outline-ring"
          style={{ height: HEIGHT }}
          onClick={() => setWorking(true)}
        >
          {picture && <img src={picture.url} alt="" className="block size-full object-cover" />}
          {picture?.places.map(({ id, x, y }) => {
            const place = names.get(id);
            return (
              place && (
                <span
                  key={id}
                  className="absolute -translate-x-1/2"
                  style={{ left: `${(x / picture.width) * 100}%`, top: y - 30 }}
                >
                  <span
                    className="flex justify-center"
                    ref={(element) => element?.replaceChildren(pin(place.color))}
                  />
                  {place.name && (
                    <span className="block max-w-40 truncate rounded-sm bg-white/90 px-1 text-black text-xs">
                      {place.name}
                    </span>
                  )}
                </span>
              )
            );
          })}
          {failed && !picture && (
            <span className="grid size-full place-items-center p-3 text-sm">{t("failed")}</span>
          )}
          {!!credits.length && (
            <span className="absolute end-0 bottom-0 bg-white/80 px-1.5 py-0.5 text-[11px] text-black">
              {credits.join(" · ")}
            </span>
          )}
        </button>
      )}
    </div>
  );
}
