// `VectorMap`: a drawing in a page. Its shared surface says what MapLibre draws, its connection's own
// one what is selected and where the page looks; the hand is in canvas.ts.

import { connectionViewOf } from "@statewalker/core.sdk/views";
import { askOn, useDocument, useInstanceState, useModel } from "@statewalker/core.shell.browser";
import { bindSurfaceValue } from "@statewalker/webrun-views";
import type { ComponentProps } from "@statewalker/webrun-views-react";
import {
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useReducer,
  useRef,
  useState,
} from "react";
import { ID } from "../src/api.js";
import { LABELS } from "../src/labels.js";
import type { Node } from "../src/model/scene.js";
import type { Camera, EditorModel, HandModel } from "../src/views.js";
import { type Board, boardOn, RIM } from "./board.js";
import { Canvas } from "./canvas.js";
import { routed } from "./page.js";
import { type Offered, outlineOf, propertiesOf, type Translate, toolsOf } from "./tools.js";

const isCamera = (v: unknown): v is Camera => {
  const { x, y, zoom } = (v ?? {}) as Camera;
  return [x, y, zoom].every(Number.isFinite) && zoom > 0;
};
/** The surface of this connection's own hand on the drawing `of`, once it is there. */
const handOf = (client: ComponentProps["client"], of: string) =>
  client.surfaceIds().find((id) => connectionViewOf(id)?.of === of);
/** How long the view rests before it is where the person went, in ms. */
const REST = 150;

/** So long after nobody saw it any more it is let go, in ms: whoever comes back soon finds it. */
const KEPT = 30_000;
/** Whether `element` is on the screen, or was a moment ago: a tab behind another is not. */
function useSeen(element: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (!element.current) return;
    let leaving: ReturnType<typeof setTimeout> | undefined;
    const observer = new IntersectionObserver((entries) => {
      clearTimeout(leaving);
      if (entries.at(-1)?.isIntersecting) setSeen(true);
      else leaving = setTimeout(() => setSeen(false), KEPT);
    });
    observer.observe(element.current);
    return () => {
      clearTimeout(leaving);
      observer.disconnect();
    };
  }, [element]);
  return seen;
}

