// `MapEditor`: a map's file in a page. The file is changed with the command alone, and shown again when
// it has changed, whoever did it. Where one looks is the page's own until they say that the map starts
// there.

import type { ClientContext, EditorTool } from "@statewalker/core.sdk/client";
import { useDocument, useInstanceState, useModel, useSeen } from "@statewalker/core.shell.browser";
import { Button, Icon, Input, Textarea } from "@statewalker/core.ui.view-shadcn";
import type { GeoBox } from "@statewalker/fragment.geo-layers/api";
import { type Drawn, ShowBaseMaps } from "@statewalker/fragment.map-archives/api";
import {
  drawSimply,
  drawsSimply,
  hasWebGL,
  onDrawing,
} from "@statewalker/fragment.map-archives/look";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { type Change, ChangeMap, LOOKS, type Place, RELIEFS } from "../src/api.js";
import { LABELS, type Label } from "../src/labels.js";
import type { MapModel } from "../src/views.js";
import { type Board, boardIn, type Camera } from "./boards.js";
import { creditsOf, type Shape } from "./layers.js";
import { LayersPanel, ShapeCard, useLayers } from "./panel.js";

const newId = () => crypto.randomUUID().slice(0, 8);
const isCamera = (v: unknown): v is Camera => {
  const { center, zoom } = (v ?? {}) as Camera;
  return Number.isFinite(zoom) && Array.isArray(center) && center.every(Number.isFinite);
};
/** How many steps back one may go. */
const STEPS = 100;

export default function MapEditor({
  client,
  surfaceId,
  page,
  inHand,
}: ComponentProps & { page: ClientContext; inHand?: boolean }) {
  const shared = useModel(client, surfaceId) as unknown as MapModel;
  const { map, drawn, locked, uri, problem } = shared;
  const state = useInstanceState(surfaceId);
  const host = useRef<HTMLDivElement>(null);
  const [board, setBoard] = useState<Board>();
  const [failed, setFailed] = useState(false);
  const [wrong, setWrong] = useState("");
  const [selected, setSelected] = useState<string>();
  const [placing, setPlacing] = useState(false);
  const [panel, setPanel] = useState(false);
  const [shape, setShape] = useState<Shape>();
  const layers = useLayers(page, map, shared.layers);
  const relief = map?.relief ?? "off";
  const heights = relief === "off" ? undefined : drawn?.relief;
  const credits = [...(shared.drawn?.regions ? [shared.drawn.credits] : []), ...creditsOf(layers)];
  const [, tell] = useReducer((n: number) => n + 1, 0);
  const back = useRef<Change[]>([]);
  const forth = useRef<Change[]>([]);

  const texts = JSON.stringify(shared.labels ?? {});
  const t = useMemo(() => {
    const own = JSON.parse(texts) as Partial<Record<Label, string>>;
    return (key: Label, params: Record<string, string> = {}) =>
      (own[key] ?? LABELS[key]).replace(/\{(\w+)\}/g, (all, name) => params[name] ?? all);
  }, [texts]);

  const change = useCallback(
    async (its: Change, onto = back, keep = false) => {
      setWrong("");
      try {
        const { undo } = (await page.run(ChangeMap.id, { file: uri, ...its })) as { undo: Change };
        onto.current = [...onto.current, undo].slice(-STEPS);
        if (!keep) forth.current = [];
        tell();
        return true;
      } catch (e) {
        setWrong(String((e as Error)?.message ?? e));
        return false;
      }
    },
    [page, uri],
  );
  const step = useCallback(
    (from: typeof back, to: typeof back) => {
      const its = from.current.at(-1);
      if (!its) return;
      from.current = from.current.slice(0, -1);
      void change(its, to, true);
    },
    [change],
  );

  /** What the board calls, as it is now. */
  const hand = useRef({ placing, change, locked, layers });
  hand.current = { placing, change, locked, layers };
  const there = useSeen(host) && !!map && !!drawn;
  /** Without WebGL, as the browser has none or somebody chose it. */
  const simple = useSyncExternalStore(onDrawing, drawsSimply);
  /** Where it looked when something else drew it. */
  const looked = useRef<Camera>(undefined);
  useEffect(() => {
    const container = host.current;
    if (!there || !container) return;
    const { map, drawn } = client.model(surfaceId) as unknown as Required<MapModel>;
    if (!map) return;
    let over = false;
    let made: Board | undefined;
    let forget = () => {};
    const kept = looked.current ?? state.get("camera");
    boardIn({
      context: page,
      container,
      drawn,
      map,
      layers: hand.current.layers,
      ...(isCamera(kept) && { camera: kept }),
      unnamed: LABELS.unnamed,
      looked() {
        state.changed();
        tell();
      },
      select(id) {
        setShape(undefined);
        setSelected(id);
      },
      moved: (id, at) => void hand.current.change({ put: [{ id, at }] }),
      pressed(at, shape) {
        if (!hand.current.placing) {
          setSelected(undefined);
          return setShape(shape);
        }
        const id = newId();
        setPlacing(false);
        setSelected(id);
        void hand.current.change({ put: [{ id, at }] });
      },
    }).then(
      (board) => {
        if (over) return board.dispose();
        made = board;
        forget = state.keep("camera", () => board.camera);
        setBoard(board);
      },
      (e) => {
        console.warn("The map:", e);
        if (!over) setFailed(true);
      },
    );
    const sized = new ResizeObserver(() => made?.resize());
    sized.observe(container);
    return () => {
      over = true;
      sized.disconnect();
      forget();
      looked.current = made?.camera;
      made?.dispose();
      setBoard(undefined);
    };
  }, [client, surfaceId, page, state, there, simple]);

  useEffect(() => {
    if (map && drawn) board?.show(map, drawn, layers, !locked);
  }, [board, map, drawn, layers, locked]);
  useEffect(() => board?.choose(shape), [board, shape]);
  useEffect(() => board?.select(selected), [board, selected]);
  useEffect(() => {
    board?.hand(placing);
  }, [board, placing]);
  useEffect(() => {
    if (inHand) board?.focus();
  }, [board, inHand]);
  useEffect(() => {
    board?.name(t("map", { name: shared.title ?? "" }));
  }, [board, t, shared.title]);

  const place = map?.places.find((p) => p.id === selected);
  const look = map?.look ?? "auto";
  const deep = relief === "ground" && !!heights && !simple;
  const [undos, redos] = [back.current.length, forth.current.length];
  const where = JSON.stringify(
    layers.flatMap(({ layer, about }) => (about?.box && !layer.hidden ? [about.box] : [])),
  );
  const boxes = useMemo(() => JSON.parse(where) as GeoBox[], [where]);
  // a layer that was just added is looked at, once it is known where it is
  const added = useRef(false);
  const last = layers.at(-1);
  useEffect(() => {
    if (!added.current || !last?.about) return;
    added.current = false;
    if (last.about.box) board?.all([last.about.box], []);
  }, [board, last]);
  const tools = useMemo<EditorTool[] | undefined>(
    () =>
      board && [
        {
          id: "move",
          label: t("move"),
          icon: "hand",
          key: "V",
          inHand: true,
          pressed: !placing,
          run: () => setPlacing(false),
        },
        {
          id: "place",
          label: t("place"),
          icon: "map-pin",
          key: "P",
          inHand: true,
          pressed: placing,
          enabled: !locked,
          run: () => setPlacing(true),
        },
        {
          id: "undo",
          label: t("undo"),
          key: "Ctrl+Z",
          menu: "edit",
          menuOnly: true,
          enabled: undos > 0,
          run: () => step(back, forth),
        },
        {
          id: "redo",
          label: t("redo"),
          key: "Ctrl+Shift+Z",
          menu: "edit",
          menuOnly: true,
          enabled: redos > 0,
          run: () => step(forth, back),
        },
        {
          id: "zoomIn",
          label: t("zoomIn"),
          icon: "zoom-in",
          group: "zoom",
          menu: "view",
          run: () => board.zoom(1),
        },
        {
          id: "zoomOut",
          label: t("zoomOut"),
          icon: "zoom-out",
          group: "zoom",
          menu: "view",
          run: () => board.zoom(-1),
        },
        {
          id: "all",
          label: t("all"),
          icon: "map",
          group: "zoom",
          menu: "view",
          run: () => board.all(boxes),
        },
        {
          id: "layers",
          label: t("layers"),
          icon: "layers",
          key: "L",
          group: "map",
          menu: "view",
          pressed: panel,
          run: () => setPanel(!panel),
        },
        {
          id: "start",
          label: t("start"),
          icon: "pin",
          group: "map",
          menu: "edit",
          enabled: !locked,
          run: () => void change(board.camera),
        },
        {
          id: "look",
          label: t("look"),
          group: "map",
          menu: "view",
          enabled: !locked,
          value: {
            type: "choice",
            is: look,
            choices: LOOKS.map((id) => ({ id, label: t(`look.${id}`) })),
            set: (id) => void change({ look: id as typeof look }),
          },
        },
        {
          id: "relief",
          label: t("relief"),
          group: "map",
          menu: "view",
          enabled: !locked,
          value: {
            type: "choice",
            // without WebGL there is no 3D, and nothing offers it
            is: simple && relief === "ground" ? "shaded" : relief,
            choices: RELIEFS.filter((id) => !simple || id !== "ground").map((id) => ({
              id,
              label: t(`relief.${id}`),
            })),
            set: (id) => void change({ relief: id as typeof relief }),
          },
        },
        ...(deep
          ? [
              {
                id: "northUp",
                label: t("northUp"),
                icon: "arrow-up",
                group: "map",
                menu: "view" as const,
                run: () => board.look({ ...board.camera, bearing: 0 }, false),
              },
            ]
          : []),
        {
          id: "simple",
          label: t("simple"),
          group: "map",
          menu: "view",
          menuOnly: true,
          pressed: simple,
          // without WebGL there is nothing else to choose
          enabled: hasWebGL(),
          run: () => drawSimply(!simple),
        },
      ],
    [
      board,
      t,
      placing,
      locked,
      look,
      undos,
      redos,
      change,
      step,
      panel,
      boxes,
      simple,
      relief,
      deep,
    ],
  );
  const places = map?.places;
  const outline = useMemo(
    () =>
      board && places
        ? {
            entries: places.map((p) => ({ id: p.id, label: p.name || t("unnamed") })),
            ...(selected && { active: selected }),
            go(id: string) {
              const at = places.find((p) => p.id === id)?.at;
              if (!at) return;
              setSelected(id);
              board.look({ center: at, zoom: Math.max(board.camera.zoom, 12) }, false);
              board.focus(id);
            },
          }
        : undefined,
    [board, places, selected, t],
  );
  useDocument(surfaceId, { ...(tools && { tools }), ...(outline && { outline }) });

  const said = wrong || problem || (failed && t("failed"));
  const at = board && place && board.at(place.at);
  const size = host.current;
  return (
    <div className="sw-fill relative min-h-0 flex-1 overflow-hidden bg-muted">
      {/* biome-ignore lint/a11y/noStaticElementInteractions: the keys of its canvas and its places */}
      <div
        ref={host}
        className="absolute inset-0"
        onKeyDown={(e) => {
          if (e.key === "Escape" && (placing || selected || shape)) {
            setShape(undefined);
            e.preventDefault();
            setPlacing(false);
            setSelected(undefined);
          }
          const on = (e.target as HTMLElement).dataset.mapPlace;
          if ((e.key === "Delete" || e.key === "Backspace") && on && !locked) {
            e.preventDefault();
            void change({ remove: [on] });
          }
          // the keys look around, and put a place where the middle is
          if (e.key === "Enter" && placing && board && !on) {
            e.preventDefault();
            const id = newId();
            setPlacing(false);
            setSelected(id);
            void change({ put: [{ id, at: board.camera.center }] });
          }
        }}
      />
      {placing && (
        <span aria-hidden className="pointer-events-none absolute inset-0 grid place-items-center">
          <Icon name="plus" className="text-black/60" />
        </span>
      )}
      {said && (
        <p role="status" className="absolute inset-x-0 top-0 bg-background/90 p-3 text-sm">
          {said}
        </p>
      )}
      {drawn && (!drawn.regions || (relief !== "off" && !heights)) && !said && (
        <p className="absolute start-2 bottom-2 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-2 rounded-md border bg-background/95 px-3 py-1.5 text-sm shadow-sm">
          {t(drawn.regions ? "noHeights" : "none")}
          <Button size="sm" variant="outline" onClick={() => void page.run(ShowBaseMaps.id, {})}>
            {t("baseMaps")}
          </Button>
        </p>
      )}
      <Credits all={credits} heights={heights} />
      {panel && map && board && (
        <LayersPanel
          page={page}
          uri={uri}
          layers={map.layers}
          all={layers}
          locked={locked}
          t={t}
          put={(its) => {
            added.current = !!its.file;
            void change({ layers: [its] }).then((done) => {
              if (!done) added.current = false;
            });
          }}
          remove={(id) => void change({ removeLayers: [id] })}
          show={(box) => box && board.all([box], [])}
          close={() => {
            setPanel(false);
            board.focus();
          }}
        />
      )}
      {shape && board && !place && (
        <ShapeCard
          key={`${shape.layer}/${shape.id}`}
          page={page}
          shape={shape}
          of={layers.find(({ layer }) => layer.id === shape.layer)}
          t={t}
          close={() => {
            setShape(undefined);
            board.focus();
          }}
        />
      )}
      {place && at && size && (
        <Card
          key={place.id}
          place={place}
          at={at}
          size={{ w: size.clientWidth, h: size.clientHeight }}
          locked={locked}
          t={t}
          put={(its) => void change({ put: [{ id: place.id, ...its }] })}
          remove={() => void change({ remove: [place.id] })}
          close={() => {
            setSelected(undefined);
            board.focus(place.id);
          }}
        />
      )}
    </div>
  );
}