export default function VectorMap({
  client,
  surfaceId,
  inHand,
}: ComponentProps & { inHand?: boolean }) {
  const shared = useModel(client, surfaceId) as EditorModel;
  const own = handOf(client, surfaceId);
  const hand = useModel(client, own ?? "") as HandModel;
  const state = useInstanceState(surfaceId);
  const host = useRef<HTMLDivElement>(null);
  const svg = useRef<SVGSVGElement>(null);
  const [failed, setFailed] = useState(false);
  const [canvas, setCanvas] = useState<Canvas>();
  const [board, setBoard] = useState<Board>();
  const [told, tell] = useReducer((n: number) => n + 1, 0);
  /** To be shown once its place is known. */
  const wanted = useRef<string>(undefined);
  const going = useRef<(camera: Camera) => void>(undefined);

  const run = useCallback(
    async (action: string, context: object = {}) => {
      const own = handOf(client, surfaceId);
      return !!own && (await askOn(client, own, action, context)).accepted;
    },
    [client, surfaceId],
  );

  // the canvas and its board live as long as the drawing has tiles
  // and somebody sees it: a browser draws with no more than some of them at a time
  const there = useSeen(host) && !!shared.tiles;
  useEffect(() => {
    if (!there || !host.current || !svg.current) return;
    // as it is now, not as it was drawn last
    const shared = () => client.model(surfaceId) as unknown as EditorModel;
    const board = boardOn(host.current, shared(), () => setFailed(true));
    const canvas = new Canvas({
      svg: svg.current,
      board,
      shared,
      hand() {
        const own = handOf(client, surfaceId);
        return own === undefined ? undefined : (client.model(own) as unknown as HandModel);
      },
      run,
      read: async (address) =>
        JSON.parse(new TextDecoder().decode(await routed(ID, address))) as Node[],
      label: () => shared().labels?.text ?? LABELS.text,
      going: (camera) => going.current?.(camera),
      changed: tell,
    });
    const kept = state.get("camera");
    canvas.look(isCamera(kept) ? kept : canvas.fit(shared().box));
    const unkeep = state.keep("camera", () => canvas.camera);
    const looks = state.get("looks");
    if (looks && typeof looks === "object") canvas.looks = { ...canvas.looks, ...looks };
    const forget = state.keep("looks", () => canvas.looks);
    const resize = new ResizeObserver(() => {
      board.resize();
      canvas.draw();
    });
    resize.observe(svg.current);
    setCanvas(canvas);
    setBoard(board);
    return () => {
      unkeep();
      forget();
      resize.disconnect();
      canvas.dispose();
      board.dispose();
      setCanvas(undefined);
      setBoard(undefined);
    };
  }, [client, surfaceId, there, run, state]);

  // opened by a click in a text: the keys are for it
  useEffect(() => {
    if (canvas && inHand) svg.current?.focus({ preventScroll: true });
  }, [canvas, inHand]);

  const { tiles, layers, slots, changed } = shared;
  useEffect(() => board?.show(shared), [board, tiles?.url, layers, slots, changed]);

  // who may work here gets a surface of their own, again on each connection
  useEffect(() => {
    if (canvas && !own) void askOn(client, surfaceId, "open", { camera: canvas.camera });
  }, [client, surfaceId, canvas, own]);

  // where the page looks is a field of that surface: others may set it too
  useEffect(() => {
    if (!canvas || !own) return;
    const { binding, dispose } = bindSurfaceValue<Camera>(client, own, "/camera", {
      apply: (camera) => isCamera(camera) && canvas.look(camera),
    });
    let resting: ReturnType<typeof setTimeout> | undefined;
    going.current = (camera) => {
      if (resting === undefined) binding.begin();
      clearTimeout(resting);
      binding.move(camera);
      resting = setTimeout(() => {
        resting = undefined;
        binding.end(canvas.camera);
        state.changed();
        tell();
      }, REST);
    };
    return () => {
      clearTimeout(resting);
      going.current = undefined;
      dispose();
    };
  }, [client, own, canvas, state]);

  const { selected, lifted, rubbed, list, ids } = hand;
  useEffect(() => {
    canvas?.update();
    if (!selected?.box || !wanted.current || selected.ids[0] !== wanted.current) return;
    wanted.current = undefined;
    canvas?.reveal(selected.box);
  }, [canvas, selected, lifted, rubbed]);

  const texts = JSON.stringify(shared.labels ?? {});
  const t = useMemo<Translate>(() => {
    const own = JSON.parse(texts) as Partial<typeof LABELS>;
    return (key, params = {}) =>
      (own[key] ?? LABELS[key]).replace(/\{(\w+)\}/g, (all, name) => String(params[name] ?? all));
  }, [texts]);
  const zoom = Math.round((canvas?.camera.zoom ?? 1) * 100) / 100;
  const tool = canvas?.tool ?? "select";
  const offered = useMemo<Offered | undefined>(
    () =>
      canvas && {
        t,
        hand: own ? ({ selected, list, ids } as HandModel) : undefined,
        reading: !own || shared.locked,
        shapes: !!shared.shapes,
        kinds: shared.kinds ?? [],
        tool,
        zoom,
        run: (action, context) => void run(action, context),
        take: (tool) => canvas.take(tool),
        zoomTo: (zoom) => canvas.zoomTo(zoom),
        fit: () => canvas.fitAll(),
        next: canvas.next,
        look: (style) => {
          canvas.next = { ...canvas.next, ...style };
          state.changed();
          tell();
        },
        remove: () => canvas.remove(),
        go: (id) => {
          wanted.current = id;
          void run("select", { ids: [id], out: true });
          svg.current?.focus({ preventScroll: true });
        },
      },
    [
      canvas,
      t,
      own,
      selected,
      list,
      ids,
      shared.locked,
      shared.shapes,
      shared.kinds,
      tool,
      zoom,
      run,
      canvas?.next,
    ],
  );
  const tools = useMemo(() => offered && toolsOf(offered), [offered]);
  const outline = useMemo(() => offered && outlineOf(offered), [offered]);
  const properties = useMemo(() => offered && propertiesOf(offered), [offered]);
  const beside = !!selected?.frame && !!canvas && tool === "select" && !canvas.dragging;
  // measured again wherever the page looks, and as the shape changes
  const selection = useMemo(() => {
    const within = svg.current?.parentElement;
    if (!beside || !within) return undefined;
    return {
      kind: "shape" as const,
      within,
      // what turns it stands over it, and is not covered
      rect: () => {
        const [frame, turn] = ["[data-selected]", "[data-handle=turn]"].map((part) =>
          svg.current?.querySelector(part)?.getBoundingClientRect(),
        );
        if (!frame || !turn) return frame;
        const [left, top] = [Math.min(frame.left, turn.left), Math.min(frame.top, turn.top)];
        const right = Math.max(frame.right, turn.right);
        return new DOMRect(left, top, right - left, Math.max(frame.bottom, turn.bottom) - top);
      },
      focus: () => svg.current?.focus({ preventScroll: true }),
    };
  }, [beside, selected, told]);
  useDocument(surfaceId, {
    ...(tools && { tools }),
    ...(outline && { outline }),
    ...(properties && { properties }),
    ...(selection && { selection }),
  });

  // paper, in a dark page too: a drawing has colours of its own
  const problem = shared.problem || (failed && t("failed"));
  return (
    <div className="sw-fill relative min-h-0 flex-1 overflow-hidden bg-white">
      <div ref={host} className="absolute" style={{ inset: -RIM }} aria-hidden />
      <svg
        ref={svg}
        role="application"
        aria-label={shared.title || t("canvas")}
        // biome-ignore lint/a11y/noNoninteractiveTabindex: it takes the keys that move shapes
        tabIndex={0}
        className="absolute inset-0 size-full touch-none select-none outline-none"
      />
      {problem && (
        <p role="status" className="relative p-3 text-sm text-neutral-600">
          {problem}
        </p>
      )}
    </div>
  );
}