/** Who made what is seen; who measured the heights asks for a link. */
function Credits({ all, heights }: { all: readonly string[]; heights: Drawn["relief"] }) {
  const high =
    heights?.credits &&
    (heights.link ? (
      <a
        href={heights.link}
        target="_blank"
        rel="noreferrer"
        className="pointer-events-auto underline"
      >
        {heights.credits}
      </a>
    ) : (
      heights.credits
    ));
  if (!all.length && !high) return null;
  return (
    <p className="pointer-events-none absolute end-0 bottom-0 bg-white/80 px-1.5 py-0.5 text-[11px] text-black">
      {all.join(" · ")}
      {!!all.length && high && " · "}
      {high}
    </p>
  );
}

const COLORS = ["#d4543b", "#e08a1e", "#3f8f4f", "#2f6fd0", "#8a4fbf", "#4a4f58"];
const WIDTH = 256;

/** What is said of a place, beside it; a place that is new is named at once. */
function Card({
  place,
  at,
  size,
  locked,
  t,
  put,
  remove,
  close,
}: {
  place: Place;
  at: { x: number; y: number };
  size: { w: number; h: number };
  locked: boolean;
  t: (key: Label) => string;
  put(its: { name?: string; text?: string; color?: string }): void;
  remove(): void;
  close(): void;
}) {
  const id = useId();
  const name = useRef<HTMLInputElement>(null);
  const isNew = !place.name && !place.text && !locked;
  // as it is opened
  useEffect(() => {
    if (isNew) name.current?.focus({ preventScroll: true });
  }, []);
  const left = Math.min(Math.max(8, at.x - WIDTH / 2), Math.max(8, size.w - WIDTH - 8));
  const above = at.y > size.h / 2;
  const style = above
    ? { left, width: WIDTH, bottom: Math.max(8, size.h - at.y + 44) }
    : { left, width: WIDTH, top: Math.max(8, at.y + 24) };
  return (
    <section
      aria-label={place.name || t("unnamed")}
      className="absolute z-20 flex max-h-[50%] flex-col gap-2 overflow-auto rounded-md border bg-popover p-3 text-popover-foreground text-sm shadow-md"
      style={style}
      onKeyDown={(e) => {
        if (e.key !== "Escape") return;
        e.preventDefault();
        e.stopPropagation();
        (document.activeElement as HTMLElement | null)?.blur();
        close();
      }}
    >
      <div className="flex items-start gap-1">
        {locked ? (
          <p className="min-w-0 flex-1 break-words font-medium">{place.name || t("unnamed")}</p>
        ) : (
          <Input
            ref={name}
            key={`name/${place.name}`}
            aria-label={t("name")}
            placeholder={t("name")}
            defaultValue={place.name}
            maxLength={500}
            className="h-8 min-w-0 flex-1"
            onBlur={(e) => {
              const value = e.target.value.trim();
              if (value !== (place.name ?? "")) put({ name: value });
            }}
            onKeyDown={(e) => {
              if (e.key === "Enter") e.currentTarget.blur();
            }}
          />
        )}
        <Button
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label={t("close")}
          onClick={close}
        >
          <Icon name="x" />
        </Button>
      </div>
      {locked ? (
        place.text && <p className="whitespace-pre-wrap break-words">{place.text}</p>
      ) : (
        <>
          <Textarea
            key={`text/${place.text}`}
            id={`${id}-text`}
            aria-label={t("text")}
            placeholder={t("text")}
            defaultValue={place.text}
            maxLength={20_000}
            rows={3}
            onBlur={(e) => {
              if (e.target.value !== (place.text ?? "")) put({ text: e.target.value });
            }}
          />
          <div className="flex items-center gap-1">
            {COLORS.map((color) => (
              <button
                key={color}
                type="button"
                aria-label={`${t("color")} ${color}`}
                aria-pressed={(place.color ?? COLORS[0]) === color}
                className="size-5 rounded-full border-2 border-transparent outline-none ring-offset-1 focus-visible:ring-2 focus-visible:ring-ring aria-pressed:border-foreground"
                style={{ background: color }}
                onClick={() => put({ color })}
              />
            ))}
            <Button
              size="icon"
              variant="ghost"
              className="ms-auto size-8"
              aria-label={t("remove")}
              title={t("remove")}
              onClick={remove}
            >
              <Icon name="trash-2" />
            </Button>
          </div>
        </>
      )}
    </section>
  );
}
